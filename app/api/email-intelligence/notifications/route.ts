import { and, desc, eq, sql } from 'drizzle-orm'
import { db } from '@/lib/db/index'
import { emailMessages, emailNotifications } from '@/lib/db/schema'
import { badRequest, json, parseBoolean, parseInteger, requireActor, serverError } from '@/lib/email-intelligence/api'
import { writeAudit } from '@/lib/email-intelligence/audit'
import { ensureEmailIntelligenceSchema } from '@/lib/email-intelligence/ddl'
import { PRIORITY_LEVELS } from '@/lib/email-intelligence/constants'
import { withTenant } from '@/lib/db/tenant-context'

export const dynamic = 'force-dynamic'

/**
 * GET /api/email-intelligence/notifications
 * Alert centre for the signed-in user. A non-privileged user sees only alerts
 * addressed to them; Super Admin / Admin / CEO see the whole workspace queue so
 * they can monitor delivery failures.
 */
async function handleGET(request: Request) {
  const context = await requireActor(request)
  if (!context.ok) return context.response
  const { actor } = context

  try {
    await ensureEmailIntelligenceSchema()
    const url = new URL(request.url)
    const limit = parseInteger(url.searchParams.get('limit'), 50, 200)
    const unreadOnly = parseBoolean(url.searchParams.get('unreadOnly'))
    const priority = url.searchParams.get('priority')
    const all = parseBoolean(url.searchParams.get('all'))

    const privileged = ['super admin', 'admin', 'ceo', 'it administrator'].includes(actor.role.toLowerCase())
    const conditions = [eq(emailNotifications.ownerUserId, actor.id)]
    if (!all || !privileged) conditions.push(eq(emailNotifications.recipientUserId, actor.id))
    if (unreadOnly) conditions.push(sql`${emailNotifications.readAt} IS NULL`)
    if (priority) {
      if (!PRIORITY_LEVELS.includes(priority as never)) return badRequest(`Unknown priority "${priority}".`)
      conditions.push(eq(emailNotifications.priority, priority))
    }

    const rows = await db.select({
      id: emailNotifications.id,
      messageId: emailNotifications.messageId,
      alertId: emailNotifications.alertId,
      priority: emailNotifications.priority,
      type: emailNotifications.type,
      title: emailNotifications.title,
      body: emailNotifications.body,
      roleTarget: emailNotifications.roleTarget,
      channels: emailNotifications.channels,
      deliveryStatus: emailNotifications.deliveryStatus,
      lastError: emailNotifications.lastError,
      retryCount: emailNotifications.retryCount,
      deliveredAt: emailNotifications.deliveredAt,
      readAt: emailNotifications.readAt,
      acknowledgedAt: emailNotifications.acknowledgedAt,
      createdAt: emailNotifications.createdAt,
      subject: emailMessages.subject,
      sender: emailMessages.sender,
      senderName: emailMessages.senderName,
      receivedAt: emailMessages.receivedAt,
      category: emailMessages.category,
      department: emailMessages.department,
      securityStatus: emailMessages.securityStatus,
    }).from(emailNotifications)
      .leftJoin(emailMessages, and(
        eq(emailMessages.id, emailNotifications.messageId),
        eq(emailMessages.ownerUserId, emailNotifications.ownerUserId),
      ))
      .where(and(...conditions))
      .orderBy(desc(emailNotifications.createdAt))
      .limit(limit)

    const [stats] = await db.select({
      total: sql<number>`count(*)::int`,
      unread: sql<number>`count(*) filter (where read_at is null)::int`,
      p0: sql<number>`count(*) filter (where priority = 'P0')::int`,
      p1: sql<number>`count(*) filter (where priority = 'P1')::int`,
      failed: sql<number>`count(*) filter (where delivery_status = 'failed')::int`,
      suppressed: sql<number>`count(*) filter (where delivery_status = 'suppressed')::int`,
      pending: sql<number>`count(*) filter (where delivery_status = 'pending')::int`,
    }).from(emailNotifications).where(and(...conditions.filter((c) => c !== undefined)))

    return json({ notifications: rows, stats: stats ?? {}, privileged })
  } catch (error) {
    return serverError('Unable to load notifications.', error)
  }
}

/** PATCH /api/email-intelligence/notifications — mark read, acknowledge, or retry delivery. */
async function handlePATCH(request: Request) {
  const context = await requireActor(request)
  if (!context.ok) return context.response
  const { actor } = context

  try {
    await ensureEmailIntelligenceSchema()
    const body = await request.json().catch(() => null)
    const notificationId = String(body?.notificationId ?? '').trim()
    if (!notificationId) return badRequest('Provide the "notificationId".')

    const [existing] = await db.select().from(emailNotifications)
      .where(and(eq(emailNotifications.id, notificationId), eq(emailNotifications.ownerUserId, actor.id))).limit(1)
    if (!existing) return json({ error: 'Notification not found.' }, { status: 404 })
    if (existing.recipientUserId !== actor.id && !['super admin', 'admin', 'ceo'].includes(actor.role.toLowerCase())) {
      return json({ error: 'This notification is addressed to another recipient.' }, { status: 403 })
    }

    const patch: Record<string, unknown> = { updatedAt: new Date() }
    if (body?.read === true) patch.readAt = new Date()
    if (body?.acknowledge === true) { patch.acknowledgedAt = new Date(); patch.deliveryStatus = 'delivered' }
    if (body?.retry === true) { patch.deliveryStatus = 'pending'; patch.deliveryError = null }
    if (Object.keys(patch).length === 1) return badRequest('Provide "read", "acknowledge" or "retry".')

    const [updated] = await db.update(emailNotifications).set(patch)
      .where(and(eq(emailNotifications.id, notificationId), eq(emailNotifications.ownerUserId, actor.id)))
      .returning({ id: emailNotifications.id, deliveryStatus: emailNotifications.deliveryStatus, readAt: emailNotifications.readAt })

    if (body?.acknowledge === true) {
      await writeAudit({
        ownerUserId: actor.id, actor, action: 'notification_acknowledged', entityType: 'notification',
        entityId: notificationId, messageId: existing.messageId,
        summary: `Acknowledged ${existing.priority} notification "${existing.title}".`, request,
      })
    }
    return json({ notification: updated })
  } catch (error) {
    return serverError('Unable to update the notification.', error)
  }
}

// Each request runs in its own organisation context (see lib/db/tenant-context.ts).
export const GET = withTenant(handleGET)
export const PATCH = withTenant(handlePATCH)
