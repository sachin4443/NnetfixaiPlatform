import { and, eq, sql } from 'drizzle-orm'
import { db } from '@/lib/db/index'
import { emailAccounts } from '@/lib/db/schema'
import { badRequest, json, requireActor, serverError } from '@/lib/email-intelligence/api'
import { writeAudit } from '@/lib/email-intelligence/audit'
import { ensureEmailIntelligenceSchema } from '@/lib/email-intelligence/ddl'
import { parseEml, parseMbox, splitMbox } from '@/lib/email-intelligence/parse-eml'
import { ingestEmail } from '@/lib/email-intelligence/pipeline'
import { internalDomainsOf, loadCompanyMaster } from '@/lib/email-intelligence/company-match'
import { loadEnabledRules, loadSenderLists, seedDefaultRules } from '@/lib/email-intelligence/rules-engine'
import { getSettings } from '@/lib/email-intelligence/audit'
import { AI_RATE_RULES, checkRateLimit, rateLimitResponse } from '@/lib/email-intelligence/rate-limit'
import { withTenant } from '@/lib/db/tenant-context'

export const dynamic = 'force-dynamic'
export const maxDuration = 300

const MAX_UPLOAD_BYTES = 60 * 1024 * 1024
const MAX_MESSAGES_PER_REQUEST = 250

/**
 * POST /api/email-intelligence/import
 * Accepts .eml files, .mbox archives or raw RFC 5322 text and runs every message
 * through the full intelligence pipeline. Duplicates are detected by provider
 * Message-ID and by content fingerprint, so re-uploading the same archive is safe.
 */
async function handlePOST(request: Request) {
  const context = await requireActor(request)
  if (!context.ok) return context.response
  const { actor } = context

  try {
    await ensureEmailIntelligenceSchema()
    const budget = await checkRateLimit(actor.id, AI_RATE_RULES.import)
    if (!budget.ok) return rateLimitResponse(budget, 'bulk imports')
    const contentType = request.headers.get('content-type') ?? ''
    let rawMessages: string[] = []
    let declaredAccountId: string | null = null
    let sourceLabel = 'import'

    if (contentType.includes('multipart/form-data')) {
      const form = await request.formData()
      declaredAccountId = typeof form.get('accountId') === 'string' ? (form.get('accountId') as string) : null
      const files = form.getAll('files').filter((entry): entry is File => entry instanceof File)
      const rawField = form.get('raw')
      if (typeof rawField === 'string' && rawField.trim()) rawMessages.push(rawField)

      let totalBytes = typeof rawField === 'string' ? rawField.length : 0
      if (totalBytes > MAX_UPLOAD_BYTES) return badRequest(`Upload exceeds the ${MAX_UPLOAD_BYTES / 1024 / 1024} MB limit.`)
      for (const file of files) {
        totalBytes += file.size
        if (totalBytes > MAX_UPLOAD_BYTES) return badRequest(`Upload exceeds the ${MAX_UPLOAD_BYTES / 1024 / 1024} MB limit.`)
        const text = await file.text()
        const name = file.name.toLowerCase()
        if (name.endsWith('.mbox') || name.endsWith('.mbox.txt') || splitMbox(text).length > 1) {
          rawMessages.push(...parseMboxMessages(text))
        } else {
          rawMessages.push(text)
        }
      }
    } else {
      // Fail-closed size gate: the JSON path buffers the whole body, so a
      // missing Content-Length must not bypass the upload ceiling.
      const declaredLength = Number(request.headers.get('content-length'))
      if (!Number.isFinite(declaredLength) || declaredLength <= 0 || declaredLength > MAX_UPLOAD_BYTES) {
        return badRequest(`Upload exceeds the ${MAX_UPLOAD_BYTES / 1024 / 1024} MB limit.`)
      }
      const body = await request.json().catch(() => null)
      if (!body) return badRequest('Provide a multipart form upload or a JSON body with "raw" or "messages".')
      declaredAccountId = typeof body.accountId === 'string' ? body.accountId : null
      sourceLabel = body.source === 'manual' ? 'manual' : 'import'
      let jsonBytes = 0
      if (typeof body.raw === 'string' && body.raw.trim()) {
        jsonBytes += body.raw.length
        const looksLikeMbox = /^From\s+\S/m.test(body.raw)
        rawMessages.push(...(looksLikeMbox ? parseMboxMessages(body.raw) : [body.raw]))
      }
      if (Array.isArray(body.messages)) {
        for (const entry of body.messages) {
          if (typeof entry === 'string' && entry.trim()) {
            jsonBytes += entry.length
            rawMessages.push(entry)
          }
        }
      }
      if (jsonBytes > MAX_UPLOAD_BYTES) return badRequest(`Upload exceeds the ${MAX_UPLOAD_BYTES / 1024 / 1024} MB limit.`)
    }

    rawMessages = rawMessages.map((m) => m.trim()).filter(Boolean)
    if (!rawMessages.length) return badRequest('No email content was supplied. Upload .eml or .mbox files, or send raw RFC 5322 text.')
    const truncated = rawMessages.length > MAX_MESSAGES_PER_REQUEST
    if (truncated) rawMessages = rawMessages.slice(0, MAX_MESSAGES_PER_REQUEST)

    // Resolve or create the destination mailbox account.
    let accountId = declaredAccountId
    if (accountId) {
      const [account] = await db.select({ id: emailAccounts.id }).from(emailAccounts)
        .where(and(eq(emailAccounts.id, accountId), eq(emailAccounts.ownerUserId, actor.id))).limit(1)
      if (!account) return badRequest('That mailbox account does not belong to this workspace.')
    } else {
      const firstParsed = parseEml(rawMessages[0]!)
      const address = firstParsed.to[0]?.address ?? firstParsed.from.address ?? `imported@${actor.id.slice(0, 8)}.local`
      const [existing] = await db.select({ id: emailAccounts.id }).from(emailAccounts)
        .where(and(eq(emailAccounts.ownerUserId, actor.id), eq(emailAccounts.emailAddress, address))).limit(1)
      if (existing) accountId = existing.id
      else {
        // An import-only mailbox has no live credentials, so it is recorded as
        // connected for reading but explicitly not syncable.
        const [created] = await db.insert(emailAccounts).values({
          ownerUserId: actor.id, provider: 'IMAP', emailAddress: address,
          displayName: `Imported mailbox (${address})`,
          authMode: 'none', connectionStatus: 'connected', syncStatus: 'not_connected',
          isActive: true,
        }).returning({ id: emailAccounts.id })
        accountId = created!.id
      }
    }

    // Load shared context once for the whole batch.
    const settings = await getSettings(actor.id)
    const companies = await loadCompanyMaster(actor.id)
    const internalDomains = internalDomainsOf(companies)
    const senderLists = await loadSenderLists(actor.id)
    await seedDefaultRules(actor.id, actor.email)
    const rules = await loadEnabledRules(actor.id)

    const results: { index: number; subject: string; sender: string; status: string; messageId?: string; category?: string; priority?: string; security?: string; company?: string | null; error?: string }[] = []
    let inserted = 0
    let duplicates = 0
    let failed = 0
    let ragIndexed = 0
    let notifications = 0
    let actionItems = 0

    for (let index = 0; index < rawMessages.length; index++) {
      const raw = rawMessages[index]!
      try {
        const email = parseEml(raw)
        const outcome = await ingestEmail({
          ownerUserId: actor.id, actorEmail: actor.email, accountId: accountId!,
          email, source: sourceLabel as 'import' | 'manual',
          companies, internalDomains,
          blockedSenders: senderLists.blocked, allowedSenders: senderLists.allowed,
          rules, settings,
          // Attachments are stored for imports so the attachment pipeline can
          // later OCR and extract them; they are never executed.
          storeAttachments: true,
        })
        if (outcome.duplicate) duplicates++
        else inserted++
        if (outcome.ragIndexed) ragIndexed++
        notifications += outcome.notificationsCreated
        actionItems += outcome.actionItemsCreated
        results.push({
          index, subject: email.subject, sender: email.from.address,
          status: outcome.duplicate ? 'duplicate' : 'imported',
          messageId: outcome.messageId,
          category: outcome.classification.category,
          priority: outcome.classification.priority,
          security: outcome.security.classification,
          company: outcome.companyMatch?.legalName ?? null,
        })
      } catch (error) {
        failed++
        results.push({
          index, subject: '(unparsed)', sender: '', status: 'failed',
          error: error instanceof Error ? error.message : 'Unknown parse or ingestion error.',
        })
      }
    }

    const importedAt = new Date()
    await db.update(emailAccounts).set({
      totalMessages: sql`${emailAccounts.totalMessages} + ${inserted}`,
      lastSyncedAt: importedAt,
      syncStatus: failed === 0 ? 'idle' : 'failed',
      syncError: failed ? `${failed} message(s) failed to import.` : null,
      lastErrorAt: failed ? importedAt : null,
      connectionStatus: 'connected',
      updatedAt: importedAt,
    }).where(and(eq(emailAccounts.id, accountId!), eq(emailAccounts.ownerUserId, actor.id)))

    await writeAudit({
      ownerUserId: actor.id, actor, action: 'email_imported', entityType: 'account',
      entityId: accountId, accountId,
      summary: `Imported ${rawMessages.length} message(s): ${inserted} new, ${duplicates} duplicate, ${failed} failed. RAG indexed ${ragIndexed}, ${actionItems} action item(s), ${notifications} notification(s).`,
      after: { inserted, duplicates, failed, ragIndexed, actionItems, notifications }, request,
    })

    return json({
      accountId,
      received: rawMessages.length,
      inserted,
      duplicates,
      failed,
      ragIndexed,
      actionItemsCreated: actionItems,
      notificationsCreated: notifications,
      truncated,
      results: results.slice(0, 100),
    })
  } catch (error) {
    return serverError('Unable to import the emails.', error)
  }
}

function parseMboxMessages(text: string): string[] {
  return splitMbox(text)
}

// Each request runs in its own organisation context (see lib/db/tenant-context.ts).
export const POST = withTenant(handlePOST)
