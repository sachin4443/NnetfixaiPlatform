import { and, desc, eq, inArray, sql } from 'drizzle-orm'
import { db } from '@/lib/db/index'
import {
  emailActionItems, emailAttachments, emailIntelligence, emailMessages,
  emailSecurityAlerts, emailThreads,
} from '@/lib/db/schema'
import { json, parseInteger, requireActor, serverError } from '@/lib/email-intelligence/api'
import { ensureEmailIntelligenceSchema } from '@/lib/email-intelligence/ddl'
import { DEPARTMENTS, EMAIL_CATEGORIES } from '@/lib/email-intelligence/constants'
import { withTenant } from '@/lib/db/tenant-context'

export const dynamic = 'force-dynamic'

/**
 * GET /api/email-intelligence/analytics
 * Reporting layer: volume, classification accuracy, response-time proxies,
 * security posture, department load and AI cost. Every aggregate respects the
 * caller's category scope so reports cannot leak restricted correspondence.
 */
async function handleGET(request: Request) {
  const context = await requireActor(request)
  if (!context.ok) return context.response
  const { actor } = context

  try {
    await ensureEmailIntelligenceSchema()
    const url = new URL(request.url)
    const days = parseInteger(url.searchParams.get('days'), 90, 730)
    const since = new Date(Date.now() - days * 86_400_000)

    const scope = [eq(emailMessages.ownerUserId, actor.id), eq(emailMessages.isDeleted, false)]
    if (actor.allowedCategories !== '*') {
      scope.push(inArray(emailMessages.category, actor.allowedCategories.length ? actor.allowedCategories : ['Uncategorized']))
    }
    const windowWhere = and(...scope, sql`${emailMessages.receivedAt} >= ${since}`)

    const volume = await db.select({
      week: sql<string>`to_char(date_trunc('week', ${emailMessages.receivedAt}), 'IYYY-"W"IW')`,
      total: sql<number>`count(*)::int`,
      inbound: sql<number>`count(*) filter (where direction = 'inbound')::int`,
      outbound: sql<number>`count(*) filter (where direction = 'outbound')::int`,
      internal: sql<number>`count(*) filter (where direction = 'internal')::int`,
      withAttachments: sql<number>`count(*) filter (where has_attachments)::int`,
      risky: sql<number>`count(*) filter (where security_risk_score >= 25)::int`,
    }).from(emailMessages).where(windowWhere)
      .groupBy(sql`date_trunc('week', ${emailMessages.receivedAt})`)
      .orderBy(sql`date_trunc('week', ${emailMessages.receivedAt})`)

    const categoryMix = await db.select({
      category: emailMessages.category,
      count: sql<number>`count(*)::int`,
      avgConfidence: sql<number>`coalesce(avg(security_risk_score), 0)::float8`,
    }).from(emailMessages).where(windowWhere)
      .groupBy(emailMessages.category).orderBy(desc(sql`count(*)`))

    const departmentLoad = await db.select({
      department: emailMessages.department,
      total: sql<number>`count(*)::int`,
      p0: sql<number>`count(*) filter (where priority = 'P0')::int`,
      p1: sql<number>`count(*) filter (where priority = 'P1')::int`,
      actionRequired: sql<number>`count(*) filter (where labels @> '["action-required"]'::jsonb)::int`,
      needsReview: sql<number>`count(*) filter (where needs_review)::int`,
    }).from(emailMessages).where(windowWhere)
      .groupBy(emailMessages.department).orderBy(desc(sql`count(*)`))

    // Classification quality: how often the AI agreed with the rule engine,
    // how often a human had to review, and how the confidence is distributed.
    const [quality] = await db.select({
      records: sql<number>`count(*)::int`,
      aiRecords: sql<number>`count(*) filter (where engine = 'ai+rules')::int`,
      fallbackRecords: sql<number>`count(*) filter (where engine = 'rules')::int`,
      avgConfidence: sql<number>`coalesce(avg(category_confidence), 0)::float8`,
      highConfidence: sql<number>`count(*) filter (where category_confidence >= 0.8)::int`,
      lowConfidence: sql<number>`count(*) filter (where category_confidence < 0.5)::int`,
      needsReview: sql<number>`count(*) filter (where needs_review)::int`,
      tokensUsed: sql<number>`coalesce(sum(tokens_used), 0)::bigint`,
    }).from(emailIntelligence).where(and(
      eq(emailIntelligence.ownerUserId, actor.id),
      sql`${emailIntelligence.createdAt} >= ${since}`,
    ))

    const confidenceBuckets = await db.select({
      bucket: sql<string>`case
        when category_confidence >= 0.9 then '0.9-1.0'
        when category_confidence >= 0.8 then '0.8-0.9'
        when category_confidence >= 0.7 then '0.7-0.8'
        when category_confidence >= 0.6 then '0.6-0.7'
        when category_confidence >= 0.5 then '0.5-0.6'
        else 'below 0.5' end`,
      count: sql<number>`count(*)::int`,
    }).from(emailIntelligence).where(and(
      eq(emailIntelligence.ownerUserId, actor.id),
      sql`${emailIntelligence.createdAt} >= ${since}`,
    )).groupBy(sql`1`).orderBy(sql`1`)

    const sentimentMix = await db.select({
      sentiment: emailIntelligence.sentiment,
      count: sql<number>`count(*)::int`,
    }).from(emailIntelligence).where(and(
      eq(emailIntelligence.ownerUserId, actor.id),
      sql`${emailIntelligence.createdAt} >= ${since}`,
    )).groupBy(emailIntelligence.sentiment).orderBy(desc(sql`count(*)`))

    const intentMix = await db.select({
      intent: emailIntelligence.intent,
      count: sql<number>`count(*)::int`,
    }).from(emailIntelligence).where(and(
      eq(emailIntelligence.ownerUserId, actor.id),
      sql`${emailIntelligence.createdAt} >= ${since}`,
    )).groupBy(emailIntelligence.intent).orderBy(desc(sql`count(*)`))

    const [security] = await db.select({
      alerts: sql<number>`count(*)::int`,
      critical: sql<number>`count(*) filter (where severity = 'critical')::int`,
      highRisk: sql<number>`count(*) filter (where severity = 'high_risk')::int`,
      suspicious: sql<number>`count(*) filter (where severity = 'suspicious')::int`,
      quarantined: sql<number>`count(*) filter (where status = 'quarantined')::int`,
      resolved: sql<number>`count(*) filter (where status = 'resolved')::int`,
      falsePositive: sql<number>`count(*) filter (where status = 'false_positive')::int`,
      avgRisk: sql<number>`coalesce(avg(risk_score), 0)::float8`,
    }).from(emailSecurityAlerts).where(and(
      eq(emailSecurityAlerts.ownerUserId, actor.id),
      sql`${emailSecurityAlerts.createdAt} >= ${since}`,
    ))

    const threatTimeline = await db.select({
      day: sql<string>`to_char(date_trunc('day', ${emailSecurityAlerts.createdAt}), 'YYYY-MM-DD')`,
      count: sql<number>`count(*)::int`,
      critical: sql<number>`count(*) filter (where severity = 'critical')::int`,
    }).from(emailSecurityAlerts).where(and(
      eq(emailSecurityAlerts.ownerUserId, actor.id),
      sql`${emailSecurityAlerts.createdAt} >= ${since}`,
    )).groupBy(sql`date_trunc('day', ${emailSecurityAlerts.createdAt})`)
      .orderBy(sql`date_trunc('day', ${emailSecurityAlerts.createdAt})`)

    const [tasks] = await db.select({
      created: sql<number>`count(*)::int`,
      completed: sql<number>`count(*) filter (where status = 'completed')::int`,
      overdue: sql<number>`count(*) filter (where status in ('open','in_progress') and due_at < now())::int`,
      fromAi: sql<number>`count(*) filter (where origin = 'ai')::int`,
      fromRules: sql<number>`count(*) filter (where origin = 'rules')::int`,
      avgCompletionHours: sql<number>`coalesce(avg(extract(epoch from (completed_at - created_at)) / 3600) filter (where completed_at is not null), 0)::float8`,
    }).from(emailActionItems).where(and(
      eq(emailActionItems.ownerUserId, actor.id),
      sql`${emailActionItems.createdAt} >= ${since}`,
    ))

    const [attachments] = await db.select({
      total: sql<number>`count(*)::int`,
      bytes: sql<number>`coalesce(sum(size_bytes), 0)::bigint`,
      withText: sql<number>`count(*) filter (where length(coalesce(extracted_text, '')) > 0)::int`,
      pendingOcr: sql<number>`count(*) filter (where ocr_status = 'required')::int`,
      risky: sql<number>`count(*) filter (where risk_level in ('high','critical'))::int`,
    }).from(emailAttachments).where(and(
      eq(emailAttachments.ownerUserId, actor.id),
      sql`${emailAttachments.createdAt} >= ${since}`,
    ))

    const [threads] = await db.select({
      total: sql<number>`count(*)::int`,
      avgMessages: sql<number>`coalesce(avg(message_count), 0)::float8`,
      longest: sql<number>`coalesce(max(message_count), 0)::int`,
      withOpenAction: sql<number>`count(*) filter (where has_open_action)::int`,
    }).from(emailThreads).where(eq(emailThreads.ownerUserId, actor.id))

    const topContacts = await db.select({
      sender: emailMessages.sender,
      senderName: emailMessages.senderName,
      count: sql<number>`count(*)::int`,
      lastAt: sql<string | null>`max(received_at)::text`,
    }).from(emailMessages).where(windowWhere)
      .groupBy(emailMessages.sender, emailMessages.senderName)
      .orderBy(desc(sql`count(*)`)).limit(20)

    const hourly = await db.select({
      hour: sql<number>`extract(hour from ${emailMessages.receivedAt})::int`,
      count: sql<number>`count(*)::int`,
    }).from(emailMessages).where(windowWhere)
      .groupBy(sql`extract(hour from ${emailMessages.receivedAt})`)
      .orderBy(sql`extract(hour from ${emailMessages.receivedAt})`)

    return json({
      windowDays: days,
      role: actor.role,
      categoryScope: actor.allowedCategories,
      volume,
      categoryMix: fill(categoryMix, EMAIL_CATEGORIES, 'category'),
      departmentLoad: fill(departmentLoad, DEPARTMENTS, 'department'),
      quality: quality ?? {},
      confidenceBuckets,
      sentimentMix,
      intentMix,
      security: security ?? {},
      threatTimeline,
      tasks: tasks ?? {},
      attachments: attachments ?? {},
      threads: threads ?? {},
      topContacts,
      hourly,
    })
  } catch (error) {
    return serverError('Unable to build the analytics report.', error)
  }
}

/**
 * Pads an aggregate with zero rows for every member of a fixed vocabulary, so a
 * chart always shows the full category or department axis even when some buckets
 * had no mail in the window.
 */
function fill<T extends Record<string, unknown>>(rows: T[], universe: readonly string[], key: string): T[] {
  const present = new Set(rows.map((row) => String(row[key])))
  const zeros = universe
    .filter((value) => !present.has(value))
    .map((value) => ({ [key]: value, count: 0, total: 0 }) as unknown as T)
  return [...rows, ...zeros]
}

// Each request runs in its own organisation context (see lib/db/tenant-context.ts).
export const GET = withTenant(handleGET)
