import 'server-only'
import { readCredential, storeCredential } from './credentials'
import { providerForAuthMode, refreshAccessToken } from './oauth'

export type MailAuth =
  | { method: 'password'; user: string; pass: string }
  | { method: 'oauth'; user: string; accessToken: string }

export type MailAuthResult =
  | { ok: true; auth: MailAuth }
  | { ok: false; error: string; reauthRequired: boolean }

type AccountAuthFields = {
  id: string
  ownerUserId: string
  authMode: string
  username: string | null
  emailAddress: string
  credentialRef: string | null
}

/** Access tokens live ~1h; caching them avoids a token round-trip on every sync and send. */
const tokenCache = new Map<string, { accessToken: string; expiresAt: number }>()

/**
 * Resolves the credential IMAP and SMTP should authenticate with. Password
 * mailboxes return the sealed app password; OAuth mailboxes exchange the sealed
 * refresh token for a short-lived access token, re-sealing a rotated refresh
 * token so the next refresh does not fail.
 */
export async function resolveMailAuth(account: AccountAuthFields): Promise<MailAuthResult> {
  if (!account.credentialRef) {
    return { ok: false, reauthRequired: true, error: 'No credential is stored for this mailbox. Connect it with OAuth or save an app password.' }
  }
  const credential = await readCredential(account.credentialRef)
  if (!credential) {
    return { ok: false, reauthRequired: true, error: 'The stored mailbox credential could not be decrypted. Reconnect the mailbox to re-seal it.' }
  }
  const user = account.username || credential.username || account.emailAddress
  const oauthProvider = providerForAuthMode(account.authMode)

  if (!oauthProvider) {
    if (!credential.password) return { ok: false, reauthRequired: true, error: 'The stored credential has no password. Save the app password again.' }
    return { ok: true, auth: { method: 'password', user, pass: credential.password } }
  }

  if (!credential.refreshToken) {
    return { ok: false, reauthRequired: true, error: 'The OAuth grant has no refresh token. Reconnect the mailbox and approve offline access.' }
  }
  const cached = tokenCache.get(account.credentialRef)
  if (cached && cached.expiresAt - 60_000 > Date.now()) {
    return { ok: true, auth: { method: 'oauth', user, accessToken: cached.accessToken } }
  }
  try {
    const tokens = await refreshAccessToken(oauthProvider, credential.refreshToken)
    tokenCache.set(account.credentialRef, { accessToken: tokens.accessToken, expiresAt: tokens.expiresAt })
    if (tokens.refreshToken && tokens.refreshToken !== credential.refreshToken) {
      await storeCredential(account.ownerUserId, account.id, { username: user, password: '', refreshToken: tokens.refreshToken })
    }
    return { ok: true, auth: { method: 'oauth', user, accessToken: tokens.accessToken } }
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Token refresh failed.'
    return { ok: false, reauthRequired: /invalid_grant|revoked|expired|AADSTS700082|AADSTS50173/i.test(message), error: message }
  }
}

export function forgetCachedToken(credentialRef: string | null) {
  if (credentialRef) tokenCache.delete(credentialRef)
}

/** ImapFlow auth shape for either credential type. */
export function imapAuth(auth: MailAuth) {
  return auth.method === 'oauth' ? { user: auth.user, accessToken: auth.accessToken } : { user: auth.user, pass: auth.pass }
}
