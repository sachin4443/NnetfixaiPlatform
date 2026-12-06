import { randomBytes } from 'node:crypto'
import { NextResponse } from 'next/server'
import { and, eq } from 'drizzle-orm'
import { db } from '@/lib/db/index'
import { emailAccounts } from '@/lib/db/schema'
import { badRequest, canConfigure, forbidden, requireActor, serverError } from '@/lib/email-intelligence/api'
import { ACCESS_POLICIES } from '@/lib/email-intelligence/constants'
import { encrypt } from '@/lib/email-intelligence/credentials'
import { ensureEmailIntelligenceSchema } from '@/lib/email-intelligence/ddl'
import { buildAuthorizeUrl, createPkcePair, oauthStatus, redirectUriFor, type OAuthProvider } from '@/lib/email-intelligence/oauth'
import { OAUTH_STATE_COOKIE, type OAuthStatePayload } from '@/lib/email-intelligence/oauth-state'
import { presetFor } from '@/lib/email-intelligence/providers'
import { withTenant } from '@/lib/db/tenant-context'

export const dynamic = 'force-dynamic'

/**
 * GET /api/email-intelligence/oauth/start?provider=google|microsoft
 * Optional: accountId (reconnect an existing mailbox), preset, permissionMode, loginHint.
 *
 * Seals the PKCE verifier and CSRF state into a short-lived HttpOnly cookie and
 * redirects to the provider consent screen.
 */
async function handleGET(request: Request) {
  const context = await requireActor(request)
  if (!context.ok) return context.response
  const { actor } = context
  if (!canConfigure(actor)) return forbidden('Only Super Admin, Admin, CEO or IT Administrator may connect a mailbox.')

  const url = new URL(request.url)
  const provider = url.searchParams.get('provider') as OAuthProvider | null
  if (provider !== 'google' && provider !== 'microsoft') return badRequest('provider must be google or microsoft.')

  const status = oauthStatus()[provider]
  if (!status.configured) {
    return badRequest(`${provider === 'google' ? 'Google' : 'Microsoft'} OAuth is not configured. Missing: ${status.missing.join(', ')}.`)
  }

  const permissionMode = url.searchParams.get('permissionMode') ?? 'owner_only'
  if (!ACCESS_POLICIES.includes(permissionMode as never)) return badRequest(`Unknown permission mode "${permissionMode}".`)
  const preset = presetFor(url.searchParams.get('preset')) ?? presetFor(provider === 'google' ? 'gmail' : 'outlook')

  try {
    let loginHint = url.searchParams.get('loginHint')?.trim().toLowerCase() || undefined
    const accountId = url.searchParams.get('accountId')
    if (accountId) {
      await ensureEmailIntelligenceSchema()
      const [account] = await db.select({ emailAddress: emailAccounts.emailAddress }).from(emailAccounts)
        .where(and(eq(emailAccounts.id, accountId), eq(emailAccounts.ownerUserId, actor.id))).limit(1)
      if (!account) return badRequest('Mailbox account not found.')
      loginHint = account.emailAddress
    }

    const { verifier, challenge } = createPkcePair()
    const state = randomBytes(24).toString('base64url')
    const redirectUri = redirectUriFor(request)
    const payload: OAuthStatePayload = {
      state, verifier, provider, redirectUri,
      ownerUserId: actor.id,
      accountId: accountId || null,
      presetId: preset?.id ?? null,
      permissionMode,
      issuedAt: Date.now(),
    }
    const sealed = encrypt(JSON.stringify(payload))
    if (!sealed) return badRequest('BETTER_AUTH_SECRET is not set, so the OAuth state cannot be sealed.')

    const response = NextResponse.redirect(buildAuthorizeUrl({ provider, state, codeChallenge: challenge, redirectUri, loginHint }))
    response.cookies.set(OAUTH_STATE_COOKIE, sealed, {
      httpOnly: true,
      secure: true,
      // The provider redirects back as a top-level navigation; "none" also keeps
      // the flow working when the app itself is framed (v0 preview).
      sameSite: 'none',
      path: '/api/email-intelligence/oauth',
      maxAge: 600,
    })
    return response
  } catch (error) {
    return serverError('Unable to start the OAuth sign-in.', error)
  }
}

// Each request runs in its own organisation context (see lib/db/tenant-context.ts).
export const GET = withTenant(handleGET)
