import type { ParsedAddress, ParsedAttachment, ParsedEmail } from './types'

const MAX_ATTACHMENT_BYTES = 15 * 1024 * 1024
const MAX_PARTS = 200

/** Splits an RFC 5322 message into its header block and body at the first blank line. */
function splitHeadBody(raw: string): { head: string; body: string } {
  const normalized = raw.replace(/\r\n/g, '\n')
  const index = normalized.indexOf('\n\n')
  if (index === -1) return { head: normalized, body: '' }
  return { head: normalized.slice(0, index), body: normalized.slice(index + 2) }
}

/** Unfolds continuation lines (RFC 5322 §2.2.3) and parses header pairs. */
function parseHeaders(head: string): Record<string, string> {
  const unfolded = head.replace(/\n[ \t]+/g, ' ')
  const headers: Record<string, string> = {}
  for (const line of unfolded.split('\n')) {
    const match = line.match(/^([!-9;-~]+)\s*:\s*([\s\S]*)$/)
    if (!match) continue
    const key = match[1]!.toLowerCase()
    const value = match[2]!.trim()
    headers[key] = headers[key] ? `${headers[key]}, ${value}` : value
  }
  return headers
}

function decodeQuotedPrintable(input: string): string {
  return input
    .replace(/=\r?\n/g, '')
    .replace(/=([0-9A-Fa-f]{2})/g, (_m, hex: string) => String.fromCharCode(parseInt(hex, 16)))
}

function decodeBase64Safe(input: string): Buffer {
  const cleaned = input.replace(/[^A-Za-z0-9+/=]/g, '')
  try { return Buffer.from(cleaned, 'base64') } catch { return Buffer.alloc(0) }
}

/** Decodes RFC 2047 encoded-words in header values, e.g. =?UTF-8?B?...?= */
export function decodeHeaderValue(value: string): string {
  if (!value || !value.includes('=?')) return value
  return value
    .replace(/=\?\s*([^?]+)\?\s*([BbQq])\?\s*([^?]*)\?=/g, (_m, charset: string, encoding: string, payload: string) => {
      try {
        const cs = charset.trim().toLowerCase()
        const buf = encoding.toLowerCase() === 'b'
          ? decodeBase64Safe(payload)
          : Buffer.from(decodeQuotedPrintable(payload.replace(/_/g, ' ')), 'binary')
        return new TextDecoder(cs === 'utf-8' || cs === 'us-ascii' ? 'utf-8' : cs).decode(buf)
      } catch { return payload }
    })
    .replace(/\?=\s+=\?/g, '=?')
}

/** Parses "Name <addr@x.com>, other@y.com" into structured addresses. */
export function parseAddressList(value: string | undefined): ParsedAddress[] {
  if (!value) return []
  const decoded = decodeHeaderValue(value)
  const out: ParsedAddress[] = []
  const groups = decoded.split(/,(?![^<]*>)/)
  for (const group of groups) {
    const entry = group.trim()
    if (!entry) continue
    const angle = entry.match(/^(.*?)<\s*([^>\s]+)\s*>$/)
    if (angle) {
      const name = angle[1]!.replace(/^["'\s]+|["'\s]+$/g, '').trim()
      out.push({ name: name || angle[2]!, address: angle[2]!.toLowerCase() })
      continue
    }
    const bare = entry.match(/^[^@\s,]+@[^@\s,]+$/)
    if (bare) out.push({ name: bare[0], address: bare[0].toLowerCase() })
  }
  return out
}

function parseDate(value: string | undefined): Date | null {
  if (!value) return null
  const cleaned = decodeHeaderValue(value).replace(/\s*\([^)]*\)\s*$/, '').trim()
  const parsed = new Date(cleaned)
  return Number.isNaN(parsed.getTime()) ? null : parsed
}

type Part = { headers: Record<string, string>; body: string }

function parseContentType(headers: Record<string, string>) {
  const raw = headers['content-type'] ?? 'text/plain'
  const [type, ...params] = raw.split(';')
  const attrs: Record<string, string> = {}
  for (const param of params) {
    const match = param.trim().match(/^([^=]+)\s*=\s*"?([^"]*)"?\s*$/i)
    if (match) attrs[match[1]!.toLowerCase().trim()] = match[2]!.trim()
  }
  return { type: (type ?? 'text/plain').trim().toLowerCase(), attrs }
}

function splitMultipart(body: string, boundary: string): Part[] {
  const delimiter = `--${boundary}`
  const segments = body.split(delimiter)
  const parts: Part[] = []
  for (const segment of segments.slice(1)) {
    if (segment.startsWith('--')) break
    const trimmed = segment.replace(/^\r?\n/, '')
    const { head, body: partBody } = splitHeadBody(trimmed)
    parts.push({ headers: parseHeaders(head), body: partBody.replace(/\r?\n$/, '') })
    if (parts.length >= MAX_PARTS) break
  }
  return parts
}

function decodeBody(part: Part): Buffer {
  const encoding = (part.headers['content-transfer-encoding'] ?? '7bit').trim().toLowerCase()
  if (encoding === 'base64') return decodeBase64Safe(part.body)
  if (encoding === 'quoted-printable') return Buffer.from(decodeQuotedPrintable(part.body), 'binary')
  return Buffer.from(part.body, 'binary')
}

function decodeText(part: Part, charsetHint?: string): string {
  const { attrs } = parseContentType(part.headers)
  const charset = (attrs.charset ?? charsetHint ?? 'utf-8').toLowerCase()
  const buffer = decodeBody(part)
  try {
    return new TextDecoder(charset === 'us-ascii' ? 'utf-8' : charset, { fatal: false }).decode(buffer)
  } catch {
    return buffer.toString('utf8')
  }
}

function walkParts(part: Part, state: { text: string[]; html: string[]; attachments: ParsedAttachment[] }, depth = 0) {
  if (depth > 12 || state.attachments.length >= MAX_PARTS) return
  const { type, attrs } = parseContentType(part.headers)
  const disposition = (part.headers['content-disposition'] ?? '').toLowerCase()

  if (type.startsWith('multipart/')) {
    const boundary = attrs.boundary
    if (!boundary) return
    for (const child of splitMultipart(part.body, boundary)) {
      walkParts(child, state, depth + 1)
    }
    return
  }

  const filename = attrs.filename
    ? decodeHeaderValue(attrs.filename)
    : (part.headers['content-disposition']?.match(/filename\s*=\s*"?([^";]+)"?/i)?.[1] ?? '')

  const isAttachment = Boolean(filename) || disposition.includes('attachment')
  if (isAttachment && filename) {
    const buffer = decodeBody(part)
    if (buffer.length > MAX_ATTACHMENT_BYTES) {
      state.attachments.push({
        filename: decodeHeaderValue(filename), mimeType: type, encoding: 'truncated',
        contentBase64: '', sizeBytes: buffer.length, isInline: disposition.includes('inline'),
      })
      return
    }
    state.attachments.push({
      filename: decodeHeaderValue(filename),
      mimeType: type,
      encoding: 'base64',
      contentBase64: buffer.toString('base64'),
      sizeBytes: buffer.length,
      isInline: disposition.includes('inline'),
    })
    return
  }

  if (type === 'text/plain') state.text.push(decodeText(part))
  else if (type === 'text/html') state.html.push(decodeText(part))
  else if (type === 'text/calendar' || type === 'application/ics') state.text.push(decodeText(part))
}

function parseAuthentication(headers: Record<string, string>) {
  const raw: string[] = []
  for (const key of ['authentication-results', 'received-spf', 'x-google-dkim-signature', 'dkim-signature', 'x-forefront-antispam-report', 'arc-authentication-results']) {
    if (headers[key]) raw.push(`${key}: ${headers[key]}`)
  }
  const joined = raw.join(' ').toLowerCase()
  const pick = (label: string) => {
    const match = joined.match(new RegExp(`${label}[=:\\s]+([^;\\s,]+)`, 'i'))
    return match?.[1]?.replace(/[;,.]/g, '') ?? 'unknown'
  }
  return {
    spf: headers['received-spf'] ? (headers['received-spf'].toLowerCase().includes('pass') ? 'pass' : headers['received-spf'].toLowerCase().split(/\s+/)[0] ?? 'unknown') : pick('spf'),
    dkim: joined.includes('dkim=pass') || joined.includes('dkim-signature') ? (joined.includes('dkim=pass') || joined.includes('dkim-signature') ? 'pass' : 'fail') : 'unknown',
    dmarc: pick('dmarc'),
    raw,
  }
}

/** Parses a single RFC 5322 message into a normalized structure. */
export function parseEml(raw: string): ParsedEmail {
  const { head, body } = splitHeadBody(raw)
  const headers = parseHeaders(head)
  const state = { text: [] as string[], html: [] as string[], attachments: [] as ParsedAttachment[] }

  const rootPart: Part = { headers, body }
  walkParts(rootPart, state)

  const bodyText = state.text.join('\n\n').trim()
  const bodyHtml = state.html.join('\n\n').trim()
  const from = parseAddressList(headers.from)[0] ?? { name: headers.from ?? 'Unknown sender', address: '' }

  return {
    headers,
    messageIdHeader: (headers['message-id'] ?? '').replace(/^<|>$/g, '').trim(),
    inReplyTo: (headers['in-reply-to'] ?? '').replace(/^<|>$/g, '').trim(),
    references: (headers.references ?? '').replace(/[<>]/g, '').trim(),
    from,
    to: parseAddressList(headers.to),
    cc: parseAddressList(headers.cc),
    bcc: parseAddressList(headers.bcc),
    subject: decodeHeaderValue(headers.subject ?? '').trim() || '(no subject)',
    date: parseDate(headers.date),
    bodyText,
    bodyHtml,
    attachments: state.attachments,
    authentication: parseAuthentication(headers),
    raw,
  }
}

/**
 * Splits an MBOX archive into individual messages. Handles the "From " envelope
 * separator and un-escapes the ">From " quoting that MBOX applies to bodies.
 */
export function splitMbox(content: string): string[] {
  const normalized = content.replace(/\r\n/g, '\n')
  const lines = normalized.split('\n')
  const messages: string[] = []
  let current: string[] = []
  for (const line of lines) {
    if (/^From\s+\S+\s+\w{3}\s+\w{3}\s/.test(line) || /^From\s+\S+@\S+/.test(line)) {
      if (current.length) messages.push(current.join('\n'))
      current = []
      continue
    }
    current.push(line.startsWith('>From ') ? line.slice(1) : line)
  }
  if (current.length) messages.push(current.join('\n'))
  return messages.map((message) => message.trim()).filter(Boolean)
}

export function parseMbox(content: string): ParsedEmail[] {
  return splitMbox(content).map(parseEml)
}
