/** GSTIN: 2-digit state code, PAN, entity number, 'Z', check character (mod-36 checksum). */
const CHARS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ'
export const GSTIN_PATTERN = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/

export function gstinCheckChar(first14: string): string {
  let sum = 0
  for (let i = 0; i < 14; i++) {
    const product = CHARS.indexOf(first14[i]) * (i % 2 === 0 ? 1 : 2)
    sum += Math.floor(product / 36) + (product % 36)
  }
  return CHARS[(36 - (sum % 36)) % 36]
}

/** Null when valid, otherwise the reason. */
export function gstinProblem(value: string, pan?: string | null): string | null {
  const gstin = value.trim().toUpperCase()
  if (!GSTIN_PATTERN.test(gstin)) return 'GSTIN format is 22AAAAA0000A1Z5 (15 characters).'
  const state = Number(gstin.slice(0, 2))
  if (state < 1 || state > 38) return `GSTIN state code ${gstin.slice(0, 2)} is not valid.`
  if (gstinCheckChar(gstin.slice(0, 14)) !== gstin[14]) return 'GSTIN check digit is wrong — please re-check the number.'
  if (pan && gstin.slice(2, 12) !== pan.toUpperCase()) return 'GSTIN does not contain this PAN (characters 3-12 must be the PAN).'
  return null
}
