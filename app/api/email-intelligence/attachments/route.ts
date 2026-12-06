import { and, desc, eq, inArray, sql } from 'drizzle-orm'
import { db } from '@/lib/db/index'
import { emailAttachments, emailMessages } from '@/lib/db/schema'
import { badRequest, json, parseInteger, requireActor, serverError } from '@/lib/email-intelligence/api'
import { writeAudit } from '@/lib/email-intelligence/audit'
import { ensureEmailIntelligenceSchema } from '@/lib/email-intelligence/ddl'
import { scanAttachment } from '@/lib/email-intelligence/security-scan'
import { indexEmailKnowledge } from '@/lib/email-intelligence/rag-index'
import { getSettings } from '@/lib/email-intelligence/audit'
import { recipientAddresses } from '@/lib/email-intelligence/text'
import { withTenant } from '@/lib/db/tenant-context'

export const dynamic = 'force-dynamic'
export const maxDuration = 120

/**
 * GET /api/email-intelligence/attachments
 * Attachment inventory with scan status, risk level and extracted-text state.
 * Scoped by the parent message's category so the attachment list cannot become a
 * side channel around role-based access.
 */
async function handleGET(request: Request) {
  const context = await requireActor(request)
  if (!context.ok) return context.response
  const { actor } = context

  try {
    await ensureEmailIntelligenceSchema()
    const url = new URL(request.url)
    const limit = parseInteger(url.searchParams.get('limit'), 50, 200)
    const messageId = url.searchParams.get('messageId')
    const riskLevel = url.searchParams.get('riskLevel')
    const typeFamily = url.searchParams.get('typeFamily')
    const scanStatus = url.searchParams.get('scanStatus')
    const ocrStatus = url.searchParams.get('ocrStatus')
    const term = (url.searchParams.get('q') ?? '').trim().toLowerCase()

    const conditions = [eq(emailAttachments.ownerUserId, actor.id), eq(emailMessages.isDeleted, false)]
    if (actor.allowedCategories !== '*') {
      conditions.push(inArray(emailMessages.category, actor.allowedCategories.length ? actor.allowedCategories : ['Uncategorized']))
    }
    if (messageId) conditions.push(eq(emailAttachments.messageId, messageId))
    if (riskLevel) conditions.push(eq(emailAttachments.riskLevel, riskLevel))
    if (typeFamily) conditions.push(eq(emailAttachments.typeFamily, typeFamily))
    if (scanStatus) conditions.push(eq(emailAttachments.scanStatus, scanStatus))
    if (ocrStatus) conditions.push(eq(emailAttachments.ocrStatus, ocrStatus))
    if (term) conditions.push(sql`lower(${emailAttachments.filename}) like ${`%${term}%`}`)

    const rows = await db.select({
      id: emailAttachments.id,
      messageId: emailAttachments.messageId,
      accountId: emailAttachments.accountId,
      companyId: emailAttachments.companyId,
      filename: emailAttachments.filename,
      mimeType: emailAttachments.mimeType,
      sizeBytes: emailAttachments.sizeBytes,
      sha256: emailAttachments.sha256,
      blobPathname: emailAttachments.blobPathname,
      typeFamily: emailAttachments.typeFamily,
      documentType: emailAttachments.documentType,
      pageCount: emailAttachments.pageCount,
      hasExtractedText: sql<boolean>`(${emailAttachments.extractedText} is not null and length(${emailAttachments.extractedText}) > 0)`,
      extractedTextLength: sql<number>`coalesce(length(${emailAttachments.extractedText}), 0)::int`,
      ocrStatus: emailAttachments.ocrStatus,
      scanStatus: emailAttachments.scanStatus,
      riskLevel: emailAttachments.riskLevel,
      riskReasons: emailAttachments.riskReasons,
      isArchive: emailAttachments.isArchive,
      isPasswordProtected: emailAttachments.isPasswordProtected,
      processingStatus: emailAttachments.processingStatus,
      createdAt: emailAttachments.createdAt,
      subject: emailMessages.subject,
      sender: emailMessages.sender,
      senderName: emailMessages.senderName,
      receivedAt: emailMessages.receivedAt,
      category: emailMessages.category,
      department: emailMessages.department,
    }).from(emailAttachments)
      .innerJoin(emailMessages, and(
        eq(emailMessages.id, emailAttachments.messageId),
        eq(emailMessages.ownerUserId, emailAttachments.ownerUserId),
      ))
      .where(and(...conditions))
      .orderBy(desc(emailAttachments.createdAt))
      .limit(limit)

    const [stats] = await db.select({
      total: sql<number>`count(*)::int`,
      bytes: sql<number>`coalesce(sum(${emailAttachments.sizeBytes}), 0)::bigint`,
      stored: sql<number>`count(*) filter (where ${emailAttachments.blobPathname} is not null)::int`,
      withText: sql<number>`count(*) filter (where length(coalesce(${emailAttachments.extractedText}, '')) > 0)::int`,
      pendingOcr: sql<number>`count(*) filter (where ${emailAttachments.ocrStatus} = 'required')::int`,
      risky: sql<number>`count(*) filter (where ${emailAttachments.riskLevel} in ('high','critical'))::int`,
      archives: sql<number>`count(*) filter (where ${emailAttachments.isArchive})::int`,
      passwordProtected: sql<number>`count(*) filter (where ${emailAttachments.isPasswordProtected})::int`,
    }).from(emailAttachments).where(eq(emailAttachments.ownerUserId, actor.id))

    const byType = await db.select({
      typeFamily: emailAttachments.typeFamily,
      count: sql<number>`count(*)::int`,
      bytes: sql<number>`coalesce(sum(${emailAttachments.sizeBytes}), 0)::bigint`,
    }).from(emailAttachments).where(eq(emailAttachments.ownerUserId, actor.id))
      .groupBy(emailAttachments.typeFamily).orderBy(desc(sql`count(*)`))

    return json({ attachments: rows, stats: stats ?? {}, byType })
  } catch (error) {
    return serverError('Unable to load attachments.', error)
  }
}

/**
 * POST /api/email-intelligence/attachments
 * Re-runs the static scan on one attachment and, when text was extracted,
 * re-indexes the parent message so the knowledge layer picks it up.
 * Attachment bytes are never executed — only hashed, type-validated and scanned.
 */
async function handlePOST(request: Request) {
  const context = await requireActor(request)
  if (!context.ok) return context.response
  const { actor } = context

  try {
    await ensureEmailIntelligenceSchema()
    const body = await request.json().catch(() => null)
    const attachmentId = String(body?.attachmentId ?? '').trim()
    if (!attachmentId) return badRequest('Provide the "attachmentId".')

    const [attachment] = await db.select().from(emailAttachments)
      .where(and(eq(emailAttachments.id, attachmentId), eq(emailAttachments.ownerUserId, actor.id))).limit(1)
    if (!attachment) return json({ error: 'Attachment not found.' }, { status: 404 })

    const [message] = await db.select().from(emailMessages)
      .where(and(eq(emailMessages.id, attachment.messageId), eq(emailMessages.ownerUserId, actor.id))).limit(1)
    if (!message) return json({ error: 'Parent email not found.' }, { status: 404 })
    if (actor.allowedCategories !== '*' && !actor.allowedCategories.includes(message.category)) {
      return json({ error: `Your role (${actor.role}) does not have access to ${message.category} correspondence.` }, { status: 403 })
    }

    const scan = scanAttachment({
      filename: attachment.filename,
      mimeType: attachment.mimeType,
      sizeBytes: attachment.sizeBytes,
    })

    const [updated] = await db.update(emailAttachments).set({
      riskLevel: scan.riskLevel,
      riskReasons: scan.reasons,
      isArchive: scan.isArchive,
      typeFamily: scan.typeFamily,
      scanStatus: 'static_scanned',
      updatedAt: new Date(),
    }).where(and(eq(emailAttachments.id, attachmentId), eq(emailAttachments.ownerUserId, actor.id)))
      .returning({ id: emailAttachments.id, riskLevel: emailAttachments.riskLevel, riskReasons: emailAttachments.riskReasons, scanStatus: emailAttachments.scanStatus })

    // Re-index the message so any newly extracted attachment text is searchable.
    const settings = await getSettings(actor.id)
    let reindexed = false
    if (settings.ragIndexingEnabled && attachment.extractedText) {
      const chunks = await indexEmailKnowledge({
        messageId: message.id, ownerUserId: actor.id, accountId: message.accountId,
        companyId: message.companyId, threadUuid: message.threadUuid,
        subject: message.subject, sender: message.sender, senderName: message.senderName,
        recipients: recipientAddresses(message.recipients),
        receivedAt: message.receivedAt, bodyText: message.bodyText,
        category: message.category, department: message.department,
        confidentiality: 'Internal', securityStatus: message.securityStatus,
        attachmentText: attachment.extractedText,
      })
      reindexed = chunks > 0
    }

    await writeAudit({
      ownerUserId: actor.id, actor, action: 'attachment_scanned', entityType: 'attachment',
      entityId: attachmentId, messageId: message.id, accountId: message.accountId,
      summary: `Re-scanned attachment "${attachment.filename}" — risk ${scan.riskLevel}${scan.reasons.length ? `: ${scan.reasons[0]}` : ''}.`,
      before: { riskLevel: attachment.riskLevel, scanStatus: attachment.scanStatus },
      after: { riskLevel: scan.riskLevel, reindexed }, request,
    })

    return json({ attachment: updated, reindexed, reasons: scan.reasons })
  } catch (error) {
    return serverError('Unable to scan the attachment.', error)
  }
}

// Each request runs in its own organisation context (see lib/db/tenant-context.ts).
export const GET = withTenant(handleGET)
export const POST = withTenant(handlePOST)
