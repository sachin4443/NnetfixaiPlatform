import {
  ARCHIVE_EXTENSIONS, DANGEROUS_EXTENSIONS, FREE_MAIL_DOMAINS, HIGH_RISK_TLDS,
  MACRO_EXTENSIONS, PHISHING_PHRASES, URL_SHORTENERS,
} from './constants'
import { domainOf, lookalikeScore } from './text'
import type { ParsedAttachment, ParsedEmail, SecurityFinding, SecurityScanResult } from './types'

const URL_PATTERN = /\bhttps?:\/\/[^\s<>"')\]]+/gi

export function extensionOf(filename: string): string {
  const parts = filename.toLowerCase().split('.')
  return parts.length > 1 ? parts[parts.length - 1]! : ''
}

export function typeFamilyOf(filename: string, mimeType: string): string {
  const ext = extensionOf(filename)
  if (DANGEROUS_EXTENSIONS.includes(ext as never)) return 'executable'
  if (MACRO_EXTENSIONS.includes(ext as never)) return 'macro_document'
  if (ARCHIVE_EXTENSIONS.includes(ext as never)) return 'archive'
  if (['pdf'].includes(ext) || mimeType === 'application/pdf') return 'pdf'
  if (['doc', 'docx', 'odt', 'rtf'].includes(ext)) return 'word'
  if (['xls', 'xlsx', 'csv', 'ods'].includes(ext)) return 'spreadsheet'
  if (['ppt', 'pptx'].includes(ext)) return 'presentation'
  if (['png', 'jpg', 'jpeg', 'gif', 'bmp', 'tiff', 'webp', 'heic'].includes(ext) || mimeType.startsWith('image/')) return 'image'
  if (['txt', 'md', 'ics'].includes(ext) || mimeType.startsWith('text/')) return 'text'
  return 'other'
}

/**
 * Attachment risk is decided by file type, signature plausibility and container
 * shape. It never declares an attachment safe on its own — a clean result here
 * means "no static indicator found", not "verified benign".
 */
export function scanAttachment(attachment: { filename: string; mimeType: string; sizeBytes: number; contentBase64?: string }): {
  riskLevel: 'none' | 'low' | 'medium' | 'high' | 'critical'
  reasons: string[]
  isArchive: boolean
  isPasswordProtected: boolean
  typeFamily: string
} {
  const reasons: string[] = []
  const ext = extensionOf(attachment.filename)
  const family = typeFamilyOf(attachment.filename, attachment.mimeType)
  const isArchive = ARCHIVE_EXTENSIONS.includes(ext as never)
  let score = 0

  if (DANGEROUS_EXTENSIONS.includes(ext as never)) {
    reasons.push(`Executable or script file type (.${ext}) — must never be opened automatically.`)
    score += 60
  }
  if (MACRO_EXTENSIONS.includes(ext as never)) {
    reasons.push(`Macro-enabled Office document (.${ext}) can carry VBA payloads.`)
    score += 40
  }
  if (isArchive) {
    reasons.push('Archive container hides its contents from content inspection.')
    score += 20
  }

  // Double extension such as "invoice.pdf.exe" is a classic disguise.
  const dots = attachment.filename.split('.').filter(Boolean)
  if (dots.length > 2) {
    const inner = dots.slice(1, -1).join('.').toLowerCase()
    if (['pdf', 'doc', 'docx', 'xls', 'xlsx', 'jpg', 'png', 'txt'].includes(inner)) {
      reasons.push(`Double extension "${attachment.filename}" disguises the real file type.`)
      score += 45
    }
  }

  const declared = attachment.mimeType.toLowerCase()
  if (declared && !declared.includes('octet-stream')) {
    const expected = family === 'pdf' ? 'pdf' : family === 'image' ? 'image/' : family === 'word' ? 'word' : ''
    if (expected && !declared.includes(expected)) {
      reasons.push(`Declared MIME type "${declared}" does not match the .${ext} extension.`)
      score += 25
    }
  }

  let isPasswordProtected = false
  if (attachment.contentBase64) {
    const head = Buffer.from(attachment.contentBase64.slice(0, 32), 'base64')
    const magic = head.toString('latin1')
    if (ext === 'pdf' && !magic.startsWith('%PDF')) {
      reasons.push('File signature does not match a PDF header.')
      score += 35
    }
    if (ext === 'zip' && !magic.startsWith('PK')) {
      reasons.push('File signature does not match a ZIP header.')
      score += 30
    }
    if (isArchive && /Standard|WinZip|Encrypt/i.test(magic)) {
      isPasswordProtected = true
      reasons.push('Archive appears password protected and cannot be inspected.')
      score += 30
    }
    if (ext === 'pdf' && /\/Encrypt/i.test(Buffer.from(attachment.contentBase64.slice(0, 4000), 'base64').toString('latin1'))) {
      isPasswordProtected = true
      reasons.push('PDF is encrypted; content cannot be verified before opening.')
      score += 25
    }
  }

  if (attachment.sizeBytes === 0) {
    reasons.push('Zero-byte attachment, often used to bypass size-based filters.')
    score += 10
  }
  if (attachment.sizeBytes > 20 * 1024 * 1024) {
    reasons.push('Unusually large attachment for business correspondence.')
    score += 5
  }

  const riskLevel = score >= 60 ? 'critical' : score >= 40 ? 'high' : score >= 20 ? 'medium' : score > 0 ? 'low' : 'none'
  return { riskLevel, reasons, isArchive, isPasswordProtected, typeFamily: family }
}

function analyzeUrls(text: string, senderDomain: string, knownDomains: string[]) {
  const found = new Map<string, string[]>()
  for (const match of text.match(URL_PATTERN) ?? []) {
    const url = match.replace(/[.,;)]+$/, '')
    const reasons: string[] = []
    let host = ''
    try { host = new URL(url).hostname.toLowerCase() } catch { reasons.push('Malformed URL'); }

    if (host) {
      if (URL_SHORTENERS.some((s) => host === s || host.endsWith(`.${s}`))) {
        reasons.push('URL shortener hides the real destination.')
      }
      if (HIGH_RISK_TLDS.some((tld) => host.endsWith(tld))) {
        reasons.push(`Domain uses a high-abuse TLD (${host.slice(host.lastIndexOf('.'))}).`)
      }
      if (/@/.test(url.split(host)[1] ?? '')) reasons.push('URL contains an @ character, which can redirect to another host.')
      if (/^\d+\.\d+\.\d+\.\d+$/.test(host)) reasons.push('Link points at a bare IP address instead of a domain.')
      const labels = host.split('.')
      if (labels.length > 4) reasons.push('Excessively deep subdomain chain, common in phishing infrastructure.')
      if (host.includes(senderDomain) && host !== senderDomain && !host.endsWith(`.${senderDomain}`)) {
        reasons.push(`Sender domain appears inside a different host (${host}).`)
      }
      for (const known of knownDomains) {
        if (known && host !== known && !host.endsWith(`.${known}`)) {
          const score = lookalikeScore(host.replace(/^www\./, ''), known)
          if (score > 0.82) reasons.push(`Lookalike of trusted domain ${known} (similarity ${(score * 100).toFixed(0)}%).`)
        }
      }
      if (/(?:login|signin|verify|secure|account|update|confirm|password|banking)/i.test(url) && /(?!^)\./.test(host)) {
        if (FREE_MAIL_DOMAINS.some((d) => host.endsWith(d))) reasons.push('Credential-style page hosted on a free mail domain.')
      }
    }
    if (reasons.length) found.set(url, reasons)
  }
  return [...found.entries()].map(([url, reasons]) => ({ url, reasons }))
}

/**
 * Static threat analysis over headers, body and attachments. Produces a weighted
 * risk score, an explicit finding list and a human-readable explanation so a
 * reviewer can see WHY a message was flagged rather than trusting a black box.
 */
export function scanEmail(input: {
  email: ParsedEmail
  bodyText: string
  knownInternalDomains: string[]
  knownCustomerDomains: string[]
  blockedSenders: string[]
  allowedSenders: string[]
}): SecurityScanResult {
  const { email, bodyText } = input
  const findings: SecurityFinding[] = []
  const threatTypes = new Set<string>()
  const senderAddress = email.from.address.toLowerCase()
  const senderDomain = domainOf(senderAddress)
  const senderName = email.from.name.toLowerCase()
  const haystack = `${email.subject}\n${bodyText}`.toLowerCase()
  const add = (code: string, detail: string, weight: number, threat?: string) => {
    findings.push({ code, detail, weight })
    if (threat) threatTypes.add(threat)
  }

  if (input.allowedSenders.some((s) => s.toLowerCase() === senderAddress || s.toLowerCase() === senderDomain)) {
    return {
      classification: 'safe', riskScore: 0, threatTypes: [], findings: [],
      explanation: `Sender ${senderAddress} is on the organization allowlist. Static checks were skipped by policy.`,
      suspiciousUrls: [], attachmentRisk: 'none',
      authentication: { spf: email.authentication.spf, dkim: email.authentication.dkim, dmarc: email.authentication.dmarc },
    }
  }

  if (input.blockedSenders.some((s) => s.toLowerCase() === senderAddress || s.toLowerCase() === senderDomain)) {
    add('blocked_sender', `Sender ${senderAddress} is on the organization blocklist.`, 100, 'blocked_sender')
  }

  // --- authentication -------------------------------------------------------
  const spf = email.authentication.spf.toLowerCase()
  const dkim = email.authentication.dkim.toLowerCase()
  const dmarc = email.authentication.dmarc.toLowerCase()
  if (spf && spf !== 'unknown' && spf !== 'pass') add('spf_fail', `SPF result "${spf}" — the sending server is not authorized for ${senderDomain}.`, 25, 'sender_spoofing')
  if (dkim && dkim !== 'unknown' && dkim !== 'pass') add('dkim_fail', `DKIM result "${dkim}" — the message signature did not verify.`, 25, 'sender_spoofing')
  if (dmarc && dmarc !== 'unknown' && dmarc !== 'pass') add('dmarc_fail', `DMARC result "${dmarc}" for ${senderDomain}.`, 20, 'sender_spoofing')
  if (spf === 'unknown' && dkim === 'unknown') {
    add('auth_unavailable', 'No SPF/DKIM/DMARC results were present in the headers, so sender authenticity could not be verified.', 8)
  }

  // --- display name and domain spoofing -------------------------------------
  const trusted = [...input.knownInternalDomains, ...input.knownCustomerDomains].filter(Boolean)
  if (senderName && senderDomain && FREE_MAIL_DOMAINS.includes(senderDomain as never)) {
    const impersonated = trusted.find((d) => senderName.includes(d.split('.')[0] ?? ''))
    if (impersonated) add('display_name_spoofing', `Display name "${email.from.name}" references ${impersonated} but the message was sent from the free-mail domain ${senderDomain}.`, 40, 'impersonation')
  }
  for (const known of trusted) {
    if (!known || senderDomain === known) continue
    const score = lookalikeScore(senderDomain, known)
    if (score > 0.82) {
      add('lookalike_domain', `Sender domain ${senderDomain} closely resembles the trusted domain ${known} (similarity ${(score * 100).toFixed(0)}%).`, 45, 'impersonation')
      break
    }
  }
  if (input.knownInternalDomains.includes(senderDomain) && spf !== 'pass' && spf !== 'unknown') {
    add('internal_domain_spoof', `Message claims to be from your own domain ${senderDomain} but failed SPF.`, 50, 'bec')
  }

  // --- header anomalies -----------------------------------------------------
  const received = (email.headers['received'] ?? '').split(/,\s*(?=[A-Za-z])/).length
  if (received > 8) add('hop_anomaly', `Message traversed ${received} mail hops, which is unusual for direct business mail.`, 8, 'header_anomaly')
  if (email.headers['x-mailer'] && /bulk|mass|campaign|mailer v\d/i.test(email.headers['x-mailer'])) {
    add('bulk_mailer', `Bulk mailer signature detected: ${email.headers['x-mailer']}.`, 6, 'bulk')
  }
  if (!email.messageIdHeader) add('missing_message_id', 'Message has no Message-ID header, which legitimate mail servers always set.', 12, 'header_anomaly')
  if (email.bcc.length) add('bcc_present', `Message was sent with ${email.bcc.length} BCC recipient(s); BCC is rarely used in legitimate business mail.`, 10, 'header_anomaly')
  if (email.to.length === 0 && email.cc.length === 0) add('no_recipient', 'Message has no visible recipient header.', 10, 'header_anomaly')
  if (email.headers['reply-to'] && domainOf(parseReplyTo(email.headers['reply-to'])) !== senderDomain) {
    add('reply_to_mismatch', `Replies are redirected to ${parseReplyTo(email.headers['reply-to'])}, a different domain from the sender ${senderDomain}.`, 35, 'bec')
  }

  // --- phishing language ----------------------------------------------------
  const matchedPhrases = PHISHING_PHRASES.filter((phrase) => haystack.includes(phrase))
  if (matchedPhrases.length) {
    add('phishing_language', `Credential-harvesting language detected: ${matchedPhrases.slice(0, 4).map((p) => `"${p}"`).join(', ')}.`, Math.min(15 + matchedPhrases.length * 8, 45), 'phishing')
  }
  if (/(?:urgent|immediate).{0,40}(?:payment|transfer|wire)/i.test(haystack) && /(?:change|update|new).{0,30}(?:bank|account|beneficiary|iban)/i.test(haystack)) {
    add('payment_diversion', 'Message combines payment urgency with a request to change bank or beneficiary details — a business email compromise pattern.', 55, 'payment_diversion')
  }
  if (/(?:invoice|payment).{0,60}(?:attached|enclosed)/i.test(haystack) && email.attachments.some((a) => DANGEROUS_EXTENSIONS.includes(extensionOf(a.filename) as never))) {
    add('fraudulent_invoice', 'Invoice-themed message carrying an executable attachment.', 55, 'fraudulent_invoice')
  }
  if (/(?:password|credentials|otp|one[- ]time)/i.test(haystack) && /(?:share|send|provide|reply with|confirm)/i.test(haystack)) {
    add('credential_harvest', 'Message asks the recipient to disclose credentials or a one-time password.', 50, 'credential_harvesting')
  }

  // --- links ----------------------------------------------------------------
  const suspiciousUrls = analyzeUrls(`${email.subject} ${bodyText} ${email.bodyHtml}`, senderDomain, trusted)
  if (suspiciousUrls.length) {
    add('suspicious_links', `${suspiciousUrls.length} link(s) matched phishing indicators: ${suspiciousUrls.slice(0, 3).map((u) => u.reasons[0]).filter(Boolean).join('; ')}.`, Math.min(15 + suspiciousUrls.length * 10, 45), 'phishing')
  }

  // --- attachments ----------------------------------------------------------
  let attachmentRisk: SecurityScanResult['attachmentRisk'] = 'none'
  const attachmentReasons: string[] = []
  const rank = { none: 0, low: 1, medium: 2, high: 3, critical: 4 }
  for (const attachment of email.attachments) {
    const result = scanAttachment(attachment)
    if (result.reasons.length) attachmentReasons.push(`${attachment.filename}: ${result.reasons.join(' ')}`)
    if (rank[result.riskLevel] > rank[attachmentRisk]) attachmentRisk = result.riskLevel
  }
  if (attachmentReasons.length) {
    add('attachment_risk', attachmentReasons.slice(0, 4).join(' | '), attachmentRisk === 'critical' ? 55 : attachmentRisk === 'high' ? 40 : attachmentRisk === 'medium' ? 22 : 8, 'malware')
  }

  // --- spam signals ---------------------------------------------------------
  if (/(?:unsubscribe|manage preferences|view in browser)/i.test(haystack) && email.attachments.length === 0) {
    add('bulk_marketing', 'Message carries commercial bulk-mail markers.', 5, 'bulk')
  }

  const riskScore = Math.min(100, findings.reduce((sum, f) => sum + f.weight, 0))
  const classification = riskScore >= 75 ? 'critical' : riskScore >= 50 ? 'high_risk' : riskScore >= 25 ? 'suspicious' : riskScore > 0 ? 'informational' : 'safe'

  const explanation = findings.length === 0
    ? 'No static threat indicators were found. Sender authentication, links, language patterns and attachment types were all checked. This is not a guarantee that the message is benign.'
    : `${findings.length} indicator(s) contributed to a risk score of ${riskScore}/100. ${findings.slice(0, 3).map((f) => f.detail).join(' ')}`

  return {
    classification,
    riskScore,
    threatTypes: [...threatTypes],
    findings,
    explanation,
    suspiciousUrls,
    attachmentRisk,
    authentication: { spf: email.authentication.spf, dkim: email.authentication.dkim, dmarc: email.authentication.dmarc },
  }
}

function parseReplyTo(value: string): string {
  const match = value.match(/<([^>]+)>/) ?? value.match(/([^,\s]+@[^,\s]+)/)
  return (match?.[1] ?? value).toLowerCase().trim()
}

/** Maps a scan result onto the message-level security_status vocabulary. */
export function securityStatusOf(result: SecurityScanResult, quarantined: boolean): string {
  if (quarantined) return 'quarantined'
  if (result.classification === 'critical' || result.classification === 'high_risk') return 'high_risk'
  if (result.classification === 'suspicious') return 'suspicious'
  if (result.classification === 'informational') return 'informational'
  return 'scanned_safe'
}

export function attachmentRiskOf(attachments: ParsedAttachment[]): string {
  let worst: SecurityScanResult['attachmentRisk'] = 'none'
  const rank = { none: 0, low: 1, medium: 2, high: 3, critical: 4 }
  for (const attachment of attachments) {
    const result = scanAttachment(attachment)
    if (rank[result.riskLevel] > rank[worst]) worst = result.riskLevel
  }
  return worst
}
