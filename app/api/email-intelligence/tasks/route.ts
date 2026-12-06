import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm'
import { db } from '@/lib/db/index'
import { emailActionItems, emailMessages, emailThreads } from '@/lib/db/schema'
import { badRequest, json, parseBoolean, parseInteger, requireActor, serverError } from '@/lib/email-intelligence/api'
import { writeAudit } from '@/lib/email-intelligence/audit'
import { ensureEmailIntelligenceSchema } from '@/lib/email-intelligence/ddl'
import { ACTION_STATUSES, PRIORITY_LEVELS } from '@/lib/email-intelligence/constants'
import { withTenant } from '@/lib/db/tenant-context'

export const dynamic = 'force-dynamic'

/** GET /api/email-intelligence/tasks — action items and deadlines extracted from email. */
async function handleGET(request: Request) {
  const context = await requireActor(request)
  if (!context.ok) return context.response
  const { actor } = context

  try {
    await ensureEmailIntelligenceSchema()
    const url = new URL(request.url)
    const limit = parseInteger(url.searchParams.get('limit'), 100, 300)
    const status = url.searchParams.get('status')
    const openOnly = parseBoolean(url.searchParams.get('openOnly'))
    const overdueOnly = parseBoolean(url.searchParams.get('overdueOnly'))
    const dueSoon = parseBoolean(url.searchParams.get('dueSoon'))
    const companyId = url.searchParams.get('companyId')
    const department = url.searchParams.get('department')
    const priority = url.searchParams.get('priority')

    const conditions = [eq(emailActionItems.ownerUserId, actor.id)]
    if (status) {
      if (!ACTION_STATUSES.includes(status as never)) return badRequest(`Unknown status "${status}".`)
      conditions.push(eq(emailActionItems.status, status))
    }
    if (openOnly) conditions.push(inArray(emailActionItems.status, ['open', 'in_progress']))
    if (overdueOnly) conditions.push(sql`${emailActionItems.status} in ('open','in_progress') and ${emailActionItems.dueAt} < now()`)
    if (dueSoon) conditions.push(sql`${emailActionItems.status} in ('open','in_progress') and ${emailActionItems.dueAt} between now() and now() + interval '7 days'`)
    if (companyId) conditions.push(eq(emailActionItems.companyId, companyId))
    if (department) conditions.push(eq(emailActionItems.department, department))
    if (priority) {
      if (!PRIORITY_LEVELS.includes(priority as never)) return badRequest(`Unknown priority "${priority}".`)
      conditions.push(eq(emailActionItems.priority, priority))
    }

    const rows = await db.select({
      id: emailActionItems.id,
      messageId: emailActionItems.messageId,
      threadUuid: emailActionItems.threadUuid,
      companyId: emailActionItems.companyId,
      title: emailActionItems.title,
      description: emailActionItems.description,
      assignedTo: emailActionItems.assignedTo,
      department: emailActionItems.department,
      dueAt: emailActionItems.dueAt,
      priority: emailActionItems.priority,
      status: emailActionItems.status,
      origin: emailActionItems.origin,
      completedAt: emailActionItems.completedAt,
      createdAt: emailActionItems.createdAt,
      subject: emailMessages.subject,
      sender: emailMessages.sender,
      senderName: emailMessages.senderName,
      receivedAt: emailMessages.receivedAt,
      category: emailMessages.category,
    }).from(emailActionItems)
      .leftJoin(emailMessages, and(
        eq(emailMessages.id, emailActionItems.messageId),
        eq(emailMessages.ownerUserId, emailActionItems.ownerUserId),
      ))
      .where(and(...conditions))
      .orderBy(asc(sql`${emailActionItems.dueAt} is null`), asc(emailActionItems.dueAt), desc(emailActionItems.createdAt))
      .limit(limit)

    const [stats] = await db.select({
      total: sql<number>`count(*)::int`,
      open: sql<number>`count(*) filter (where status = 'open')::int`,
      inProgress: sql<number>`count(*) filter (where status = 'in_progress')::int`,
      completed: sql<number>`count(*) filter (where status = 'completed')::int`,
      overdue: sql<number>`count(*) filter (where status in ('open','in_progress') and due_at < now())::int`,
      dueSoon: sql<number>`count(*) filter (where status in ('open','in_progress') and due_at between now() and now() + interval '7 days')::int`,
      noDueDate: sql<number>`count(*) filter (where due_at is null)::int`,
    }).from(emailActionItems).where(eq(emailActionItems.ownerUserId, actor.id))

    const byDepartment = await db.select({
      department: emailActionItems.department,
      open: sql<number>`count(*) filter (where status in ('open','in_progress'))::int`,
      overdue: sql<number>`count(*) filter (where status in ('open','in_progress') and due_at < now())::int`,
    }).from(emailActionItems).where(eq(emailActionItems.ownerUserId, actor.id))
      .groupBy(emailActionItems.department).orderBy(desc(sql`count(*)`))

    return json({ tasks: rows, stats: stats ?? {}, byDepartment, statuses: ACTION_STATUSES })
  } catch (error) {
    return serverError('Unable to load action items.', error)
  }
}

/** PATCH /api/email-intelligence/tasks — update status, owner, due date or delete. */
async function handlePATCH(request: Request) {
  const context = await requireActor(request)
  if (!context.ok) return context.response
  const { actor } = context

  try {
    await ensureEmailIntelligenceSchema()
    const body = await request.json().catch(() => null)
    const taskId = String(body?.taskId ?? '').trim()
    if (!taskId) return badRequest('Provide the "taskId".')

    const [existing] = await db.select().from(emailActionItems)
      .where(and(eq(emailActionItems.id, taskId), eq(emailActionItems.ownerUserId, actor.id))).limit(1)
    if (!existing) return json({ error: 'Action item not found.' }, { status: 404 })

    if (body?.delete === true) {
      await db.delete(emailActionItems).where(and(eq(emailActionItems.id, taskId), eq(emailActionItems.ownerUserId, actor.id)))
      if (existing.threadUuid) await refreshThreadActionFlag(existing.threadUuid, actor.id)
      await writeAudit({
        ownerUserId: actor.id, actor, action: 'task_deleted', entityType: 'action_item',
        entityId: taskId, messageId: existing.messageId,
        summary: `Deleted action item "${existing.title}".`, before: { title: existing.title, status: existing.status }, request,
      })
      return json({ deleted: true })
    }

    const patch: Record<string, unknown> = { updatedAt: new Date() }
    const before: Record<string, unknown> = { status: existing.status, assignedTo: existing.assignedTo, dueAt: existing.dueAt, priority: existing.priority, title: existing.title }

    if (body?.status !== undefined) {
      const value = String(body.status)
      if (!ACTION_STATUSES.includes(value as never)) return badRequest(`Unknown status "${value}".`)
      patch.status = value
      patch.completedAt = value === 'completed' ? new Date() : null
    }
    if (typeof body?.assignedTo === 'string') patch.assignedTo = body.assignedTo.slice(0, 200)
    if (body?.dueAt !== undefined) {
      if (body.dueAt === null) patch.dueAt = null
      else {
        const parsed = new Date(String(body.dueAt))
        if (Number.isNaN(parsed.getTime())) return badRequest('Provide a valid ISO date for "dueAt".')
        patch.dueAt = parsed
      }
    }
    if (body?.priority !== undefined) {
      const value = String(body.priority)
      if (!PRIORITY_LEVELS.includes(value as never)) return badRequest(`Unknown priority "${value}".`)
      patch.priority = value
    }
    if (typeof body?.title === 'string' && body.title.trim()) patch.title = body.title.trim().slice(0, 200)
    if (typeof body?.description === 'string') patch.description = body.description.slice(0, 1000)

    if (Object.keys(patch).length === 1) return badRequest('No supported fields to update.')

    const [task] = await db.update(emailActionItems).set(patch)
      .where(and(eq(emailActionItems.id, taskId), eq(emailActionItems.ownerUserId, actor.id))).returning()
    if (existing.threadUuid) await refreshThreadActionFlag(existing.threadUuid, actor.id)

    await writeAudit({
      ownerUserId: actor.id, actor, action: 'task_updated', entityType: 'action_item',
      entityId: taskId, messageId: existing.messageId,
      summary: `Updated action item "${existing.title}" (${Object.keys(patch).filter((k) => k !== 'updatedAt').join(', ')}).`,
      before, after: patch, request,
    })
    return json({ task })
  } catch (error) {
    return serverError('Unable to update the action item.', error)
  }
}

async function refreshThreadActionFlag(threadUuid: string, ownerUserId: string) {
  const [row] = await db.select({ open: sql<number>`count(*)::int` }).from(emailActionItems)
    .where(and(
      eq(emailActionItems.threadUuid, threadUuid),
      eq(emailActionItems.ownerUserId, ownerUserId),
      inArray(emailActionItems.status, ['open', 'in_progress']),
    ))
  await db.update(emailThreads).set({ hasOpenAction: (row?.open ?? 0) > 0, updatedAt: new Date() })
    .where(and(eq(emailThreads.id, threadUuid), eq(emailThreads.ownerUserId, ownerUserId)))
}

// Each request runs in its own organisation context (see lib/db/tenant-context.ts).
export const GET = withTenant(handleGET)
export const PATCH = withTenant(handlePATCH)
