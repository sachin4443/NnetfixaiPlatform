import { cookies } from 'next/headers'
import { NextResponse } from 'next/server'
import { and, eq } from 'drizzle-orm'
import { db } from '@/lib/db/index'
import { emailAccounts } from '@/lib/db/schema'
import { requireActor } from '@/lib/email-intelligence/api'
import { writeAudit } from '@/lib/email-intelligence/audit'
import { readCredential, storeCredential } from '@/lib/email-intelligence/credentials'
import { ensureEmailIntelligenceSchema } from '@/lib/email-intelligence/ddl'
import { forgetCachedToken } from '@/lib/email-intelligence/mail-auth'
import { authModeFor, exchangeCode } from '@/lib/email-intelligence/oauth'
import { OAUTH_STATE_COOKIE, verifyOAuthState } from '@/lib/email-intelligence/oauth-state'
import { presetFor } from '@/lib/email-intelligence/providers'
import { withTenant } from '@/lib/db/tenant-context'

export const dynamic = 'force-dynamic'

function finish(request: Request, result: { ok: boolean; message: string }) {
  const target = new URL('/', request.url)
  target.searchParams.set('view', 'Mailboxes')
  target.searchParams.set('mailOAuth', result.ok ? 'success' : 'error')
  target.searchParams.set('mailOAuthMessage', result.message.slice(0, 300))
  const response = NextResponse.redirect(target)
  response.cookies.set(OAUTH_STATE_COOKIE, '', { path: '/api/email-intelligence/oauth', maxAge: 0, secure: true, sameSite: 'none', httpOnly: true })
  return response
}

/**
 * GET /api/email-intelligence/oauth/callback
 * Verifies state + PKCE, exchanges the code, seals the refresh token in the
 * credential vault, and creates or re-authenticates the mailbox account.
 */
async function handleGET(request: Request) {
  const url = new URL(request.url)
  const providerError = url.searchParams.get('error_description') ?? url.searchParams.get('error')
  if (providerError) return finish(request, { ok: false, message: `The provider declined the sign-in: ${providerError}` })

  const context = await requireActor(request)
  if (!context.ok) return finish(request, { ok: false, message: 'Your session expired. Sign in to NETFIX and try again.' })
  const { actor } = context

  const jar = await cookies()
  const payload = verifyOAuthState(jar.get(OAUTH_STATE_COOKIE)?.value, url.searchParams.get('state'))
  if (!payload || payload.ownerUserId !== actor.id) {
    return finish(request, { ok: false, message: 'The sign-in request could not be verified or has expired. Start the connection again.' })
  }
  const code = url.searchParams.get('code')
  if (!code) return finish(request, { ok: false, message: 'The provider did not return an authorization code.' })

  try {
    await ensureEmailIntelligenceSchema()
    const tokens = await exchangeCode({ provider: payload.provider, code, codeVerifier: payload.verifier, redirectUri: payload.redirectUri })
    if (!tokens.email) return finish(request, { ok: false, message: 'The provider did not share the mailbox address. Grant the email permission and try again.' })

    const preset = presetFor(payload.presetId) ?? presetFor(payload.provider === 'google' ? 'gmail' : 'outlook')
    const authMode = authModeFor(payload.provider)

    let account: { id: string; emailAddress: string; credentialRef: string | null } | undefined
    if (payload.accountId) {
      ;[account] = await db.select({ id: emailAccounts.id, emailAddress: emailAccounts.emailAddress, credentialRef: emailAccounts.credentialRef })
        .from(emailAccounts).where(and(eq(emailAccounts.id, payload.accountId), eq(emailAccounts.ownerUserId, actor.id))).limit(1)
      if (!account) return finish(request, { ok: false, message: 'The mailbox being reconnected no longer exists.' })
      if (account.emailAddress !== tokens.email) {
        return finish(request, { ok: false, message: `You signed in as ${tokens.email}, but this mailbox is ${account.emailAddress}. Sign in with the matching account.` })
      }
    } else {
      ;[account] = await db.select({ id: emailAccounts.id, emailAddress: emailAccounts.emailAddress, credentialRef: emailAccounts.credentialRef })
        .from(emailAccounts).where(and(eq(emailAccounts.ownerUserId, actor.id), eq(emailAccounts.emailAddress, tokens.email))).limit(1)
    }

    const isNew = !account
    if (!account) {
      const [existingDefault] = await db.select({ id: emailAccounts.id }).from(emailAccounts)
        .where(and(eq(emailAccounts.ownerUserId, actor.id), eq(emailAccounts.isDefault, true))).limit(1)
      ;[account] = await db.insert(emailAccounts).values({
        ownerUserId: actor.id,
        provider: preset?.provider ?? (payload.provider === 'google' ? 'Gmail' : 'Outlook / Microsoft 365'),
        emailAddress: tokens.email,
        displayName: tokens.email,
        permissionMode: payload.permissionMode,
        authMode,
        connectionStatus: 'setup_required',
        syncStatus: 'not_connected',
        imapHost: preset?.imap?.host ?? null,
        imapPort: preset?.imap?.port ?? 993,
        imapSecure: preset?.imap?.secure ?? true,
        smtpHost: preset?.smtp?.host ?? null,
        smtpPort: preset?.smtp?.port ?? 587,
        smtpSecure: preset?.smtp?.secure ?? false,
        username: tokens.email,
        isDefault: !existingDefault,
        syncFolders: ['INBOX'],
      }).returning({ id: emailAccounts.id, emailAddress: emailAccounts.emailAddress, credentialRef: emailAccounts.credentialRef })
    }
    if (!account) return finish(request, { ok: false, message: 'Unable to save the mailbox account.' })

    // Google only returns a refresh token on first consent unless prompt=consent;
    // keep the previous one if the provider omits it on a re-grant.
    const previous = account.credentialRef ? await readCredential(account.credentialRef) : null
    const refreshToken = tokens.refreshToken ?? previous?.refreshToken
    if (!refreshToken) return finish(request, { ok: false, message: 'The provider did not issue a refresh token. Remove the app from your account permissions and connect again.' })

    const credentialRef = await storeCredential(actor.id, account.id, { username: tokens.email, password: '', refreshToken })
    if (!credentialRef) return finish(request, { ok: false, message: 'The credential vault is unavailable (Blob storage or BETTER_AUTH_SECRET missing).' })
    forgetCachedToken(credentialRef)

    await db.update(emailAccounts).set({
      credentialRef,
      authMode,
      username: tokens.email,
      connectionStatus: 'connected',
      syncStatus: 'idle',
      syncError: null,
      lastErrorAt: null,
      disconnectedAt: null,
      isActive: true,
      updatedAt: new Date(),
    }).where(and(eq(emailAccounts.id, account.id), eq(emailAccounts.ownerUserId, actor.id)))

    await writeAudit({
      ownerUserId: actor.id,
      actor: { id: actor.id, email: actor.email },
      action: isNew ? 'account_connected' : 'account_reauthenticated',
      entityType: 'account',
      entityId: account.id,
      accountId: account.id,
      summary: `${isNew ? 'Connected' : 'Re-authenticated'} ${tokens.email} via ${payload.provider === 'google' ? 'Google' : 'Microsoft'} OAuth.`,
      after: { authMode, provider: payload.provider },
      request,
    })

    return finish(request, { ok: true, message: `${tokens.email} is connected. Run diagnostics to verify IMAP and SMTP.` })
  } catch (error) {
    console.error('[v0] Mail OAuth callback failed:', error instanceof Error ? error.message : error)
    return finish(request, { ok: false, message: error instanceof Error ? error.message : 'The sign-in could not be completed.' })
  }
}

// Each request runs in its own organisation context (see lib/db/tenant-context.ts).
export const GET = withTenant(handleGET)
