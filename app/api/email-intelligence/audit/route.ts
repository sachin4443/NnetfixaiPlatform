import { and, desc, eq, sql } from 'drizzle-orm'
import { db } from '@/lib/db/index'
import { emailAuditLogs } from '@/lib/db/schema'
import { badRequest, canManageSecurity, forbidden, json, parseDate, parseInteger, requireActor, serverError } from '@/lib/email-intelligence/api'
import { ensureEmailIntelligenceSchema } from '@/lib/email-intelligence/ddl'
import { AUDIT_ACTIONS } from '@/lib/email-intelligence/constants'
import { withTenant } from '@/lib/db/tenant-context'

export const dynamic = 'force-dynamic'

/**
 * GET /api/email-intelligence/audit
 * Immutable audit trail. Read access is restricted to security-management roles:
 * the log contains actor identities, IP addresses and before/after state, so it
 * is not exposed to general staff.
 */
async function handleGET(request: Request) {
  const context = await requireActor(request)
  if (!context.ok) return context.response
  const { actor } = context
  if (!canManageSecurity(actor)) return forbidden('Only Super Admin, Admin or IT Administrator may read the Email Intelligence audit trail.')

  try {
    await ensureEmailIntelligenceSchema()
    const url = new URL(request.url)
    const limit = parseInteger(url.searchParams.get('limit'), 100, 500)
    const action = url.searchParams.get('action')
    const actorFilter = url.searchParams.get('actor')
    const entityType = url.searchParams.get('entityType')
    const messageId = url.searchParams.get('messageId')
    const dateFrom = parseDate(url.searchParams.get('dateFrom'))
    const dateTo = parseDate(url.searchParams.get('dateTo'))

    const conditions = [eq(emailAuditLogs.ownerUserId, actor.id)]
    if (action) {
      if (!AUDIT_ACTIONS.includes(action as never)) return badRequest(`Unknown audit action "${action}".`)
      conditions.push(eq(emailAuditLogs.action, action))
    }
    if (actorFilter) conditions.push(sql`lower(${emailAuditLogs.actorEmail}) like ${`%${actorFilter.toLowerCase()}%`}`)
    if (entityType) conditions.push(eq(emailAuditLogs.entityType, entityType))
    if (messageId) conditions.push(eq(emailAuditLogs.messageId, messageId))
    if (dateFrom) conditions.push(sql`${emailAuditLogs.createdAt} >= ${dateFrom}`)
    if (dateTo) conditions.push(sql`${emailAuditLogs.createdAt} <= ${dateTo}`)

    const where = and(...conditions)
    const [countRow] = await db.select({ total: sql<number>`count(*)::int` }).from(emailAuditLogs).where(where)

    const rows = await db.select().from(emailAuditLogs)
      .where(where).orderBy(desc(emailAuditLogs.createdAt)).limit(limit)

    const byAction = await db.select({
      action: emailAuditLogs.action,
      count: sql<number>`count(*)::int`,
    }).from(emailAuditLogs).where(eq(emailAuditLogs.ownerUserId, actor.id))
      .groupBy(emailAuditLogs.action).orderBy(desc(sql`count(*)`)).limit(40)

    const byActor = await db.select({
      actorEmail: emailAuditLogs.actorEmail,
      count: sql<number>`count(*)::int`,
      lastAt: sql<string | null>`max(created_at)::text`,
    }).from(emailAuditLogs).where(eq(emailAuditLogs.ownerUserId, actor.id))
      .groupBy(emailAuditLogs.actorEmail).orderBy(desc(sql`count(*)`)).limit(25)

    return json({
      entries: rows,
      total: countRow?.total ?? 0,
      byAction,
      byActor,
      actions: AUDIT_ACTIONS,
      limit,
    })
  } catch (error) {
    return serverError('Unable to load the audit trail.', error)
  }
}

// Each request runs in its own organisation context (see lib/db/tenant-context.ts).
export const GET = withTenant(handleGET)
