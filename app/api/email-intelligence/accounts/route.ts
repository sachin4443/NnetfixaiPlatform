import { and, desc, eq, inArray } from 'drizzle-orm'
import { db } from '@/lib/db/index'
import { emailAccountCompanyMappings, emailAccounts, organizationMasterCompanies } from '@/lib/db/schema'
import {
  badRequest, canConfigure, forbidden, json, requireActor, serverError,
} from '@/lib/email-intelligence/api'
import { writeAudit } from '@/lib/email-intelligence/audit'
import { ensureEmailIntelligenceSchema } from '@/lib/email-intelligence/ddl'
import { ACCESS_POLICIES, EMAIL_PROVIDERS } from '@/lib/email-intelligence/constants'
import { storeCredential, vaultStatus } from '@/lib/email-intelligence/credentials'
import { oauthStatus } from '@/lib/email-intelligence/oauth'
import { PROVIDER_PRESETS } from '@/lib/email-intelligence/providers'
import { withTenant } from '@/lib/db/tenant-context'

export const dynamic = 'force-dynamic'

/** Columns safe to return. The credential pointer is deliberately excluded. */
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
  isDefault: emailAccounts.isDefault,
  lastTestedAt: emailAccounts.lastTestedAt,
  diagnostics: emailAccounts.diagnostics,
  createdAt: emailAccounts.createdAt,
  updatedAt: emailAccounts.updatedAt,
}

/** GET /api/email-intelligence/accounts — mailbox accounts for this workspace. */
async function handleGET() {
  const context = await requireActor()
  if (!context.ok) return context.response
  try {
    await ensureEmailIntelligenceSchema()
    const rows = await db.select(PUBLIC_COLUMNS).from(emailAccounts)
      .where(eq(emailAccounts.ownerUserId, context.actor.id))
      .orderBy(desc(emailAccounts.createdAt))

    // Explicit mailbox → company mappings, returned alongside the accounts so the
    // Mailboxes screen needs one request. Domain-based attribution still runs in
    // the pipeline; a mapping is the operator's override for a whole mailbox.
    const accountIds = rows.map((row) => row.id)
    const mappings = accountIds.length
      ? await db.select({
          id: emailAccountCompanyMappings.id,
          accountId: emailAccountCompanyMappings.accountId,
          companyId: emailAccountCompanyMappings.companyId,
          department: emailAccountCompanyMappings.department,
          accessPolicy: emailAccountCompanyMappings.accessPolicy,
          legalName: organizationMasterCompanies.legalName,
        }).from(emailAccountCompanyMappings)
          .innerJoin(organizationMasterCompanies, and(
            eq(organizationMasterCompanies.id, emailAccountCompanyMappings.companyId),
            eq(organizationMasterCompanies.ownerUserId, emailAccountCompanyMappings.ownerUserId),
          ))
          .where(and(
            eq(emailAccountCompanyMappings.ownerUserId, context.actor.id),
            inArray(emailAccountCompanyMappings.accountId, accountIds),
          ))
      : []

    return json({
      accounts: rows,
      mappings,
      canConfigure: canConfigure(context.actor),
      providers: EMAIL_PROVIDERS,
      presets: PROVIDER_PRESETS,
      oauth: oauthStatus(),
      vault: vaultStatus(),
    })
  } catch (error) {
    return serverError('Unable to load mailbox accounts.', error)
  }
}

/**
 * POST /api/email-intelligence/accounts — register a mailbox for live sync.
 *
 * The password is sealed in the encrypted vault and only its reference is
 * persisted, so the accounts table never holds a usable secret. When the vault
 * is unavailable the account is still created in `setup_required` state and the
 * response says so explicitly, rather than falling back to plaintext storage.
 */
async function handlePOST(request: Request) {
  const context = await requireActor(request)
  if (!context.ok) return context.response
  const { actor } = context
  if (!canConfigure(actor)) return forbidden('Only Super Admin, Admin, CEO or IT Administrator may connect a mailbox.')

  try {
    await ensureEmailIntelligenceSchema()
    const body = await request.json().catch(() => null)
    if (!body) return badRequest('Provide a JSON body.')

    const emailAddress = String(body.emailAddress ?? '').trim().toLowerCase()
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(emailAddress)) return badRequest('Provide a valid email address.')
    const provider = String(body.provider ?? 'IMAP')
    if (!EMAIL_PROVIDERS.includes(provider as never)) return badRequest(`Unsupported provider "${provider}".`)

    const [duplicate] = await db.select({ id: emailAccounts.id }).from(emailAccounts)
      .where(and(eq(emailAccounts.ownerUserId, actor.id), eq(emailAccounts.emailAddress, emailAddress))).limit(1)
    if (duplicate) return badRequest('That mailbox is already connected to this workspace.')

    const permissionMode = String(body.permissionMode ?? 'owner_only')
    if (!ACCESS_POLICIES.includes(permissionMode as never)) return badRequest(`Unknown permission mode "${permissionMode}".`)

    const imapHost = String(body.imapHost ?? '').trim()
    const username = String(body.username ?? emailAddress).trim().slice(0, 320)
    const password = typeof body.password === 'string' ? body.password : ''
    const wantsLiveSync = Boolean(imapHost && password)

    const [account] = await db.insert(emailAccounts).values({
      ownerUserId: actor.id,
      provider,
      emailAddress,
      displayName: String(body.displayName ?? emailAddress).slice(0, 160),
      permissionMode,
      authMode: wantsLiveSync ? 'imap_password' : 'none',
      connectionStatus: 'setup_required',
      syncStatus: 'not_connected',
      imapHost: imapHost || null,
      imapPort: Number(body.imapPort) || 993,
      imapSecure: body.imapSecure !== false,
      smtpHost: String(body.smtpHost ?? '').trim() || null,
      smtpPort: Number(body.smtpPort) || 587,
      smtpSecure: body.smtpSecure === true,
      username: username || null,
      isActive: body.isActive !== false,
      syncFrequencyMinutes: Math.min(Math.max(Number(body.syncFrequencyMinutes) || 15, 5), 1440),
      syncFolders: Array.isArray(body.syncFolders) && body.syncFolders.length
        ? body.syncFolders.map(String).slice(0, 20)
        : ['INBOX'],
    }).returning({ id: emailAccounts.id, emailAddress: emailAccounts.emailAddress })

    if (!account) return serverError('Unable to create the mailbox account.', new Error('Insert returned no row.'))

    let credentialRef: string | null = null
    let vaultWarning: string | null = null
    if (wantsLiveSync) {
      credentialRef = await storeCredential(actor.id, account.id, { username, password })
      if (!credentialRef) {
        vaultWarning = vaultStatus() === 'missing_encryption_secret'
          ? 'BETTER_AUTH_SECRET is not set, so the app password could not be sealed. The mailbox was saved without live sync; set the secret and re-save the password.'
          : 'Blob storage is not available, so the app password could not be sealed. The mailbox was saved without live sync; the .eml/.mbox import path still works.'
      }
    }

    await db.update(emailAccounts).set({
      credentialRef,
      authMode: credentialRef ? 'imap_password' : 'none',
      connectionStatus: credentialRef ? 'connected' : 'setup_required',
      updatedAt: new Date(),
    }).where(and(eq(emailAccounts.id, account.id), eq(emailAccounts.ownerUserId, actor.id)))

    await writeAudit({
      ownerUserId: actor.id, actor, action: 'account_connected', entityType: 'account',
      entityId: account.id, accountId: account.id,
      // The password is never written to the audit trail.
      summary: `Connected mailbox ${emailAddress} (${provider})${credentialRef ? ' with sealed IMAP credentials' : ' without live sync credentials'}.`,
      after: { provider, emailAddress, imapHost: imapHost || null, username, credentialSealed: Boolean(credentialRef) },
      request,
    })

    const [created] = await db.select(PUBLIC_COLUMNS).from(emailAccounts)
      .where(and(eq(emailAccounts.id, account.id), eq(emailAccounts.ownerUserId, actor.id))).limit(1)
    return json({ account: created, vaultWarning }, { status: 201 })
  } catch (error) {
    return serverError('Unable to connect the mailbox.', error)
  }
}

// Each request runs in its own organisation context (see lib/db/tenant-context.ts).
export const GET = withTenant(handleGET)
export const POST = withTenant(handlePOST)
