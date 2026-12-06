import { and, desc, eq, inArray, sql } from 'drizzle-orm'
import { db } from '@/lib/db/index'
import { emailAccounts, emailAttachments, emailKnowledgeChunks, emailMessages, emailSecurityAlerts } from '@/lib/db/schema'
import {
  badRequest, canConfigure, forbidden, json, requireActor, serverError,
} from '@/lib/email-intelligence/api'
import { writeAudit } from '@/lib/email-intelligence/audit'
import { ensureEmailIntelligenceSchema } from '@/lib/email-intelligence/ddl'
import { deleteCredential, storeCredential, vaultStatus } from '@/lib/email-intelligence/credentials'
import { ACCESS_POLICIES, CONNECTION_STATUSES, EMAIL_PROVIDERS, SYNC_STATUSES } from '@/lib/email-intelligence/constants'
import { withTenant } from '@/lib/db/tenant-context'

export const dynamic = 'force-dynamic'

type Params = { params: Promise<{ id: string }> }

/** Columns safe to return. `credentialRef` and any secret are excluded. */
const PUBLIC_COLUMNS = {
  id: emailAccounts.id,
  provider: emailAccounts.provider,
  emailAddress: emailAccounts.emailAddress,
  displayName: emailAccounts.displayName,
  permissionMode: emailAccounts.permissionMode,
  authMode: emailAccounts.authMode,
  connectionStatus: emailAccounts.connectionStatus,
  syncStatus: emailAccounts.syncStatus,
  lastSyncedAt: emailAccounts.lastSyncedAt,
  imapHost: emailAccounts.imapHost,
  imapPort: emailAccounts.imapPort,
  imapSecure: emailAccounts.imapSecure,
  smtpHost: emailAccounts.smtpHost,
  smtpPort: emailAccounts.smtpPort,
  smtpSecure: emailAccounts.smtpSecure,
  username: emailAccounts.username,
  isActive: emailAccounts.isActive,
  syncFrequencyMinutes: emailAccounts.syncFrequencyMinutes,
  syncFolders: emailAccounts.syncFolders,
  totalMessages: emailAccounts.totalMessages,
  unreadMessages: emailAccounts.unreadMessages,
  aiProcessed: emailAccounts.aiProcessed,
  pendingProcessing: emailAccounts.pendingProcessing,
  securityAlerts: emailAccounts.securityAlerts,
  syncError: emailAccounts.syncError,
  lastErrorAt: emailAccounts.lastErrorAt,
  disconnectedAt: emailAccounts.disconnectedAt,
  createdAt: emailAccounts.createdAt,
  updatedAt: emailAccounts.updatedAt,
}

/** GET /api/email-intelligence/accounts/:id — account detail plus per-account stats. */
async function handleGET(_request: Request, { params }: Params) {
  const context = await requireActor(_request)
  if (!context.ok) return context.response
  const { actor } = context
  const { id } = await params

  try {
    await ensureEmailIntelligenceSchema()
    const [account] = await db.select(PUBLIC_COLUMNS).from(emailAccounts)
      .where(and(eq(emailAccounts.id, id), eq(emailAccounts.ownerUserId, actor.id))).limit(1)
    if (!account) return json({ error: 'Mailbox account not found.' }, { status: 404 })

    const scope = actor.allowedCategories === '*'
      ? []
      : [sql`${emailMessages.category} = ANY(${actor.allowedCategories.length ? actor.allowedCategories : ['Unclassified']})`]

    const baseWhere = and(
      eq(emailMessages.ownerUserId, actor.id),
      eq(emailMessages.accountId, id),
      eq(emailMessages.isDeleted, false),
      ...scope,
    )

    const [stats] = await db.select({
      messages: sql<number>`count(*)::int`,
      unread: sql<number>`count(*) filter (where is_read = false)::int`,
      quarantined: sql<number>`count(*) filter (where folder = 'quarantine')::int`,
      risky: sql<number>`count(*) filter (where security_risk_score >= 25)::int`,
      aiCompleted: sql<number>`count(*) filter (where ai_status = 'completed')::int`,
      aiPending: sql<number>`count(*) filter (where ai_status in ('pending','processing'))::int`,
      onLegalHold: sql<number>`count(*) filter (where legal_hold)::int`,
      oldest: sql<string | null>`min(received_at)::text`,
      newest: sql<string | null>`max(received_at)::text`,
    }).from(emailMessages).where(baseWhere)

    const byFolder = await db.select({
      folder: emailMessages.folder, count: sql<number>`count(*)::int`,
    }).from(emailMessages).where(baseWhere)
      .groupBy(emailMessages.folder).orderBy(desc(sql`count(*)`))

    const byCategory = await db.select({
      category: emailMessages.category, count: sql<number>`count(*)::int`,
    }).from(emailMessages).where(baseWhere)
      .groupBy(emailMessages.category).orderBy(desc(sql`count(*)`)).limit(30)

    const [attachmentStats] = await db.select({
      total: sql<number>`count(*)::int`,
      bytes: sql<number>`coalesce(sum(size_bytes), 0)::bigint`,
      risky: sql<number>`count(*) filter (where risk_level in ('high','critical'))::int`,
      indexed: sql<number>`count(*) filter (where indexed)::int`,
    }).from(emailAttachments).where(and(eq(emailAttachments.ownerUserId, actor.id), eq(emailAttachments.accountId, id)))

    const [alertStats] = await db.select({
      total: sql<number>`count(*)::int`,
      open: sql<number>`count(*) filter (where status = 'open')::int`,
      critical: sql<number>`count(*) filter (where severity = 'critical')::int`,
    }).from(emailSecurityAlerts).where(and(eq(emailSecurityAlerts.ownerUserId, actor.id), eq(emailSecurityAlerts.accountId, id)))

    const [credentialRow] = await db.select({ credentialRef: emailAccounts.credentialRef }).from(emailAccounts)
      .where(and(eq(emailAccounts.id, id), eq(emailAccounts.ownerUserId, actor.id))).limit(1)

    return json({
      account,
      stats: stats ?? {},
      byFolder,
      byCategory,
      attachments: attachmentStats ?? {},
      alerts: alertStats ?? {},
      canConfigure: canConfigure(actor),
      // Only the presence of a sealed credential is reported, never its value.
      credentialSealed: Boolean(credentialRow?.credentialRef),
      vault: vaultStatus(),
      providers: EMAIL_PROVIDERS,
    })
  } catch (error) {
    return serverError('Unable to load the mailbox account.', error)
  }
}

/**
 * PATCH /api/email-intelligence/accounts/:id
 * Updates connection settings. Supplying `password` re-seals the credential in
 * the vault; the value is never persisted to the database or the audit trail.
 */
async function handlePATCH(request: Request, { params }: Params) {
  const context = await requireActor(request)
  if (!context.ok) return context.response
  const { actor } = context
  if (!canConfigure(actor)) return forbidden('Only Super Admin, Admin, CEO or IT Administrator may change a mailbox connection.')
  const { id } = await params

  try {
    await ensureEmailIntelligenceSchema()
    const [existing] = await db.select().from(emailAccounts)
      .where(and(eq(emailAccounts.id, id), eq(emailAccounts.ownerUserId, actor.id))).limit(1)
    if (!existing) return json({ error: 'Mailbox account not found.' }, { status: 404 })

    const body = await request.json().catch(() => null)
    if (!body) return badRequest('Provide a JSON body.')

    const patch: Record<string, unknown> = { updatedAt: new Date() }
    const before: Record<string, unknown> = {}
    const changed: string[] = []
    const track = (key: keyof typeof existing, value: unknown) => {
      before[key] = existing[key]
      patch[key] = value
      changed.push(String(key))
    }

    if (body.provider !== undefined) {
      const value = String(body.provider)
      if (!EMAIL_PROVIDERS.includes(value as never)) return badRequest(`Unsupported provider "${value}".`)
      track('provider', value)
    }
    if (typeof body.emailAddress === 'string') {
      const value = body.emailAddress.trim().toLowerCase()
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(value)) return badRequest('Provide a valid email address.')
      track('emailAddress', value)
    }
    if (typeof body.displayName === 'string') track('displayName', body.displayName.slice(0, 160))
    if (typeof body.imapHost === 'string') track('imapHost', body.imapHost.trim() || null)
    if (body.imapPort !== undefined) track('imapPort', Math.min(Math.max(Number(body.imapPort) || 993, 1), 65535))
    if (typeof body.imapSecure === 'boolean') track('imapSecure', body.imapSecure)
    if (typeof body.smtpHost === 'string') track('smtpHost', body.smtpHost.trim() || null)
    if (body.smtpPort !== undefined) track('smtpPort', Math.min(Math.max(Number(body.smtpPort) || 587, 1), 65535))
    if (typeof body.smtpSecure === 'boolean') track('smtpSecure', body.smtpSecure)
    if (typeof body.username === 'string') track('username', body.username.trim().slice(0, 320) || null)
    if (typeof body.isActive === 'boolean') track('isActive', body.isActive)
    if (body.syncFrequencyMinutes !== undefined) {
      track('syncFrequencyMinutes', Math.min(Math.max(Number(body.syncFrequencyMinutes) || 15, 5), 1440))
    }
    if (Array.isArray(body.syncFolders)) track('syncFolders', body.syncFolders.map(String).slice(0, 20))
    if (typeof body.permissionMode === 'string') {
      if (!ACCESS_POLICIES.includes(body.permissionMode as never)) return badRequest(`Unknown permission mode "${body.permissionMode}".`)
      track('permissionMode', body.permissionMode)
    }
    if (typeof body.connectionStatus === 'string') {
      if (!CONNECTION_STATUSES.includes(body.connectionStatus as never)) return badRequest(`Unknown connection status "${body.connectionStatus}".`)
      track('connectionStatus', body.connectionStatus)
    }
    if (typeof body.syncStatus === 'string') {
      if (!SYNC_STATUSES.includes(body.syncStatus as never)) return badRequest(`Unknown sync status "${body.syncStatus}".`)
      track('syncStatus', body.syncStatus)
    }

    // Re-seal the credential only when a new password is actually supplied.
    let credentialRotated = false
    let vaultWarning: string | null = null
    if (typeof body.password === 'string' && body.password) {
      const username = typeof body.username === 'string' && body.username.trim()
        ? body.username.trim()
        : (existing.username ?? existing.emailAddress)
      const ref = await storeCredential(actor.id, id, { username, password: body.password })
      if (ref) {
        if (existing.credentialRef && existing.credentialRef !== ref) await deleteCredential(existing.credentialRef)
        patch.credentialRef = ref
        patch.authMode = 'imap_password'
        patch.connectionStatus = 'connected'
        patch.syncError = null
        credentialRotated = true
        changed.push('credentialRef')
      } else {
        vaultWarning = vaultStatus() === 'missing_encryption_secret'
          ? 'BETTER_AUTH_SECRET is not set, so the new app password could not be sealed and was discarded.'
          : 'Blob storage is unavailable, so the new app password could not be sealed and was discarded.'
      }
    }

    if (changed.length === 0) return badRequest('No supported fields to update.')

    await db.update(emailAccounts).set(patch)
      .where(and(eq(emailAccounts.id, id), eq(emailAccounts.ownerUserId, actor.id)))

    await writeAudit({
      ownerUserId: actor.id, actor, action: 'account_updated', entityType: 'account',
      entityId: id, accountId: id,
      summary: `Updated mailbox ${existing.emailAddress}: ${changed.join(', ')}${credentialRotated ? ' (credential re-sealed)' : ''}.`,
      before, after: Object.fromEntries(changed.map((key) => [key, patch[key]])), request,
    })

    const [updated] = await db.select(PUBLIC_COLUMNS).from(emailAccounts)
      .where(and(eq(emailAccounts.id, id), eq(emailAccounts.ownerUserId, actor.id))).limit(1)
    return json({ account: updated, credentialRotated, vaultWarning })
  } catch (error) {
    return serverError('Unable to update the mailbox account.', error)
  }
}

/**
 * DELETE /api/email-intelligence/accounts/:id
 * Disconnects a mailbox and destroys its sealed credential. `purge=true` also
 * removes ingested mail, derived intelligence and knowledge chunks; without it
 * history survives so a re-connection does not lose the archive.
 */
async function handleDELETE(request: Request, { params }: Params) {
  const context = await requireActor(request)
  if (!context.ok) return context.response
  const { actor } = context
  if (!canConfigure(actor)) return forbidden('Only Super Admin, Admin, CEO or IT Administrator may disconnect a mailbox.')
  const { id } = await params

  try {
    await ensureEmailIntelligenceSchema()
    const [existing] = await db.select({
      id: emailAccounts.id, emailAddress: emailAccounts.emailAddress, credentialRef: emailAccounts.credentialRef,
    }).from(emailAccounts)
      .where(and(eq(emailAccounts.id, id), eq(emailAccounts.ownerUserId, actor.id))).limit(1)
    if (!existing) return json({ error: 'Mailbox account not found.' }, { status: 404 })

    const url = new URL(request.url)
    const purge = url.searchParams.get('purge') === 'true'
    let purgedMessages = 0

    if (purge) {
      const [held] = await db.select({ count: sql<number>`count(*)::int` }).from(emailMessages)
        .where(and(eq(emailMessages.accountId, id), eq(emailMessages.ownerUserId, actor.id), eq(emailMessages.legalHold, true)))
      if ((held?.count ?? 0) > 0) {
        return json({ error: `${held!.count} message(s) in this mailbox are under legal hold and cannot be purged. Release the hold first.` }, { status: 409 })
      }
      // Batched, resumable purge: each pass clears knowledge chunks and messages
      // until none remain, so mailboxes larger than one batch are fully purged
      // and an interrupted run can simply be retried.
      for (;;) {
        const batch = await db.select({ id: emailMessages.id }).from(emailMessages)
          .where(and(eq(emailMessages.accountId, id), eq(emailMessages.ownerUserId, actor.id))).limit(2000)
        if (!batch.length) break
        const ids = batch.map((row) => row.id)
        await db.delete(emailKnowledgeChunks).where(and(eq(emailKnowledgeChunks.ownerUserId, actor.id), inArray(emailKnowledgeChunks.messageId, ids)))
        await db.delete(emailMessages).where(and(eq(emailMessages.ownerUserId, actor.id), inArray(emailMessages.id, ids)))
        purgedMessages += ids.length
      }
      // Children cascade from email_messages, but attachments and alerts can
      // reference the account directly, so they are cleared explicitly.
      await db.delete(emailAttachments).where(and(eq(emailAttachments.accountId, id), eq(emailAttachments.ownerUserId, actor.id)))
      await db.delete(emailSecurityAlerts).where(and(eq(emailSecurityAlerts.accountId, id), eq(emailSecurityAlerts.ownerUserId, actor.id)))
    }

    await deleteCredential(existing.credentialRef)
    await db.delete(emailAccounts).where(and(eq(emailAccounts.id, id), eq(emailAccounts.ownerUserId, actor.id)))

    await writeAudit({
      ownerUserId: actor.id, actor, action: 'account_disconnected', entityType: 'account',
      entityId: id, accountId: id,
      summary: `Disconnected mailbox ${existing.emailAddress}${purge ? ` and purged ${purgedMessages} message(s)` : '; ingested mail retained'}. Sealed credential destroyed.`,
      before: { emailAddress: existing.emailAddress, purge, purgedMessages }, request,
    })
    return json({ deleted: true, purge, purgedMessages, credentialDestroyed: Boolean(existing.credentialRef) })
  } catch (error) {
    return serverError('Unable to disconnect the mailbox.', error)
  }
}

// Each request runs in its own organisation context (see lib/db/tenant-context.ts).
export const GET = withTenant(handleGET)
export const PATCH = withTenant(handlePATCH)
export const DELETE = withTenant(handleDELETE)
