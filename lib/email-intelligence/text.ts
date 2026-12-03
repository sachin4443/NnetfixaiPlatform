import { createHash } from 'node:crypto'

/** Strips reply/forward prefixes so threading groups the same conversation. */
export function normalizeSubject(subject: string): string {
  let out = subject.trim()
  let changed = true
  while (changed) {
    changed = false
    const next = out.replace(/^\s*(re|fwd?|fw|aw|sv|tr|rv|resp|res)\s*(\[\d+\])?\s*:\s*/i, '')
    if (next !== out) { out = next.trim(); changed = true }
  }
  return out.replace(/\s+/g, ' ').toLowerCase()
}

export function stripHtml(html: string): string {
  return html
    .replace(/<\s*(script|style)[\s\S]*?<\s*\/\s*\1\s*>/gi, ' ')
    .replace(/<\s*br\s*\/?\s*>/gi, '\n')
    .replace(/<\s*\/\s*(p|div|tr|li|h[1-6]|table)\s*>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&apos;/gi, "'")
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

export function domainOf(address: string): string {
  const at = address.lastIndexOf('@')
  return at === -1 ? '' : address.slice(at + 1).toLowerCase().trim()
}

export function localPartOf(address: string): string {
  const at = address.lastIndexOf('@')
  return at === -1 ? address.toLowerCase() : address.slice(0, at).toLowerCase()
}

/**
 * Content fingerprint for duplicate detection. Combines sender, normalized
 * subject, received timestamp (minute granularity) and a body digest so the
 * same message imported twice from different sources collapses to one record.
 */
export function contentFingerprint(input: { sender: string; subject: string; receivedAt: Date | string; bodyText: string }): string {
  const received = typeof input.receivedAt === 'string' ? new Date(input.receivedAt) : input.receivedAt
  const stamp = Number.isNaN(received.getTime()) ? 'unknown' : received.toISOString().slice(0, 16)
  const body = input.bodyText.replace(/\s+/g, ' ').trim().toLowerCase().slice(0, 4000)
  return createHash('sha256')
    .update(`${input.sender.toLowerCase()}|${normalizeSubject(input.subject)}|${stamp}|${body}`)
    .digest('hex')
}

export function sha256(value: string | Buffer): string {
  return createHash('sha256').update(value).digest('hex')
}

/**
 * Thread key. Prefers the provider thread id, then the RFC 5322 conversation
 * chain (In-Reply-To / References root), then the normalized subject plus the
 * participant set as a last resort.
 */
export function threadKey(input: {
  providerThreadId?: string | null
  inReplyTo?: string
  references?: string
  normalizedSubject: string
  participants: string[]
}): string {
  if (input.providerThreadId) return `provider:${input.providerThreadId}`
  const chain = [input.inReplyTo, ...(input.references ?? '').split(/\s+/)]
    .map((id) => id?.trim().replace(/^<|>$/g, '')).filter(Boolean)
  if (chain.length) return `root:${chain[chain.length - 1]!.toLowerCase()}`
  const people = [...new Set(input.participants.map((p) => p.toLowerCase()))].sort().join(',')
  return `subject:${input.normalizedSubject}::${sha256(people).slice(0, 12)}`
}

/** Deterministic short key so re-processing a message never creates a second task. */
export function actionDedupeKey(messageId: string, title: string): string {
  return `${messageId}:${sha256(title.trim().toLowerCase()).slice(0, 16)}`
}

export function notificationDedupeKey(kind: string, messageId: string, recipient: string, priority: string): string {
  return `${kind}:${messageId}:${recipient}:${priority}`
}

/**
 * Overlapping chunker tuned for email bodies. Matches the chunk sizing used by
 * the document RAG pipeline so both indexes behave consistently.
 */
export function chunkText(text: string, size = 1200, overlap = 150): string[] {
  const normalized = text.replace(/\u0000/g, '').replace(/\r/g, '').replace(/[ \t]+/g, ' ').trim()
  if (!normalized) return []
  const chunks: string[] = []
  let start = 0
  while (start < normalized.length) {
    let end = Math.min(start + size, normalized.length)
    if (end < normalized.length) {
      const boundary = normalized.lastIndexOf(' ', end)
      if (boundary > start + size * 0.65) end = boundary
    }
    const chunk = normalized.slice(start, end).trim()
    if (chunk) chunks.push(chunk)
    if (end >= normalized.length) break
    start = Math.max(end - overlap, start + 1)
  }
  return chunks
}

/** Truncates body text before sending it to a model, keeping head and tail. */
export function truncateForModel(text: string, maxChars = 12000): string {
  if (text.length <= maxChars) return text
  const head = text.slice(0, Math.floor(maxChars * 0.7))
  const tail = text.slice(-Math.floor(maxChars * 0.25))
  return `${head}\n\n[... ${text.length - head.length - tail.length} characters omitted ...]\n\n${tail}`
}

/**
 * Extracts plain addresses from the `recipients` jsonb column.
 *
 * The column is untyped jsonb, so at runtime it may hold `{ address, name }`
 * objects, bare strings, or null. Normalising here keeps every caller from
 * repeating the same defensive cast.
 */
export function recipientAddresses(recipients: unknown): string[] {
  if (!Array.isArray(recipients)) return []
  const addresses: string[] = []
  for (const entry of recipients) {
    if (typeof entry === 'string') {
      const value = entry.trim()
      if (value) addresses.push(value)
    } else if (entry && typeof entry === 'object') {
      const value = (entry as { address?: unknown }).address
      if (typeof value === 'string' && value.trim()) addresses.push(value.trim())
    }
  }
  return uniqueSorted(addresses)
}

export function uniqueSorted(values: (string | null | undefined)[]): string[] {
  return [...new Set(values.filter((v): v is string => Boolean(v && v.trim())))].map((v) => v.trim())
}

export function previewOf(bodyText: string, length = 220): string {
  const flat = bodyText.replace(/\s+/g, ' ').trim()
  return flat.length > length ? `${flat.slice(0, length).trimEnd()}…` : flat
}

/**
 * Levenshtein-based lookalike score, used to flag spoofed sender domains that
 * differ from a known internal or customer domain by one or two characters.
 */
export function lookalikeScore(a: string, b: string): number {
  const x = a.toLowerCase()
  const y = b.toLowerCase()
  if (x === y) return 1
  const maxLen = Math.max(x.length, y.length)
  if (!maxLen) return 1
  if (Math.abs(x.length - y.length) > 3) return 0
  const rows = x.length + 1
  const cols = y.length + 1
  const dist = new Array<number>(rows * cols)
  for (let i = 0; i < rows; i++) dist[i * cols] = i
  for (let j = 0; j < cols; j++) dist[j] = j
  for (let i = 1; i < rows; i++) {
    for (let j = 1; j < cols; j++) {
      const cost = x[i - 1] === y[j - 1] ? 0 : 1
      dist[i * cols + j] = Math.min(dist[(i - 1) * cols + j] + 1, dist[i * cols + j - 1] + 1, dist[(i - 1) * cols + j - 1] + cost)
    }
  }
  const distance = dist[rows * cols - 1]
  return distance <= 2 ? 1 - distance / maxLen : 0
}
