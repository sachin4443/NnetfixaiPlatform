import { createHash } from 'node:crypto'
import { and, eq } from 'drizzle-orm'
import { NextResponse } from 'next/server'
import { db } from '@/lib/db/index'
import { emailActionItems, emailDrafts, emailMessages, emailWorkflowRuns } from '@/lib/db/schema'
import { writeAudit } from '@/lib/email-intelligence/audit'
import { ensureEmailIntelligenceSchema } from '@/lib/email-intelligence/ddl'
import { N8N_CALLBACK_ACTIONS, loadN8nConfig, openSecret, verifySignature, type N8nCallbackAction } from '@/lib/email-intelligence/n8n'
import { withTenant } from '@/lib/db/tenant-context'

export const dynamic = 'force-dynamic'

const MAX_BODY_BYTES = 64 * 1024
const PRIORITIES = ['Low', 'Normal', 'High', 'Urgent']
const TASK_PRIORITIES = ['P1', 'P2', 'P3']

type CallbackBody = {
  action?: string
  messageId?: string
  executionId?: string
  category?: string
  priority?: string
  title?: string
  description?: string
  dueAt?: string
  assignedTo?: string
  subject?: string
  body?: string
  to?: string[]
}

const reject = (status: number, error: string) => NextResponse.json({ ok: false, error }, { status })
const str = (value: unknown, max: number) => (typeof value === 'string' ? value.trim().slice(0, max) : '')

/**
 * POST /api/email-intelligence/n8n/callback?owner=<id>
 * Authenticated by the owner's HMAC signing secret, not a session. n8n can
 * classify a message, create a task, or propose a reply draft. Nothing here
 * sends email — drafts wait for human approval in the Replies view.
 */
async function handlePOST(request: Request) {
  const owner = new URL(request.url).searchParams.get('owner')
  if (!owner) return reject(400, 'Missing owner.')
  const raw = await request.text()
  if (Buffer.byteLength(raw) > MAX_BODY_BYTES) return reject(413, 'Payload too large.')

  await ensureEmailIntelligenceSchema()
  const config = await loadN8nConfig(owner)
  const secret = openSecret(config)
  // Same response for unknown owner and bad signature so owner ids cannot be probed.
  if (!config?.enabled || !secret || !verifySignature(secret, request.headers.get('x-netfix-timestamp'), raw, request.headers.get('x-netfix-signature'))) {
    return reject(401, 'Invalid signature.')
  }

  let body: CallbackBody
  try { body = JSON.parse(raw) } catch { return reject(400, 'Invalid JSON.') }
  const action = body.action as N8nCallbackAction
  if (!N8N_CALLBACK_ACTIONS.includes(action)) return reject(400, `action must be one of ${N8N_CALLBACK_ACTIONS.join(', ')}.`)

  const executionId = str(body.executionId, 120) || null
  const messageId = str(body.messageId, 40) || null
  let message: { id: string; accountId: string; companyId: string | null; threadUuid: string | null; sender: string; subject: string } | undefined
  if (messageId) {
    if (!/^[0-9a-f-]{36}$/i.test(messageId)) return reject(400, 'messageId must be a UUID.')
    ;[message] = await db.select({
      id: emailMessages.id, accountId: emailMessages.accountId, companyId: emailMessages.companyId,
      threadUuid: emailMessages.threadUuid, sender: emailMessages.sender, subject: emailMessages.subject,
    }).from(emailMessages).where(and(eq(emailMessages.id, messageId), eq(emailMessages.ownerUserId, owner))).limit(1)
    if (!message) return reject(404, 'Message not found.')
  }
  if ((action === 'classify' || action === 'draft_reply') && !message) return reject(400, `${action} requires messageId.`)

  let result: Record<string, unknown> = {}
  let summary = 'n8n acknowledged an event.'
  try {
    if (action === 'classify' && message) {
      const category = str(body.category, 60)
      const priority = PRIORITIES.includes(str(body.priority, 10)) ? str(body.priority, 10) : undefined
      if (!category && !priority) return reject(400, 'classify requires category or priority.')
      await db.update(emailMessages).set({ ...(category ? { category } : {}), ...(priority ? { priority } : {}) })
        .where(and(eq(emailMessages.id, message.id), eq(emailMessages.ownerUserId, owner)))
      result = { category: category || null, priority: priority ?? null }
      summary = `n8n classified "${message.subject.slice(0, 80)}"${category ? ` as ${category}` : ''}${priority ? ` (${priority})` : ''}.`
    }

    if (action === 'create_task') {
      const title = str(body.title, 200)
      if (!title) return reject(400, 'create_task requires title.')
      const dueAt = body.dueAt ? new Date(body.dueAt) : null
      if (dueAt && Number.isNaN(dueAt.getTime())) return reject(400, 'dueAt must be an ISO date.')
      const priority = TASK_PRIORITIES.includes(str(body.priority, 4)) ? str(body.priority, 4) : 'P2'
      const dedupeKey = `n8n:${createHash('sha256').update(`${message?.id ?? ''}|${title.toLowerCase()}`).digest('hex').slice(0, 32)}`
      const [task] = await db.insert(emailActionItems).values({
        ownerUserId: owner, messageId: message?.id ?? null, threadUuid: message?.threadUuid ?? null, companyId: message?.companyId ?? null,
        title, description: str(body.description, 2000), assignedTo: str(body.assignedTo, 120), dueAt, priority, origin: 'n8n', dedupeKey,
      }).onConflictDoNothing().returning({ id: emailActionItems.id })
      result = { taskId: task?.id ?? null, duplicate: !task }
      summary = task ? `n8n created task "${title.slice(0, 80)}".` : `n8n task "${title.slice(0, 80)}" already existed.`
    }

    if (action === 'draft_reply' && message) {
      const text = str(body.body, 20000)
      if (!text) return reject(400, 'draft_reply requires body.')
      const to = Array.isArray(body.to) && body.to.length
        ? body.to.map((addr) => str(addr, 254).toLowerCase()).filter((addr) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(addr)).slice(0, 20)
        : [message.sender]
      const [draft] = await db.insert(emailDrafts).values({
        ownerUserId: owner, messageId: message.id, threadUuid: message.threadUuid, accountId: message.accountId, companyId: message.companyId,
        toRecipients: to, subject: str(body.subject, 300) || `Re: ${message.subject}`.slice(0, 300), bodyText: text,
        origin: 'n8n', model: 'n8n', createdBy: 'n8n', status: 'pending_approval',
      }).returning({ id: emailDrafts.id })
      result = { draftId: draft?.id ?? null, status: 'pending_approval' }
      summary = `n8n proposed a reply to "${message.subject.slice(0, 80)}" (awaiting approval).`
    }

    await db.insert(emailWorkflowRuns).values({
      ownerUserId: owner, event: `callback.${action}`, direction: 'inbound', status: 'applied',
      messageId: message?.id ?? null, accountId: message?.accountId ?? null, executionId, payload: result,
    })
    await writeAudit({
      ownerUserId: owner, actor: { id: 'n8n', email: 'n8n@automation' }, action: 'workflow_callback',
      entityType: 'n8n', entityId: executionId ?? action, messageId: message?.id ?? null, summary, after: result, request,
    })
    return NextResponse.json({ ok: true, action, ...result })
  } catch (error) {
    console.error('[v0] n8n callback failed:', error instanceof Error ? error.message : error)
    await db.insert(emailWorkflowRuns).values({
      ownerUserId: owner, event: `callback.${action}`, direction: 'inbound', status: 'failed',
      messageId: message?.id ?? null, executionId, error: error instanceof Error ? error.message.slice(0, 500) : 'failed',
    }).catch(() => {})
    return reject(500, 'The callback could not be applied.')
  }
}

// Each request runs in its own organisation context (see lib/db/tenant-context.ts).
export const POST = withTenant(handlePOST)
