import { and, desc, eq, inArray, sql } from 'drizzle-orm'
import { db } from '@/lib/db/index'
import {
  emailAccounts, emailActionItems, emailAttachments, emailIntelligence,
  emailMessages, emailSecurityAlerts, emailThreads,
} from '@/lib/db/schema'
import { json, parseInteger, requireActor, serverError } from '@/lib/email-intelligence/api'
import { ensureEmailIntelligenceSchema } from '@/lib/email-intelligence/ddl'
import { knowledgeStats } from '@/lib/email-intelligence/rag-index'
import { notificationStats } from '@/lib/email-intelligence/notifications'
import { DEPARTMENTS, EMAIL_CATEGORIES } from '@/lib/email-intelligence/constants'
import { withTenant } from '@/lib/db/tenant-context'

export const dynamic = 'force-dynamic'

/**
 * GET /api/email-intelligence/intelligence
 * Aggregated dashboard for the signed-in role. Every aggregate is computed over
 * the same permission-scoped message set the list route uses, so the numbers on
 * the dashboard always match what the user can actually open.
 */
async function handleGET(request: Request) {
  const context = await requireActor(request)
  if (!context.ok) return context.response
  const { actor } = context

  try {
    await ensureEmailIntelligenceSchema()
    const url = new URL(request.url)
    const days = parseInteger(url.searchParams.get('days'), 30, 365)
    const since = new Date(Date.now() - days * 86_400_000)

    const scope = [eq(emailMessages.ownerUserId, actor.id), eq(emailMessages.isDeleted, false)]
    if (actor.allowedCategories !== '*') {
      scope.push(inArray(emailMessages.category, actor.allowedCategories.length ? actor.allowedCategories : ['Uncategorized']))
    }
    const where = and(...scope)
    const windowWhere = and(...scope, sql`${emailMessages.receivedAt} >= ${since}`)

    const [totals] = await db.select({
      total: sql<number>`count(*)::int`,
      unread: sql<number>`count(*) filter (where is_read = false)::int`,
      starred: sql<number>`count(*) filter (where is_starred)::int`,
      withAttachments: sql<number>`count(*) filter (where has_attachments)::int`,
      needsReview: sql<number>`count(*) filter (where needs_review)::int`,
      aiCompleted: sql<number>`count(*) filter (where ai_status = 'completed')::int`,
      aiFallback: sql<number>`count(*) filter (where ai_status = 'fallback')::int`,
      aiPending: sql<number>`count(*) filter (where ai_status in ('pending','processing'))::int`,
      quarantined: sql<number>`count(*) filter (where folder = 'quarantine')::int`,
      actionRequired: sql<number>`count(*) filter (where labels @> '["action-required"]'::jsonb)::int`,
      oldest: sql<string | null>`min(received_at)::text`,
      newest: sql<string | null>`max(received_at)::text`,
    }).from(emailMessages).where(where)

    const byCategory = await db.select({
      category: emailMessages.category,
      count: sql<number>`count(*)::int`,
    }).from(emailMessages).where(windowWhere)
      .groupBy(emailMessages.category).orderBy(desc(sql`count(*)`)).limit(40)

    const byDepartment = await db.select({
      department: emailMessages.department,
      count: sql<number>`count(*)::int`,
    }).from(emailMessages).where(windowWhere)
      .groupBy(emailMessages.department).orderBy(desc(sql`count(*)`)).limit(40)

    const byPriority = await db.select({
      priority: emailMessages.priority,
      count: sql<number>`count(*)::int`,
    }).from(emailMessages).where(windowWhere)
      .groupBy(emailMessages.priority).orderBy(emailMessages.priority)

    const bySecurity = await db.select({
      securityStatus: emailMessages.securityStatus,
      count: sql<number>`count(*)::int`,
      avgRisk: sql<number>`coalesce(avg(security_risk_score), 0)::float8`,
    }).from(emailMessages).where(windowWhere)
      .groupBy(emailMessages.securityStatus).orderBy(desc(sql`count(*)`))

    const byFolder = await db.select({
      folder: emailMessages.folder,
      count: sql<number>`count(*)::int`,
    }).from(emailMessages).where(where).groupBy(emailMessages.folder).orderBy(desc(sql`count(*)`))

    const timeline = await db.select({
      day: sql<string>`to_char(date_trunc('day', ${emailMessages.receivedAt}), 'YYYY-MM-DD')`,
      count: sql<number>`count(*)::int`,
      risky: sql<number>`count(*) filter (where security_risk_score >= 25)::int`,
    }).from(emailMessages).where(windowWhere)
      .groupBy(sql`date_trunc('day', ${emailMessages.receivedAt})`)
      .orderBy(sql`date_trunc('day', ${emailMessages.receivedAt})`)

    const topSenders = await db.select({
      sender: emailMessages.sender,
      senderName: emailMessages.senderName,
      count: sql<number>`count(*)::int`,
    }).from(emailMessages).where(windowWhere)
      .groupBy(emailMessages.sender, emailMessages.senderName)
      .orderBy(desc(sql`count(*)`)).limit(15)

    const [securityTotals] = await db.select({
      alerts: sql<number>`count(*)::int`,
      critical: sql<number>`count(*) filter (where severity = 'critical')::int`,
      high: sql<number>`count(*) filter (where severity = 'high_risk')::int`,
      open: sql<number>`count(*) filter (where status = 'open')::int`,
      quarantined: sql<number>`count(*) filter (where status = 'quarantined')::int`,
      resolved: sql<number>`count(*) filter (where status = 'resolved')::int`,
    }).from(emailSecurityAlerts).where(and(
      eq(emailSecurityAlerts.ownerUserId, actor.id),
      sql`${emailSecurityAlerts.createdAt} >= ${since}`,
    ))

    const threatTypes = await db.select({
      threatType: sql<string>`jsonb_array_elements_text(threat_types)`,
    }).from(emailSecurityAlerts).where(and(
      eq(emailSecurityAlerts.ownerUserId, actor.id),
      sql`${emailSecurityAlerts.createdAt} >= ${since}`,
    )).limit(2000)
    const threatCounts = new Map<string, number>()
    for (const row of threatTypes) threatCounts.set(row.threatType, (threatCounts.get(row.threatType) ?? 0) + 1)

    const [attachmentTotals] = await db.select({
      total: sql<number>`count(*)::int`,
      bytes: sql<number>`coalesce(sum(size_bytes), 0)::bigint`,
      risky: sql<number>`count(*) filter (where risk_level in ('high','critical'))::int`,
      pendingOcr: sql<number>`count(*) filter (where ocr_status = 'required')::int`,
    }).from(emailAttachments).where(eq(emailAttachments.ownerUserId, actor.id))

    const [actionTotals] = await db.select({
      open: sql<number>`count(*) filter (where status = 'open')::int`,
      inProgress: sql<number>`count(*) filter (where status = 'in_progress')::int`,
      overdue: sql<number>`count(*) filter (where status in ('open','in_progress') and due_at < now())::int`,
      completed: sql<number>`count(*) filter (where status = 'completed')::int`,
    }).from(emailActionItems).where(eq(emailActionItems.ownerUserId, actor.id))

    const [threadTotals] = await db.select({
      total: sql<number>`count(*)::int`,
      withOpenAction: sql<number>`count(*) filter (where has_open_action)::int`,
    }).from(emailThreads).where(eq(emailThreads.ownerUserId, actor.id))

    const [intelligenceTotals] = await db.select({
      records: sql<number>`count(*)::int`,
      avgConfidence: sql<number>`coalesce(avg(category_confidence), 0)::float8`,
      lowConfidence: sql<number>`count(*) filter (where needs_review)::int`,
      tokens: sql<number>`coalesce(sum(tokens_used), 0)::bigint`,
    }).from(emailIntelligence).where(eq(emailIntelligence.ownerUserId, actor.id))

    const accounts = await db.select({
      id: emailAccounts.id, provider: emailAccounts.provider, emailAddress: emailAccounts.emailAddress,
      connectionStatus: emailAccounts.connectionStatus, syncStatus: emailAccounts.syncStatus,
      lastSyncedAt: emailAccounts.lastSyncedAt, isActive: emailAccounts.isActive,
      syncError: emailAccounts.syncError, totalMessages: emailAccounts.totalMessages,
      unreadMessages: emailAccounts.unreadMessages, pendingProcessing: emailAccounts.pendingProcessing,
      securityAlerts: emailAccounts.securityAlerts,
    }).from(emailAccounts).where(eq(emailAccounts.ownerUserId, actor.id)).orderBy(desc(emailAccounts.createdAt))

    const recentAlerts = await db.select({
      id: emailSecurityAlerts.id, messageId: emailSecurityAlerts.messageId,
      severity: emailSecurityAlerts.severity, riskScore: emailSecurityAlerts.riskScore,
      threatTypes: emailSecurityAlerts.threatTypes, explanation: emailSecurityAlerts.explanation,
      status: emailSecurityAlerts.status, createdAt: emailSecurityAlerts.createdAt,
      subject: emailMessages.subject, sender: emailMessages.sender, senderName: emailMessages.senderName,
      receivedAt: emailMessages.receivedAt, category: emailMessages.category,
    }).from(emailSecurityAlerts)
      .innerJoin(emailMessages, and(
        eq(emailMessages.id, emailSecurityAlerts.messageId),
        eq(emailMessages.ownerUserId, emailSecurityAlerts.ownerUserId),
      ))
      .where(and(
        eq(emailSecurityAlerts.ownerUserId, actor.id),
        eq(emailMessages.isDeleted, false),
        ...(actor.allowedCategories === '*' ? [] : [inArray(emailMessages.category, actor.allowedCategories.length ? actor.allowedCategories : ['Uncategorized'])]),
      ))
      .orderBy(desc(emailSecurityAlerts.createdAt)).limit(12)

    const priorityInbox = await db.select({
      id: emailMessages.id, subject: emailMessages.subject, sender: emailMessages.sender,
      senderName: emailMessages.senderName, preview: emailMessages.preview,
      receivedAt: emailMessages.receivedAt, priority: emailMessages.priority,
      category: emailMessages.category, department: emailMessages.department,
      securityStatus: emailMessages.securityStatus, companyId: emailMessages.companyId,
      isRead: emailMessages.isRead,
    }).from(emailMessages)
      .where(and(...scope, inArray(emailMessages.priority, ['P0', 'P1']), eq(emailMessages.isRead, false)))
      .orderBy(emailMessages.priority, desc(emailMessages.receivedAt)).limit(15)

    const knowledge = await knowledgeStats(actor.id)
    const notifications = await notificationStats(actor.id)

    return json({
      role: actor.role,
      department: actor.department,
      categoryScope: actor.allowedCategories,
      windowDays: days,
      totals: totals ?? {},
      byCategory: fillMissing(byCategory, EMAIL_CATEGORIES, 'category'),
      byDepartment: fillMissing(byDepartment, DEPARTMENTS, 'department'),
      byPriority,
      bySecurity,
      byFolder,
      timeline,
      topSenders,
      security: {
        ...(securityTotals ?? {}),
        threatCounts: [...threatCounts.entries()].sort((a, b) => b[1] - a[1]).map(([type, count]) => ({ type, count })),
      },
      attachments: attachmentTotals ?? {},
      actionItems: actionTotals ?? {},
      threads: threadTotals ?? {},
      intelligence: intelligenceTotals ?? {},
      accounts,
      recentAlerts,
      priorityInbox,
      knowledge,
      notifications,
    })
  } catch (error) {
    return serverError('Unable to build the Email Intelligence dashboard.', error)
  }
}

/** Keeps zero-count categories/departments visible so charts do not shift shape. */
function fillMissing<T extends Record<string, unknown>>(rows: T[], universe: readonly string[], key: string): T[] {
  const present = new Set(rows.map((row) => String(row[key])))
  const missing = universe
    .filter((value) => !present.has(value))
    .map((value) => ({ [key]: value, count: 0 }) as unknown as T)
  return [...rows, ...missing]
}

// Each request runs in its own organisation context (see lib/db/tenant-context.ts).
export const GET = withTenant(handleGET)
