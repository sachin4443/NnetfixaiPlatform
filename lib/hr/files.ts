import { currentTenant } from '@/lib/db/tenant-context'

/** Files of an organisation live under orgs/<organisation id>/ so organisations never share a folder. */
export function orgFolder(): string {
  const organizationId = currentTenant()?.organizationId
  if (!organizationId) throw new Error('No organisation for this request.')
  return `orgs/${organizationId}`
}

export const MAX_DOCUMENT_BYTES = 15 * 1024 * 1024
export const DOCUMENT_TYPES = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'text/plain']
export const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp']

export function safeFileName(name: string) {
  return name.replace(/[^A-Za-z0-9._-]+/g, '_').replace(/^\.+/, '').slice(-120) || 'file'
}

/** First bytes must match the claimed type (stops renamed executables). */
export function looksLike(buffer: Buffer, type: string): boolean {
  const hex = buffer.subarray(0, 8).toString('hex')
  if (type === 'application/pdf') return buffer.subarray(0, 5).toString() === '%PDF-'
  if (type === 'image/jpeg') return hex.startsWith('ffd8ff')
  if (type === 'image/png') return hex.startsWith('89504e47')
  if (type === 'image/webp') return buffer.subarray(0, 4).toString() === 'RIFF' && buffer.subarray(8, 12).toString() === 'WEBP'
  if (type.includes('openxmlformats')) return hex.startsWith('504b0304')
  if (type === 'application/msword' || type === 'application/vnd.ms-excel') return hex.startsWith('d0cf11e0')
  if (type === 'text/plain') return !buffer.subarray(0, 1024).includes(0)
  return false
}
