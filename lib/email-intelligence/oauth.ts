import 'server-only'
import { createHash, randomBytes } from 'node:crypto'

/**
 * Google and Microsoft OAuth 2.0 (authorization code + PKCE) for mailbox
 * access. Tokens are scoped to IMAP/SMTP so the same sync and send paths serve
 * every provider: IMAP and SMTP accept the access token through XOAUTH2.
 */

export type OAuthProvider = 'google' | 'microsoft'

type ProviderConfig = {
  clientId: string | undefined
  clientSecret: string | undefined
  authorizeUrl: string
  tokenUrl: string
  scopes: string[]
  extraParams: Record<string, string>
  envNames: { clientId: string; clientSecret: string }
}

function providerConfig(provider: OAuthProvider): ProviderConfig {
  if (provider === 'google') {
    return {
      clientId: process.env.EMAIL_GOOGLE_CLIENT_ID || process.env.GOOGLE_CLIENT_ID,
      clientSecret: process.env.EMAIL_GOOGLE_CLIENT_SECRET || process.env.GOOGLE_CLIENT_SECRET,
      authorizeUrl: 'https://accounts.google.com/o/oauth2/v2/auth',
      tokenUrl: 'https://oauth2.googleapis.com/token',
      scopes: ['openid', 'email', 'https://mail.google.com/'],
      // offline + consent guarantees a refresh token on every grant.
      extraParams: { access_type: 'offline', prompt: 'consent', include_granted_scopes: 'true' },
      envNames: { clientId: 'GOOGLE_CLIENT_ID', clientSecret: 'GOOGLE_CLIENT_SECRET' },
    }
  }
  const tenant = process.env.MICROSOFT_TENANT_ID || 'common'
  return {
    clientId: process.env.MICROSOFT_CLIENT_ID,
    clientSecret: process.env.MICROSOFT_CLIENT_SECRET,
    authorizeUrl: `https://login.microsoftonline.com/${encodeURIComponent(tenant)}/oauth2/v2.0/authorize`,
    tokenUrl: `https://login.microsoftonline.com/${encodeURIComponent(tenant)}/oauth2/v2.0/token`,
    scopes: [
      'openid', 'email', 'offline_access',
      'https://outlook.office.com/IMAP.AccessAsUser.All',
      'https://outlook.office.com/SMTP.Send',
    ],
    extraParams: { prompt: 'select_account' },
    envNames: { clientId: 'MICROSOFT_CLIENT_ID', clientSecret: 'MICROSOFT_CLIENT_SECRET' },
  }
}

export type OAuthProviderStatus = { configured: boolean; missing: string[] }

export function oauthStatus(): Record<OAuthProvider, OAuthProviderStatus> {
  const describe = (provider: OAuthProvider): OAuthProviderStatus => {
    const config = providerConfig(provider)
    const missing: string[] = []
    if (!config.clientId) missing.push(config.envNames.clientId)
    if (!config.clientSecret) missing.push(config.envNames.clientSecret)
    return { configured: missing.length === 0, missing }
  }
  return { google: describe('google'), microsoft: describe('microsoft') }
}

export function authModeFor(provider: OAuthProvider) {
  return provider === 'google' ? 'oauth_google' as const : 'oauth_microsoft' as const
}

export function providerForAuthMode(authMode: string): OAuthProvider | null {
  if (authMode === 'oauth_google') return 'google'
  if (authMode === 'oauth_microsoft') return 'microsoft'
  return null
}

/**
 * The redirect URI must match what is registered with the provider, so an
 * explicit base wins over the request origin (which can be an internal host
 * behind the preview proxy).
 */
export function redirectUriFor(request: Request): string {
  const explicit = process.env.EMAIL_OAUTH_REDIRECT_BASE || process.env.NEXT_PUBLIC_APP_URL || process.env.BETTER_AUTH_URL
  let base = explicit
  if (!base) {
    const forwardedHost = request.headers.get('x-forwarded-host')
    const forwardedProto = request.headers.get('x-forwarded-proto') ?? 'https'
    base = forwardedHost ? `${forwardedProto}://${forwardedHost}` : new URL(request.url).origin
  }
  return `${base.replace(/\/+$/, '')}/api/email-intelligence/oauth/callback`
}

export function createPkcePair() {
  const verifier = randomBytes(48).toString('base64url')
  const challenge = createHash('sha256').update(verifier).digest('base64url')
  return { verifier, challenge }
}

export function buildAuthorizeUrl(input: {
  provider: OAuthProvider; state: string; codeChallenge: string; redirectUri: string; loginHint?: string
}): string {
  const config = providerConfig(input.provider)
  if (!config.clientId) throw new Error(`${config.envNames.clientId} is not configured.`)
  const url = new URL(config.authorizeUrl)
  url.searchParams.set('client_id', config.clientId)
  url.searchParams.set('response_type', 'code')
  url.searchParams.set('redirect_uri', input.redirectUri)
  url.searchParams.set('scope', config.scopes.join(' '))
  url.searchParams.set('state', input.state)
  url.searchParams.set('code_challenge', input.codeChallenge)
  url.searchParams.set('code_challenge_method', 'S256')
  for (const [key, value] of Object.entries(config.extraParams)) url.searchParams.set(key, value)
  if (input.loginHint) url.searchParams.set('login_hint', input.loginHint)
  return url.toString()
}

export type TokenSet = {
  accessToken: string
  refreshToken: string | null
  expiresAt: number
  email: string | null
}

async function postToken(provider: OAuthProvider, params: Record<string, string>): Promise<TokenSet> {
  const config = providerConfig(provider)
  if (!config.clientId || !config.clientSecret) {
    throw new Error(`${provider === 'google' ? 'Google' : 'Microsoft'} OAuth is not configured on the server.`)
  }
  const response = await fetch(config.tokenUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: config.clientId, client_secret: config.clientSecret, ...params }),
    cache: 'no-store',
    redirect: 'error',
    signal: AbortSignal.timeout(15_000),
  })
  const payload = await response.json().catch(() => ({})) as Record<string, unknown>
  if (!response.ok || typeof payload.access_token !== 'string') {
    const reason = typeof payload.error_description === 'string' ? payload.error_description
      : typeof payload.error === 'string' ? payload.error : `HTTP ${response.status}`
    throw new Error(`Token request was rejected: ${reason.slice(0, 300)}`)
  }
  return {
    accessToken: payload.access_token,
    refreshToken: typeof payload.refresh_token === 'string' ? payload.refresh_token : null,
    expiresAt: Date.now() + (Number(payload.expires_in) || 3600) * 1000,
    email: typeof payload.id_token === 'string' ? emailFromIdToken(payload.id_token) : null,
  }
}

/**
 * The id_token arrives directly from the provider's token endpoint over TLS in
 * a confidential-client exchange, so its claims can be read without a separate
 * signature check (OIDC Core 3.1.3.7).
 */
function emailFromIdToken(idToken: string): string | null {
  try {
    const claims = JSON.parse(Buffer.from(idToken.split('.')[1] ?? '', 'base64url').toString('utf8')) as Record<string, unknown>
    const email = claims.email ?? claims.preferred_username ?? claims.upn
    return typeof email === 'string' && email.includes('@') ? email.toLowerCase() : null
  } catch {
    return null
  }
}

export function exchangeCode(input: { provider: OAuthProvider; code: string; codeVerifier: string; redirectUri: string }) {
  return postToken(input.provider, {
    grant_type: 'authorization_code',
    code: input.code,
    code_verifier: input.codeVerifier,
    redirect_uri: input.redirectUri,
  })
}

export function refreshAccessToken(provider: OAuthProvider, refreshToken: string) {
  const params: Record<string, string> = { grant_type: 'refresh_token', refresh_token: refreshToken }
  // Microsoft requires the scope on refresh to mint a token for the Outlook resource.
  if (provider === 'microsoft') params.scope = providerConfig('microsoft').scopes.join(' ')
  return postToken(provider, params)
}
