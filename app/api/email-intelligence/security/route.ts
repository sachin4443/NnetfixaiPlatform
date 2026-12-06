import { and, desc, eq, inArray, sql } from 'drizzle-orm'
import { db } from '@/lib/db/index'
import { emailAttachments, emailMessages, emailSecurityAlerts } from '@/lib/db/schema'
import {
  badRequest, canManageSecurity, forbidden, json, parseInteger, requireActor, serverError,
} from '@/lib/email-intelligence/api'
import { writeAudit } from '@/lib/email-intelligence/audit'
import { ensureEmailIntelligenceSchema } from '@/lib/email-intelligence/ddl'
import { THREAT_TYPES } from '@/lib/email-intelligence/constants'
import { withTenant } from '@/lib/db/tenant-context'

export const dynamic = 'force-dynamic'

/**
 * GET /api/email-intelligence/security
 * Security alert centre. Alerts are joined to their message and filtered by the
 * caller's category scope, so a role that cannot read Legal mail also cannot see
 * Legal security alerts.
 */
async function handleGET(request: Request) {
  const context = await requireActor(request)
  if (!context.ok) return context.response
  const { actor } = context

  try {
    await ensureEmailIntelligenceSchema()
    const url = new URL(request.url)
    const limit = parseInteger(url.searchParams.get('limit'), 50, 200)
    const severity = url.searchParams.get('severity')
    const status = url.searchParams.get('status')
    const threatType = url.searchParams.get('threatType')
    const minRisk = Number(url.searchParams.get('minRisk') ?? 0) || 0

    const conditions = [eq(emailSecurityAlerts.ownerUserId, actor.id), eq(emailMessages.isDeleted, false)]
    if (actor.allowedCategories !== '*') {
      conditions.push(inArray(emailMessages.category, actor.allowedCategories.length ? actor.allowedCategories : ['Uncategorized']))
    }
    if (severity) conditions.push(eq(emailSecurityAlerts.severity, severity))
    if (status) conditions.push(eq(emailSecurityAlerts.status, status))
    if (threatType) conditions.push(sql`${emailSecurityAlerts.threatTypes} @> ${JSON.stringify([threatType])}::jsonb`)
    if (minRisk > 0) conditions.push(sql`${emailSecurityAlerts.riskScore} >= ${minRisk}`)

    const where = and(...conditions)
    const [countRow] = await db.select({ total: sql<number>`count(*)::int` }).from(emailSecurityAlerts)
      .innerJoin(emailMessages, and(
        eq(emailMessages.id, emailSecurityAlerts.messageId),
        eq(emailMessages.ownerUserId, emailSecurityAlerts.ownerUserId),
      )).where(where)

    const alerts = await db.select({
      id: emailSecurityAlerts.id,
      messageId: emailSecurityAlerts.messageId,
      accountId: emailSecurityAlerts.accountId,
      severity: emailSecurityAlerts.severity,
      classification: emailSecurityAlerts.classification,
      riskScore: emailSecurityAlerts.riskScore,
      threatTypes: emailSecurityAlerts.threatTypes,
      findings: emailSecurityAlerts.findings,
      explanation: emailSecurityAlerts.explanation,
      suspiciousUrls: emailSecurityAlerts.suspiciousUrls,
      attachmentRisk: emailSecurityAlerts.attachmentRisk,
      authentication: emailSecurityAlerts.authentication,
      status: emailSecurityAlerts.status,
      resolvedBy: emailSecurityAlerts.resolvedBy,
      resolvedAt: emailSecurityAlerts.resolvedAt,
      resolutionNote: emailSecurityAlerts.resolutionNote,
      createdAt: emailSecurityAlerts.createdAt,
      subject: emailMessages.subject,
      sender: emailMessages.sender,
      senderName: emailMessages.senderName,
      senderDomain: emailMessages.senderDomain,
      receivedAt: emailMessages.receivedAt,
      category: emailMessages.category,
      department: emailMessages.department,
      folder: emailMessages.folder,
      priority: emailMessages.priority,
      companyId: emailMessages.companyId,
    }).from(emailSecurityAlerts)
      .innerJoin(emailMessages, and(
        eq(emailMessages.id, emailSecurityAlerts.messageId),
        eq(emailMessages.ownerUserId, emailSecurityAlerts.ownerUserId),
      ))
      .where(where)
      .orderBy(desc(emailSecurityAlerts.riskScore), desc(emailSecurityAlerts.createdAt))
      .limit(limit)

    const [summary] = await db.select({
      total: sql<number>`count(*)::int`,
      critical: sql<number>`count(*) filter (where ${emailSecurityAlerts.severity} = 'critical')::int`,
      highRisk: sql<number>`count(*) filter (where ${emailSecurityAlerts.severity} = 'high_risk')::int`,
      suspicious: sql<number>`count(*) filter (where ${emailSecurityAlerts.severity} = 'suspicious')::int`,
      informational: sql<number>`count(*) filter (where ${emailSecurityAlerts.severity} = 'informational')::int`,
      open: sql<number>`count(*) filter (where ${emailSecurityAlerts.status} = 'open')::int`,
      quarantined: sql<number>`count(*) filter (where ${emailSecurityAlerts.status} = 'quarantined')::int`,
      resolved: sql<number>`count(*) filter (where ${emailSecurityAlerts.status} = 'resolved')::int`,
      falsePositive: sql<number>`count(*) filter (where ${emailSecurityAlerts.status} = 'false_positive')::int`,
      avgRisk: sql<number>`coalesce(avg(${emailSecurityAlerts.riskScore}), 0)::float8`,
    }).from(emailSecurityAlerts).where(eq(emailSecurityAlerts.ownerUserId, actor.id))

    const threatRows = await db.select({
      threatType: sql<string>`jsonb_array_elements_text(${emailSecurityAlerts.threatTypes})`,
    }).from(emailSecurityAlerts).where(eq(emailSecurityAlerts.ownerUserId, actor.id)).limit(5000)
    const threatCounts = new Map<string, number>()
    for (const row of threatRows) threatCounts.set(row.threatType, (threatCounts.get(row.threatType) ?? 0) + 1)

    const riskyAttachments = await db.select({
      id: emailAttachments.id, messageId: emailAttachments.messageId, filename: emailAttachments.filename,
      mimeType: emailAttachments.mimeType, sizeBytes: emailAttachments.sizeBytes, sha256: emailAttachments.sha256,
      typeFamily: emailAttachments.typeFamily, riskLevel: emailAttachments.riskLevel,
      riskReasons: emailAttachments.riskReasons, scanStatus: emailAttachments.scanStatus,
      isArchive: emailAttachments.isArchive, isPasswordProtected: emailAttachments.isPasswordProtected,
      subject: emailMessages.subject, sender: emailMessages.sender, receivedAt: emailMessages.receivedAt,
    }).from(emailAttachments)
      .innerJoin(emailMessages, and(
        eq(emailMessages.id, emailAttachments.messageId),
        eq(emailMessages.ownerUserId, emailAttachments.ownerUserId),
      ))
      .where(and(
        eq(emailAttachments.ownerUserId, actor.id),
        inArray(emailAttachments.riskLevel, ['medium', 'high', 'critical']),
        eq(emailMessages.isDeleted, false),
      ))
      .orderBy(desc(emailAttachments.createdAt)).limit(30)

    return json({
      alerts,
      total: countRow?.total ?? 0,
      summary: summary ?? {},
      threatCounts: [...threatCounts.entries()].sort((a, b) => b[1] - a[1]).map(([type, count]) => ({ type, count })),
      riskyAttachments,
      threatVocabulary: THREAT_TYPES,
      canManageSecurity: canManageSecurity(actor),
    })
  } catch (error) {
    return serverError('Unable to load security alerts.', error)
  }
}

/**
 * PATCH /api/email-intelligence/security
 * Resolve, quarantine, release or mark an alert a false positive. Privileged and
 * fully audited: the before/after state is written to the audit log.
 */
async function handlePATCH(request: Request) {
  const context = await requireActor(request)
  if (!context.ok) return context.response
  const { actor } = context
  if (!canManageSecurity(actor)) return forbidden('Only Super Admin, Admin or IT Administrator may resolve security alerts.')

  try {
    await ensureEmailIntelligenceSchema()
    const body = await request.json().catch(() => null)
    const alertId = String(body?.alertId ?? '').trim()
    if (!alertId) return badRequest('Provide the "alertId".')
    const status = String(body?.status ?? '').trim()
    const allowed = ['open', 'investigating', 'quarantined', 'resolved', 'false_positive']
    if (!allowed.includes(status)) return badRequest(`Unknown status "${status}". Allowed: ${allowed.join(', ')}.`)

    const [alert] = await db.select().from(emailSecurityAlerts)
      .where(and(eq(emailSecurityAlerts.id, alertId), eq(emailSecurityAlerts.ownerUserId, actor.id))).limit(1)
    if (!alert) return json({ error: 'Security alert not found.' }, { status: 404 })

    const note = typeof body?.note === 'string' ? body.note.slice(0, 1000) : null
    const [updated] = await db.update(emailSecurityAlerts).set({
      status,
      resolvedBy: status === 'resolved' || status === 'false_positive' ? actor.email : null,
      resolvedAt: status === 'resolved' || status === 'false_positive' ? new Date() : null,
      resolutionNote: note,
      updatedAt: new Date(),
    }).where(and(eq(emailSecurityAlerts.id, alertId), eq(emailSecurityAlerts.ownerUserId, actor.id)))
      .returning({ id: emailSecurityAlerts.id, status: emailSecurityAlerts.status })

    // Quarantine and release move the underlying message between folders.
    if (alert.messageId && (status === 'quarantined' || status === 'resolved' || status === 'false_positive')) {
      const targetFolder = status === 'quarantined' ? 'quarantine' : 'inbox'
      await db.update(emailMessages).set({
        folder: targetFolder,
        securityStatus: status === 'quarantined' ? 'quarantined' : status === 'false_positive' ? 'scanned_safe' : 'reviewed',
        updatedAt: new Date(),
      }).where(and(eq(emailMessages.id, alert.messageId), eq(emailMessages.ownerUserId, actor.id)))
    }

    await writeAudit({
      ownerUserId: actor.id, actor, action: 'security_alert_resolved', entityType: 'security_alert',
      entityId: alertId, messageId: alert.messageId, accountId: alert.accountId,
      summary: `Security alert ${alertId} moved from "${alert.status}" to "${status}".${note ? ` Note: ${note}` : ''}`,
      before: { status: alert.status, riskScore: alert.riskScore, threatTypes: alert.threatTypes },
      after: { status, note }, request,
    })
    return json({ alert: updated })
  } catch (error) {
    return serverError('Unable to update the security alert.', error)
  }
}

// Each request runs in its own organisation context (see lib/db/tenant-context.ts).
export const GET = withTenant(handleGET)
export const PATCH = withTenant(handlePATCH)
