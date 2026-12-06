import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto'

/**
 * Field-level encryption for personal data (Aadhaar, bank account numbers).
 * AES-256-GCM; the key is derived from BETTER_AUTH_SECRET and a purpose label,
 * so a value sealed for one purpose cannot be opened as another.
 */
function key(purpose: string): Buffer {
  const secret = process.env.BETTER_AUTH_SECRET
  if (!secret || secret.length < 16) throw new Error('BETTER_AUTH_SECRET is not set; cannot store personal data securely.')
  return createHash('sha256').update(`${purpose}:${secret}`).digest()
}

export function seal(purpose: string, plain: string): string {
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', key(purpose), iv)
  const data = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()])
  return ['v1', iv.toString('base64'), cipher.getAuthTag().toString('base64'), data.toString('base64')].join(':')
}

export function unseal(purpose: string, sealed: string): string {
  const [version, iv, tag, data] = sealed.split(':')
  if (version !== 'v1' || !iv || !tag || !data) throw new Error('Unreadable stored value.')
  const decipher = createDecipheriv('aes-256-gcm', key(purpose), Buffer.from(iv, 'base64'))
  decipher.setAuthTag(Buffer.from(tag, 'base64'))
  return Buffer.concat([decipher.update(Buffer.from(data, 'base64')), decipher.final()]).toString('utf8')
}

export const mask = (last4: string | null | undefined) => (last4 ? `XXXX XXXX ${last4}` : null)
