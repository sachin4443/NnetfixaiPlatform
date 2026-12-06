import type { MasterField } from '@/lib/organization-master-definitions'

// Cell cleaning for bulk data migration. Every change that alters the meaning of a
// value (not just spaces or letter case) is reported back as a warning, so the person
// importing can see exactly what was fixed and what was left empty.

const MONTHS: Record<string, number> = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12 }
const EMPTY_TOKENS = /^(n\/?a|not available|not applicable|nil|none|null|-+|\.+|_+|\?)$/i
const UPPER_KEYS = new Set(['pan', 'tan', 'gstin', 'cin', 'registrationNumber', 'panNumber', 'ifscCode', 'accountingCurrency', 'currency'])

export type Cleaned = { value: string | number | ''; warning?: string }

function iso(y: number, m: number, d: number) {
  if (y < 1800 || y > 2200 || m < 1 || m > 12 || d < 1 || d > 31) return ''
  const date = new Date(Date.UTC(y, m - 1, d))
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) return ''
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`
}

/** A date from an Excel serial number or common Indian / ISO spellings; '' when it is not a date. Never uses the server's time zone. */
export function cleanDate(raw: unknown): string {
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    if (raw < 1 || raw > 120000) return ''
    const date = new Date(Math.round((Math.floor(raw) - 25569) * 86400 * 1000))
    return iso(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate())
  }
  const text = String(raw ?? '').trim().replace(/[T ]\d{1,2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?$/i, '').trim()
  if (!text) return ''
  let m = text.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/)
  if (m) return iso(+m[1], +m[2], +m[3])
  m = text.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/)
  if (m) return iso(+m[3], +m[2], +m[1])
  const month = (name: string) => MONTHS[name.slice(0, 3).toLowerCase()] ?? 0
  m = text.match(/^(\d{1,2})[-/. ]+([a-z]{3,9})[-/. ,]+(\d{4})$/i)
  if (m && month(m[2])) return iso(+m[3], month(m[2]), +m[1])
  m = text.match(/^([a-z]{3,9})[-/. ]+(\d{1,2})[-/. ,]+(\d{4})$/i)
  if (m && month(m[1])) return iso(+m[3], month(m[1]), +m[2])
  return ''
}

const ENTITY_SYNONYMS: Array<[RegExp, string]> = [
  [/^(pvt\.?|private)\s*(ltd\.?|limited)?(\s*company)?$|private limited/i, 'Private limited company'],
  [/^(public\s*)?(ltd\.?|limited)(\s*company)?$|public limited/i, 'Public limited company'],
  [/^llp$|limited liability partnership/i, 'Limited liability partnership'],
  [/^partnership(\s*firm)?$/i, 'Partnership firm'],
  [/proprietor/i, 'Sole proprietorship'],
  [/trust|section\s*8|society/i, 'Trust / Section 8'],
]

function matchOption(field: MasterField, text: string): string | null {
  const options = field.options ?? []
  const lower = text.toLowerCase()
  const exact = options.find((option) => option.toLowerCase() === lower)
  if (exact) return exact
  const loose = options.find((option) => option.toLowerCase().replace(/[^a-z0-9]/g, '') === lower.replace(/[^a-z0-9]/g, ''))
  if (loose) return loose
  if (field.key === 'entityType') for (const [pattern, option] of ENTITY_SYNONYMS) if (pattern.test(text) && options.includes(option)) return option
  return null
}

const PATTERNS: Record<string, [RegExp, string]> = {
  pan: [/^[A-Z]{5}[0-9]{4}[A-Z]$/, 'PAN'],
  panNumber: [/^[A-Z]{5}[0-9]{4}[A-Z]$/, 'PAN'],
  tan: [/^[A-Z]{4}[0-9]{5}[A-Z]$/, 'TAN'],
  gstin: [/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/, 'GSTIN'],
  cin: [/^[A-Z0-9-]{5,30}$/, 'CIN / LLPIN'],
  ifscCode: [/^[A-Z]{4}0[A-Z0-9]{6}$/, 'IFSC'],
}

/** Cleans one cell for one field. `value === ''` means "left empty". */
export function cleanCell(field: MasterField, raw: unknown): Cleaned {
  if (raw === null || raw === undefined) return { value: '' }
  if (typeof raw === 'string' && EMPTY_TOKENS.test(raw.trim())) return { value: '' }
  const shown = typeof raw === 'string' ? raw.trim() : String(raw)
  if (field.type === 'date') {
    const value = cleanDate(raw)
    if (!value && shown) return { value: '', warning: `${field.label}: "${shown.slice(0, 40)}" is not a date, left empty.` }
    return { value }
  }
  if (field.type === 'number' || field.type === 'percent') {
    if (typeof raw === 'number' && Number.isFinite(raw)) return { value: raw }
    const text = shown.replace(/[,%\s₹]/g, '')
    if (!text) return { value: '' }
    const number = Number(text)
    if (Number.isFinite(number)) return { value: number }
    return { value: '', warning: `${field.label}: "${shown.slice(0, 40)}" is not a number, left empty.` }
  }
  let text = typeof raw === 'number' && Number.isInteger(raw) ? String(raw) : shown
  if (field.type !== 'textarea') text = text.replace(/\s+/g, ' ')
  if (!text) return { value: '' }
  if (UPPER_KEYS.has(field.key)) text = text.toUpperCase()
  const pattern = PATTERNS[field.key]
  if (pattern) {
    const compact = text.replace(/[^A-Z0-9-]/g, '')
    if (pattern[0].test(compact)) return compact === text ? { value: compact } : { value: compact, warning: `${pattern[1]} "${text}" cleaned to ${compact}.` }
    return { value: '', warning: `${pattern[1]} "${text}" is not valid, left empty.` }
  }
  if (field.type === 'select') {
    const option = matchOption(field, text)
    if (option) return option === text ? { value: option } : { value: option, warning: field.key === 'entityType' || option.toLowerCase() !== text.toLowerCase() ? `${field.label}: "${text}" read as "${option}".` : undefined }
    if (field.options?.includes('Other')) return { value: 'Other', warning: `${field.label}: "${text}" is not a listed option, saved as "Other".` }
    return { value: '', warning: `${field.label}: "${text}" is not a listed option (${field.options?.join(', ')}), left empty.` }
  }
  if (field.type === 'email') {
    const email = text.toLowerCase()
    if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { value: email }
    return { value: '', warning: `${field.label}: "${text}" is not an email address, left empty.` }
  }
  if (field.type === 'tel') {
    if (/^[+()0-9\s.-]{6,30}$/.test(text)) return { value: text }
    return { value: '', warning: `${field.label}: "${text}" is not a phone number, left empty.` }
  }
  if (field.type === 'url') {
    const url = /^https?:\/\//i.test(text) ? text : /^[\w-]+(\.[\w-]+)+(\/\S*)?$/.test(text) ? `https://${text}` : ''
    if (url && URL.canParse(url)) return { value: url }
    return { value: '', warning: `${field.label}: "${text}" is not a web address, left empty.` }
  }
  const maximum = field.maxLength ?? (field.type === 'textarea' ? 5000 : 500)
  if (text.length > maximum) return { value: text.slice(0, maximum), warning: `${field.label} was longer than ${maximum} characters and was shortened.` }
  return { value: text }
}

export function normalizeHeader(text: string) {
  return String(text ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '')
}

/** Name used to match companies across files: case, punctuation and "Pvt Ltd" spellings ignored. */
export function nameKey(text: string) {
  return String(text ?? '').toLowerCase()
    .replace(/\bpvt\b\.?/g, 'private').replace(/\bltd\b\.?/g, 'limited').replace(/\bco\b\.?/g, 'company')
    .replace(/[^a-z0-9]+/g, '')
}
