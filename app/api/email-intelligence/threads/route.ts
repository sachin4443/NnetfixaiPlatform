import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm'
import { db } from '@/lib/db/index'
import { emailMessages, emailThreads } from '@/lib/db/schema'
import { badRequest, json, parseInteger, requireActor, serverError } from '@/lib/email-intelligence/api'
import { ensureEmailIntelligenceSchema } from '@/lib/email-intelligence/ddl'
import { withTenant } from '@/lib/db/tenant-context'

export const dynamic = 'force-dynamic'

/** GET /api/email-intelligence/threads — conversation list, permission scoped. */
async function handleGET(request: Request) {
  const context = await requireActor(request)
  if (!context.ok) return context.response
  const { actor } = context

  try {
    await ensureEmailIntelligenceSchema()
    const url = new URL(request.url)
    const limit = parseInteger(url.searchParams.get('limit'), 40, 200)
    const term = (url.searchParams.get('q') ?? '').trim().toLowerCase()
    const companyId = url.searchParams.get('companyId')
    const priority = url.searchParams.get('priority')
    const hasOpenAction = url.searchParams.get('hasOpenAction') === 'true'

    const conditions = [eq(emailThreads.ownerUserId, actor.id)]
    if (actor.allowedCategories !== '*') {
      conditions.push(inArray(emailThreads.primaryCategory, actor.allowedCategories.length ? actor.allowedCategories : ['Uncategorized']))
    }
    if (companyId) conditions.push(eq(emailThreads.companyId, companyId))
    if (priority) conditions.push(eq(emailThreads.priority, priority))
    if (hasOpenAction) conditions.push(eq(emailThreads.hasOpenAction, true))
    if (term) {
      const needle = `%${term}%`
      conditions.push(sql`(lower(${emailThreads.normalizedSubject}) like ${needle} or lower(array_to_string(${emailThreads.participants}, ' ')) like ${needle})`)
    }

    const rows = await db.select().from(emailThreads)
      .where(and(...conditions))
      .orderBy(desc(emailThreads.lastReceivedAt))
      .limit(limit)

    const [stats] = await db.select({
      total: sql<number>`count(*)::int`,
      withOpenAction: sql<number>`count(*) filter (where has_open_action)::int`,
      unread: sql<number>`coalesce(sum(unread_count), 0)::int`,
    }).from(emailThreads).where(and(...conditions.filter((c) => c !== undefined)))

    return json({ threads: rows, stats: stats ?? {} })
  } catch (error) {
    return serverError('Unable to load threads.', error)
  }
}

/** POST /api/email-intelligence/threads — full message list for one thread. */
async function handlePOST(request: Request) {
  const context = await requireActor(request)
  if (!context.ok) return context.response
  const { actor } = context

  try {
    await ensureEmailIntelligenceSchema()
    const body = await request.json().catch(() => null)
    const threadUuid = String(body?.threadUuid ?? '').trim()
    if (!threadUuid) return badRequest('Provide the "threadUuid".')

    const [thread] = await db.select().from(emailThreads)
      .where(and(eq(emailThreads.id, threadUuid), eq(emailThreads.ownerUserId, actor.id))).limit(1)
    if (!thread) return json({ error: 'Thread not found.' }, { status: 404 })
    if (actor.allowedCategories !== '*' && !actor.allowedCategories.includes(thread.primaryCategory)) {
      return json({ error: `Your role (${actor.role}) does not have access to ${thread.primaryCategory} correspondence.` }, { status: 403 })
    }

    const messages = await db.select({
      id: emailMessages.id, subject: emailMessages.subject, sender: emailMessages.sender,
      senderName: emailMessages.senderName, recipients: emailMessages.recipients,
      preview: emailMessages.preview, receivedAt: emailMessages.receivedAt,
      direction: emailMessages.direction, isRead: emailMessages.isRead,
      category: emailMessages.category, department: emailMessages.department,
      priority: emailMessages.priority, securityStatus: emailMessages.securityStatus,
      securityRiskScore: emailMessages.securityRiskScore, hasAttachments: emailMessages.hasAttachments,
      attachmentCount: emailMessages.attachmentCount, folder: emailMessages.folder,
      labels: emailMessages.labels, aiStatus: emailMessages.aiStatus, companyId: emailMessages.companyId,
    }).from(emailMessages)
      .where(and(
        eq(emailMessages.threadUuid, threadUuid),
        eq(emailMessages.ownerUserId, actor.id),
        eq(emailMessages.isDeleted, false),
      ))
      .orderBy(asc(emailMessages.receivedAt))

    return json({ thread, messages, count: messages.length })
  } catch (error) {
    return serverError('Unable to load the thread.', error)
  }
}

// Each request runs in its own organisation context (see lib/db/tenant-context.ts).
export const GET = withTenant(handleGET)
export const POST = withTenant(handlePOST)
