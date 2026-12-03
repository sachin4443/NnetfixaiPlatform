import { del, put } from '@vercel/blob'
import { createCipheriv, createDecipheriv, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto'

/**
 * Mailbox credential vault.
 *
 * `email_accounts.credential_ref` is a pointer, never the secret: the schema
 * comment is explicit that the password must not live in the database. Secrets
 * are encrypted with AES-256-GCM and stored as a private Blob object, so a
 * database dump or a SQL injection read cannot yield usable mailbox passwords.
 *
 * The encryption key is derived from BETTER_AUTH_SECRET, which is already
 * required by the app, so no additional secret has to be provisioned.
 */

export type MailboxCredential = {
  username: string
  password: string
  /** OAuth refresh token when the provider uses token auth instead of a password. */
  refreshToken?: string
  storedAt: string
}

const ALGORITHM = 'aes-256-gcm'
const KEY_LENGTH = 32
const IV_LENGTH = 12
const AUTH_TAG_LENGTH = 16

let cachedKey: Buffer | null = null

function deriveKey(): Buffer | null {
  if (cachedKey) return cachedKey
  const secret = process.env.BETTER_AUTH_SECRET
  if (!secret) return null
  // scrypt stretches the app secret into a fixed-length AES key. The salt is a
  // constant module identifier: the goal is key derivation, not password
  // storage, and the secret itself already carries the entropy. The result is
  // memoized because scryptSync is deliberately CPU-expensive.
  cachedKey = scryptSync(secret, 'email-intelligence-credential-vault', KEY_LENGTH)
  return cachedKey
}

/** Seals arbitrary text with AES-256-GCM. Shared by the credential vault and encrypted backups. */
export function encrypt(plaintext: string): string | null {
  const key = deriveKey()
  if (!key) return null
  const iv = randomBytes(IV_LENGTH)
  const cipher = createCipheriv(ALGORITHM, key, iv, { authTagLength: AUTH_TAG_LENGTH })
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()])
  const authTag = cipher.getAuthTag()
  // Layout: base64(iv || authTag || ciphertext). The GCM tag authenticates the
  // ciphertext, so tampering with a stored credential fails decryption.
  return Buffer.concat([iv, authTag, encrypted]).toString('base64')
}

/** Opens a sealed payload; null means wrong key, truncation or tampering. */
export function decrypt(payload: string): string | null {
  const key = deriveKey()
  if (!key) return null
  try {
    const raw = Buffer.from(payload, 'base64')
    if (raw.length <= IV_LENGTH + AUTH_TAG_LENGTH) return null
    const iv = raw.subarray(0, IV_LENGTH)
    const authTag = raw.subarray(IV_LENGTH, IV_LENGTH + AUTH_TAG_LENGTH)
    const ciphertext = raw.subarray(IV_LENGTH + AUTH_TAG_LENGTH)
    const decipher = createDecipheriv(ALGORITHM, key, iv, { authTagLength: AUTH_TAG_LENGTH })
    decipher.setAuthTag(authTag)
    return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8')
  } catch {
    // A wrong key, a truncated blob or a tampered tag all land here. Returning
    // null makes the caller re-authenticate rather than silently failing.
    return null
  }
}

export type VaultStatus = 'ready' | 'missing_blob_token' | 'missing_encryption_secret'

/** Reports whether the vault can actually store and retrieve secrets. */
export function vaultStatus(): VaultStatus {
  if (!process.env.BLOB_READ_WRITE_TOKEN) return 'missing_blob_token'
  if (!deriveKey()) return 'missing_encryption_secret'
  return 'ready'
}

/**
 * Stores a credential and returns the reference to persist in `credential_ref`.
 * Returns null when the vault is unavailable, so callers can tell the user the
 * mailbox was saved without live-sync capability instead of storing a plaintext
 * password in the database as a fallback.
 */
export async function storeCredential(
  ownerUserId: string,
  accountId: string,
  credential: Omit<MailboxCredential, 'storedAt'>,
): Promise<string | null> {
  if (vaultStatus() !== 'ready') return null
  const sealed = encrypt(JSON.stringify({ ...credential, storedAt: new Date().toISOString() }))
  if (!sealed) return null

  const blob = await put(`email-credentials/${ownerUserId}/${accountId}.json`, sealed, {
    access: 'private',
    contentType: 'application/octet-stream',
    addRandomSuffix: false,
    // Overwrite the previous credential for this account rather than leaking
    // orphaned secret objects on every password rotation.
    allowOverwrite: true,
  })
  return blob.pathname
}

/** Reads and decrypts a credential by its `credential_ref` pointer. */
export async function readCredential(credentialRef: string | null): Promise<MailboxCredential | null> {
  if (!credentialRef || vaultStatus() !== 'ready') return null
  try {
    const response = await fetch(`https://blob.vercel-storage.com/${credentialRef}`, {
      headers: { 'x-vercel-token': process.env.BLOB_READ_WRITE_TOKEN ?? '' },
      cache: 'no-store',
    })
    if (!response.ok) return null
    const sealed = await response.text()
    const plaintext = decrypt(sealed)
    if (!plaintext) return null
    const parsed = JSON.parse(plaintext) as MailboxCredential
    const hasPassword = typeof parsed?.password === 'string' && parsed.password.length > 0
    const hasRefreshToken = typeof parsed?.refreshToken === 'string' && parsed.refreshToken.length > 0
    if (!hasPassword && !hasRefreshToken) return null
    return parsed
  } catch {
    return null
  }
}

/** Deletes a stored credential when a mailbox is disconnected. */
export async function deleteCredential(credentialRef: string | null): Promise<void> {
  if (!credentialRef || !process.env.BLOB_READ_WRITE_TOKEN) return
  try {
    await del(credentialRef)
  } catch {
    // A missing blob is already the desired end state.
  }
}

/**
 * Constant-time comparison used when rotating a credential, so an unchanged
 * password does not trigger a re-encryption and a new Blob write.
 */
export function sameSecret(a: string, b: string): boolean {
  const left = Buffer.from(a)
  const right = Buffer.from(b)
  if (left.length !== right.length) return false
  return timingSafeEqual(left, right)
}
