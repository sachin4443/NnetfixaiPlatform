import 'server-only'
import { timingSafeEqual } from 'node:crypto'
import { decrypt } from './credentials'
import type { OAuthProvider } from './oauth'

export const OAUTH_STATE_COOKIE = 'ei_mail_oauth'
const MAX_AGE_MS = 10 * 60 * 1000

export type OAuthStatePayload = {
  state: string
  verifier: string
  provider: OAuthProvider
  redirectUri: string
  ownerUserId: string
  accountId: string | null
  presetId: string | null
  permissionMode: string
  issuedAt: number
}

/** Opens the sealed state cookie and checks it against the `state` query value. */
export function verifyOAuthState(sealed: string | undefined, state: string | null): OAuthStatePayload | null {
  if (!sealed || !state) return null
  const raw = decrypt(sealed)
  if (!raw) return null
  try {
    const payload = JSON.parse(raw) as OAuthStatePayload
    if (Date.now() - payload.issuedAt > MAX_AGE_MS) return null
    const expected = Buffer.from(payload.state)
    const received = Buffer.from(state)
    if (expected.length !== received.length || !timingSafeEqual(expected, received)) return null
    return payload
  } catch {
    return null
  }
}
