import { and, asc, eq, sql } from 'drizzle-orm'
import { db } from '@/lib/db/index'
import {
  emailAccounts, emailActionItems, emailAttachments, emailIntelligence, emailKnowledgeChunks,
  emailMessages, emailSecurityAlerts, emailThreads, organizationMasterCompanies,
} from '@/lib/db/schema'
import { AI_RATE_RULES, checkRateLimit, rateLimitResponse } from '@/lib/email-intelligence/rate-limit'
import {
  badRequest, canManageSecurity, json, notFound, requireActor, serverError, type ApiActor,
} from '@/lib/email-intelligence/api'
import { writeAudit } from '@/lib/email-intelligence/audit'
import { ensureEmailIntelligenceSchema } from '@/lib/email-intelligence/ddl'
import { FOLDERS } from '@/lib/email-intelligence/constants'
import { removeEmailKnowledge } from '@/lib/email-intelligence/rag-index'
import { withTenant } from '@/lib/db/tenant-context'

export const dynamic = 'force-dynamic'

type Params = { params: Promise<{ id: string }> }

/** Enforces the role-based category allowlist on a single message read. */
function canRead(actor: ApiActor, category: string): boolean {
  if (actor.allowedCategories === '*') return true
  return actor.allowedCategories.includes(category)
}

async function loadMessage(ownerUserId: string, id: string) {
  const [message] = await db.select().from(emailMessages)
    .where(and(eq(emailMessages.id, id), eq(emailMessages.ownerUserId, ownerUserId), eq(emailMessages.isDeleted, false)))
    .limit(1)
  return message ?? null
}

/** GET /api/email-intelligence/messages/:id — full intelligence record. */
async function handleGET(request: Request, { params }: Params) {
  const context = await requireActor(request)
  if (!context.ok) return context.response
  const { actor } = context
  const { id } = await params

  try {
    await ensureEmailIntelligenceSchema()
    const message = await loadMessage(actor.id, id)
    if (!message) return notFound('Email not found.')
    if (!canRead(actor, message.category)) {
      return json({ error: `Your role (${actor.role}) does not have access to ${message.category} correspondence.` }, { status: 403 })
    }

    const [intelligence] = await db.select().from(emailIntelligence)
      .where(and(eq(emailIntelligence.messageId, id), eq(emailIntelligence.ownerUserId, actor.id))).limit(1)
    const [security] = await db.select().from(emailSecurityAlerts)
      .where(and(eq(emailSecurityAlerts.messageId, id), eq(emailSecurityAlerts.ownerUserId, actor.id))).limit(1)
    const attachments = await db.select().from(emailAttachments)
      .where(and(eq(emailAttachments.messageId, id), eq(emailAttachments.ownerUserId, actor.id)))
      .orderBy(asc(emailAttachments.filename))
    const actions = await db.select().from(emailActionItems)
      .where(and(eq(emailActionItems.messageId, id), eq(emailActionItems.ownerUserId, actor.id)))
      .orderBy(asc(emailActionItems.dueAt))
    const thread = message.threadUuid
      ? await db.select().from(emailThreads).where(and(eq(emailThreads.id, message.threadUuid), eq(emailThreads.ownerUserId, actor.id))).limit(1)
      : []
    const company = message.companyId
      ? await db.select({ id: organizationMasterCompanies.id, legalName: organizationMasterCompanies.legalName, tradeName: organizationMasterCompanies.tradeName, companyCode: organizationMasterCompanies.companyCode })
          .from(organizationMasterCompanies).where(eq(organizationMasterCompanies.id, message.companyId)).limit(1)
      : []

    // Opening a message marks it read, matching normal mailbox behaviour. The
    // flag flip is conditional and only the request that actually flipped it
    // decrements the thread counter, so concurrent opens cannot double-count.
    if (!message.isRead) {
      const [marked] = await db.update(emailMessages).set({ isRead: true, updatedAt: new Date() })
        .where(and(eq(emailMessages.id, id), eq(emailMessages.ownerUserId, actor.id), eq(emailMessages.isRead, false)))
        .returning({ id: emailMessages.id })
      if (marked && message.threadUuid) {
        await db.update(emailThreads).set({ unreadCount: sql`greatest(0, ${emailThreads.unreadCount} - 1)` })
          .where(and(eq(emailThreads.id, message.threadUuid), eq(emailThreads.ownerUserId, actor.id)))
      }
    }

    return json({
      message: { ...message, isRead: true, companyName: company[0]?.legalName ?? null, company: company[0] ?? null },
      intelligence: intelligence ?? null,
      security: security ?? null,
      attachments: attachments.map((a) => ({ ...a, extractedText: a.extractedText ? `${a.extractedText.slice(0, 4000)}` : null })),
      actionItems: actions,
      thread: thread[0] ?? null,
      canManageSecurity: canManageSecurity(actor),
    })
  } catch (error) {
    return serverError('Unable to load the email.', error)
  }
}

/** PATCH /api/email-intelligence/messages/:id — folder, star, read, labels, legal hold. */
async function handlePATCH(request: Request, { params }: Params) {
  const context = await requireActor(request)
  if (!context.ok) return context.response
  const { actor } = context
  const { id } = await params

  try {
    await ensureEmailIntelligenceSchema()
    const message = await loadMessage(actor.id, id)
    if (!message) return notFound('Email not found.')
    if (!canRead(actor, message.category)) {
      return json({ error: `Your role (${actor.role}) does not have access to ${message.category} correspondence.` }, { status: 403 })
    }
    const body = await request.json().catch(() => null)
    if (!body) return badRequest('Provide a JSON body.')

    const patch: Record<string, unknown> = { updatedAt: new Date() }
    const before: Record<string, unknown> = {}
    const record = (key: string, value: unknown) => { before[key] = (message as unknown as Record<string, unknown>)[key]; patch[key] = value }

    if (typeof body.folder === 'string') {
      if (!FOLDERS.includes(body.folder as never)) return badRequest(`Unknown folder "${body.folder}".`)
      record('folder', body.folder)
    }
    if (typeof body.isRead === 'boolean') record('isRead', body.isRead)
    if (typeof body.isStarred === 'boolean') record('isStarred', body.isStarred)
    if (Array.isArray(body.labels)) record('labels', [...new Set(body.labels.map(String))].slice(0, 40))
    if (typeof body.category === 'string' && canManageSecurity(actor)) record('category', body.category)
    if (typeof body.department === 'string' && canManageSecurity(actor)) record('department', body.department)
    if (typeof body.priority === 'string' && ['P0', 'P1', 'P2', 'P3'].includes(body.priority)) record('priority', body.priority)
    if (typeof body.needsReview === 'boolean') record('needsReview', body.needsReview)
    // Legal hold is a privileged, audited action.
    if (typeof body.legalHold === 'boolean' && canManageSecurity(actor)) record('legalHold', body.legalHold)

    if (Object.keys(patch).length === 1) return badRequest('No supported fields to update.')

    await db.update(emailMessages).set(patch).where(and(eq(emailMessages.id, id), eq(emailMessages.ownerUserId, actor.id)))
    await writeAudit({
      ownerUserId: actor.id, actor, action: 'email_updated', entityType: 'message',
      entityId: id, messageId: id, accountId: message.accountId,
      summary: `Updated email "${message.subject}" (${Object.keys(patch).filter((k) => k !== 'updatedAt').join(', ')}).`,
      before, after: patch, request,
    })
    const [updated] = await db.select().from(emailMessages).where(eq(emailMessages.id, id)).limit(1)
    return json({ message: updated })
  } catch (error) {
    return serverError('Unable to update the email.', error)
  }
}

/**
 * DELETE /api/email-intelligence/messages/:id
 * Soft delete by default. A message under legal hold cannot be deleted at all.
 * Hard delete removes the knowledge chunks and audit-trails the action.
 */
async function handleDELETE(request: Request, { params }: Params) {
  const context = await requireActor(request)
  if (!context.ok) return context.response
  const { actor } = context
  const { id } = await params

  try {
    await ensureEmailIntelligenceSchema()
    const message = await loadMessage(actor.id, id)
    if (!message) return notFound('Email not found.')
    if (!canManageSecurity(actor)) {
      return json({ error: 'Only Super Admin, Admin or IT Administrator may delete emails.' }, { status: 403 })
    }
    if (message.legalHold) {
      return json({ error: 'This email is under legal hold and cannot be deleted. Release the hold first.' }, { status: 409 })
    }

    const url = new URL(request.url)
    const hard = url.searchParams.get('hard') === 'true'

    if (hard) {
      // One transaction so a mid-cascade failure cannot leave derived records
      // pointing at a message that no longer exists.
      await db.transaction(async (tx) => {
        await tx.delete(emailKnowledgeChunks).where(and(eq(emailKnowledgeChunks.ownerUserId, actor.id), eq(emailKnowledgeChunks.messageId, id)))
        await tx.delete(emailActionItems).where(and(eq(emailActionItems.messageId, id), eq(emailActionItems.ownerUserId, actor.id)))
        await tx.delete(emailSecurityAlerts).where(and(eq(emailSecurityAlerts.messageId, id), eq(emailSecurityAlerts.ownerUserId, actor.id)))
        await tx.delete(emailIntelligence).where(and(eq(emailIntelligence.messageId, id), eq(emailIntelligence.ownerUserId, actor.id)))
        await tx.delete(emailAttachments).where(and(eq(emailAttachments.messageId, id), eq(emailAttachments.ownerUserId, actor.id)))
        await tx.delete(emailMessages).where(and(eq(emailMessages.id, id), eq(emailMessages.ownerUserId, actor.id)))
      })
    } else {
      await db.update(emailMessages).set({ isDeleted: true, deletedAt: new Date(), updatedAt: new Date() })
        .where(and(eq(emailMessages.id, id), eq(emailMessages.ownerUserId, actor.id)))
    }

    await writeAudit({
      ownerUserId: actor.id, actor, action: hard ? 'email_deleted' : 'email_archived',
      entityType: 'message', entityId: id, messageId: id, accountId: message.accountId,
      summary: `${hard ? 'Permanently deleted' : 'Soft-deleted'} email "${message.subject}" from ${message.sender}.`,
      before: { subject: message.subject, sender: message.sender, folder: message.folder },
      request,
    })
    return json({ deleted: true, hard })
  } catch (error) {
    return serverError('Unable to delete the email.', error)
  }
}

/** POST /api/email-intelligence/messages/:id — reprocess through the pipeline. */
async function handlePOST(request: Request, { params }: Params) {
  const context = await requireActor(request)
  if (!context.ok) return context.response
  const { actor } = context
  const { id } = await params

  try {
    await ensureEmailIntelligenceSchema()
    const message = await loadMessage(actor.id, id)
    if (!message) return notFound('Email not found.')
    if (!canRead(actor, message.category)) {
      return json({ error: `Your role (${actor.role}) does not have access to ${message.category} correspondence.` }, { status: 403 })
    }
    if (!message.rawEml) {
      return badRequest('This message has no stored raw source, so it cannot be reprocessed. Re-import it instead.')
    }

    const budget = await checkRateLimit(actor.id, AI_RATE_RULES.reprocess)
    if (!budget.ok) return rateLimitResponse(budget, 'message reprocessing')

    const { ingestRawEml } = await import('@/lib/email-intelligence/pipeline')
    // Ingest the replacement first (dedupe bypassed because the original row
    // still exists); the old records are only removed once the pipeline has
    // successfully rebuilt everything, so a failure can never destroy the email.
    const outcome = await ingestRawEml({
      ownerUserId: actor.id, actorEmail: actor.email, accountId: message.accountId,
      raw: message.rawEml, source: message.source as 'sync' | 'import' | 'manual',
      folder: message.folder, skipDedupe: true,
    })
    await db.delete(emailIntelligence).where(and(eq(emailIntelligence.messageId, id), eq(emailIntelligence.ownerUserId, actor.id)))
    await db.delete(emailActionItems).where(and(eq(emailActionItems.messageId, id), eq(emailActionItems.ownerUserId, actor.id)))
    await db.delete(emailSecurityAlerts).where(and(eq(emailSecurityAlerts.messageId, id), eq(emailSecurityAlerts.ownerUserId, actor.id)))
    await removeEmailKnowledge(actor.id, id)
    await db.delete(emailMessages).where(and(eq(emailMessages.id, id), eq(emailMessages.ownerUserId, actor.id)))
    // The new row incremented the account counters; release the old row's share.
    await db.update(emailAccounts).set({
      totalMessages: sql`greatest(0, ${emailAccounts.totalMessages} - 1)`,
      unreadMessages: sql`greatest(0, ${emailAccounts.unreadMessages} - ${message.isRead ? 0 : 1})`,
    }).where(and(eq(emailAccounts.id, message.accountId), eq(emailAccounts.ownerUserId, actor.id)))
    await writeAudit({
      ownerUserId: actor.id, actor, action: 'email_reprocessed', entityType: 'message',
      entityId: outcome.messageId, messageId: outcome.messageId, accountId: message.accountId,
      summary: `Reprocessed "${message.subject}". New classification ${outcome.classification.category}/${outcome.classification.department}, AI ${outcome.aiApplied ? 'applied' : 'fallback'}.`,
      request,
    })
    return json({ outcome })
  } catch (error) {
    return serverError('Unable to reprocess the email.', error)
  }
}

// Each request runs in its own organisation context (see lib/db/tenant-context.ts).
export const GET = withTenant(handleGET)
export const PATCH = withTenant(handlePATCH)
export const DELETE = withTenant(handleDELETE)
export const POST = withTenant(handlePOST)
