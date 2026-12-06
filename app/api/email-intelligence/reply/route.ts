import { and, desc, eq } from 'drizzle-orm'
import { db } from '@/lib/db/index'
import { emailDrafts, emailMessages, organizationMasterCompanies } from '@/lib/db/schema'
import { badRequest, json, requireActor, serverError } from '@/lib/email-intelligence/api'
import { getSettings, writeAudit } from '@/lib/email-intelligence/audit'
import { ensureEmailIntelligenceSchema } from '@/lib/email-intelligence/ddl'
import { draftReply, editDraft, REPLY_TONES, type ReplyEditAction, type ReplyTone } from '@/lib/email-intelligence/ai-engine'
import { searchEmailKnowledge } from '@/lib/email-intelligence/rag-index'
import { previewOf } from '@/lib/email-intelligence/text'
import { AI_RATE_RULES, checkRateLimit, rateLimitResponse } from '@/lib/email-intelligence/rate-limit'
import { withTenant } from '@/lib/db/tenant-context'

export const dynamic = 'force-dynamic'
export const maxDuration = 120

const EDIT_ACTIONS: ReplyEditAction[] = [
  'shorten', 'expand', 'formal', 'friendly', 'professional', 'grammar', 'remove_sensitive', 'translate',
]

/**
 * POST /api/email-intelligence/reply
 * Generates or edits a reply DRAFT. Drafts are never sent automatically — the
 * specification requires human review before any outbound message.
 *
 * `action: "draft"` builds a new reply grounded in the original email, the thread
 * history, the counterparty's communication history and permission-scoped RAG
 * context. Any other `action` edits an existing draft.
 */
async function handlePOST(request: Request) {
  const context = await requireActor(request)
  if (!context.ok) return context.response
  const { actor } = context

  try {
    await ensureEmailIntelligenceSchema()
    const body = await request.json().catch(() => null)
    if (!body) return badRequest('Provide a JSON body.')

    const settings = await getSettings(actor.id)
    if (!settings.aiEnabled) {
      return json({ error: 'AI drafting is disabled in Email Intelligence settings.' }, { status: 409 })
    }

    const budget = await checkRateLimit(actor.id, AI_RATE_RULES.reply)
    if (!budget.ok) return rateLimitResponse(budget, 'AI reply drafting')

    const model = settings.aiModel || undefined
    const action = String(body.action ?? 'draft')

    // --- edit an existing draft ---------------------------------------------
    if (action !== 'draft') {
      if (!EDIT_ACTIONS.includes(action as ReplyEditAction)) {
        return badRequest(`Unknown edit action "${action}". Supported: ${EDIT_ACTIONS.join(', ')}.`)
      }
      const current = String(body.draft ?? '').trim()
      if (!current) return badRequest('Provide the current "draft" text to edit.')
      const result = await editDraft({
        draft: current,
        action: action as ReplyEditAction,
        instruction: typeof body.instruction === 'string' ? body.instruction.slice(0, 500) : undefined,
        model,
      })
      if (!result) return json({ error: 'The AI provider did not return an edited draft.' }, { status: 502 })
      if (body.draftId && typeof body.draftId === 'string') {
        await db.update(emailDrafts).set({ bodyText: result.text, tone: String(body.tone ?? 'Professional').slice(0, 40), updatedAt: new Date() })
          .where(and(eq(emailDrafts.id, body.draftId), eq(emailDrafts.ownerUserId, actor.id)))
      }
      await writeAudit({
        ownerUserId: actor.id, actor, action: 'reply_generated', entityType: 'draft',
        entityId: typeof body.draftId === 'string' ? body.draftId : null,
        messageId: typeof body.messageId === 'string' ? body.messageId : null,
        summary: `Edited reply draft with action "${action}".`, request,
      })
      return json({ draft: result.text, model: result.model, action })
    }

    // --- build a new draft ---------------------------------------------------
    const messageId = String(body.messageId ?? '').trim()
    if (!messageId) return badRequest('Provide the "messageId" to reply to.')
    const tone = String(body.tone ?? 'Professional')
    if (!REPLY_TONES.includes(tone as ReplyTone)) return badRequest(`Unknown tone "${tone}".`)

    const [message] = await db.select().from(emailMessages)
      .where(and(eq(emailMessages.id, messageId), eq(emailMessages.ownerUserId, actor.id), eq(emailMessages.isDeleted, false)))
      .limit(1)
    if (!message) return json({ error: 'Email not found.' }, { status: 404 })
    if (actor.allowedCategories !== '*' && !actor.allowedCategories.includes(message.category)) {
      return json({ error: `Your role (${actor.role}) does not have access to ${message.category} correspondence.` }, { status: 403 })
    }

    // Thread history gives the model the conversation so far.
    const threadMessages = message.threadUuid
      ? await db.select({
          subject: emailMessages.subject, sender: emailMessages.sender, senderName: emailMessages.senderName,
          receivedAt: emailMessages.receivedAt, preview: emailMessages.preview, direction: emailMessages.direction,
        }).from(emailMessages)
          .where(and(
            eq(emailMessages.threadUuid, message.threadUuid),
            eq(emailMessages.ownerUserId, actor.id),
            eq(emailMessages.isDeleted, false),
          ))
          .orderBy(desc(emailMessages.receivedAt)).limit(12)
      : []

    // Counterparty history: what else has this sender written about?
    const senderHistory = await db.select({
      subject: emailMessages.subject, receivedAt: emailMessages.receivedAt,
      preview: emailMessages.preview, category: emailMessages.category,
    }).from(emailMessages)
      .where(and(
        eq(emailMessages.ownerUserId, actor.id),
        eq(emailMessages.sender, message.sender),
        eq(emailMessages.isDeleted, false),
      ))
      .orderBy(desc(emailMessages.receivedAt)).limit(10)

    const company = message.companyId
      ? await db.select({ legalName: organizationMasterCompanies.legalName })
          .from(organizationMasterCompanies).where(eq(organizationMasterCompanies.id, message.companyId)).limit(1)
      : []

    // Permission-scoped RAG context, only when the caller allows it.
    let ragExcerpts: { text: string; source: string }[] = []
    if (body.useKnowledge !== false && settings.ragIndexingEnabled) {
      const hits = await searchEmailKnowledge({
        ownerUserId: actor.id,
        query: `${message.subject} ${previewOf(message.bodyText, 300)}`,
        allowedCategories: actor.allowedCategories,
        topK: 5,
        companyId: message.companyId,
      })
      ragExcerpts = hits.map((hit) => ({ text: hit.chunkText, source: `${hit.subject} (${hit.receivedAt.toISOString().slice(0, 10)})` }))
    }

    const result = await draftReply({
      originalSubject: message.subject,
      originalFrom: message.senderName ? `${message.senderName} <${message.sender}>` : message.sender,
      originalBody: message.bodyText,
      threadExcerpt: threadMessages.map((m) => `${m.receivedAt.toISOString().slice(0, 10)} ${m.direction} ${m.senderName || m.sender}: ${m.preview}`).join('\n'),
      companyName: company[0]?.legalName ?? null,
      customerHistory: senderHistory.map((h) => `${h.receivedAt.toISOString().slice(0, 10)} [${h.category}] ${h.subject}: ${h.preview}`).join('\n'),
      ragExcerpts,
      tone: tone as ReplyTone,
      instruction: typeof body.instruction === 'string' ? body.instruction.slice(0, 800) : undefined,
      userRole: actor.role,
      model,
    })

    if (!result) return json({ error: 'The AI provider did not return a draft.' }, { status: 502 })

    const [draft] = await db.insert(emailDrafts).values({
      ownerUserId: actor.id,
      messageId,
      threadUuid: message.threadUuid,
      accountId: message.accountId,
      companyId: message.companyId,
      toRecipients: [message.sender],
      ccRecipients: [],
      subject: /^re:/i.test(message.subject) ? message.subject : `Re: ${message.subject}`.slice(0, 900),
      bodyText: result.text,
      tone,
      status: 'draft',
      model: result.model,
    }).onConflictDoUpdate({
      target: emailDrafts.messageId,
      set: {
        bodyText: result.text, tone, status: 'draft', model: result.model,
        subject: /^re:/i.test(message.subject) ? message.subject : `Re: ${message.subject}`.slice(0, 900),
        updatedAt: new Date(),
      },
    }).returning({ id: emailDrafts.id })

    await writeAudit({
      ownerUserId: actor.id, actor, action: 'reply_generated', entityType: 'draft',
      entityId: draft?.id ?? null, messageId, accountId: message.accountId,
      summary: `Generated ${tone} reply draft for "${message.subject}" using ${ragExcerpts.length} knowledge excerpt(s) and ${senderHistory.length} history record(s).`,
      after: { tone, ragExcerpts: ragExcerpts.length, threadMessages: threadMessages.length }, request,
    })

    return json({
      draftId: draft?.id ?? null,
      draft: result.text,
      tone,
      model: result.model,
      subject: /^re:/i.test(message.subject) ? message.subject : `Re: ${message.subject}`,
      to: [message.sender],
      contextUsed: {
        threadMessages: threadMessages.length,
        senderHistory: senderHistory.length,
        knowledgeExcerpts: ragExcerpts.length,
        company: company[0]?.legalName ?? null,
      },
      requiresHumanReview: true,
    })
  } catch (error) {
    return serverError('Unable to generate the reply draft.', error)
  }
}

/** GET /api/email-intelligence/reply?messageId=... — existing drafts for a message. */
async function handleGET(request: Request) {
  const context = await requireActor(request)
  if (!context.ok) return context.response
  const { actor } = context
  try {
    await ensureEmailIntelligenceSchema()
    const url = new URL(request.url)
    const messageId = url.searchParams.get('messageId')
    const conditions = [eq(emailDrafts.ownerUserId, actor.id)]
    if (messageId) conditions.push(eq(emailDrafts.messageId, messageId))
    const rows = await db.select().from(emailDrafts)
      .where(and(...conditions)).orderBy(desc(emailDrafts.updatedAt)).limit(50)
    return json({ drafts: rows, tones: REPLY_TONES })
  } catch (error) {
    return serverError('Unable to load drafts.', error)
  }
}

// Each request runs in its own organisation context (see lib/db/tenant-context.ts).
export const POST = withTenant(handlePOST)
export const GET = withTenant(handleGET)
