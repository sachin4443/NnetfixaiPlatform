/**
 * Shared contracts for the Email Intelligence 360 UI.
 *
 * These mirror the `/api/email-intelligence/*` route responses exactly. Keeping
 * them in one module means a backend shape change surfaces as a type error at
 * every consumer instead of a silent `undefined` in the interface.
 */

export type EmailMessage = {
  id: string
  accountId: string | null
  companyId: string | null
  threadUuid: string | null
  sender: string
  senderName: string | null
  senderDomain: string | null
  subject: string
  preview: string
  receivedAt: string
  isRead: boolean
  isStarred: boolean
  category: string
  secondaryCategory: string | null
  department: string
  priority: string
  folder: string
  labels: string[]
  securityStatus: string
  securityRiskScore: number
  hasAttachments: boolean
  attachmentCount: number
  aiStatus: string
  needsReview: boolean
  source: string
  direction: string
  legalHold: boolean
  companyName: string | null
}

export type MessageDetail = EmailMessage & {
  bodyText: string
  bodyHtml: string | null
  recipients: unknown
  cc: unknown
  bcc: unknown
  messageIdHeader: string | null
  inReplyTo: string | null
  references: string | null
  confidentiality: string
  sentiment: string | null
  intent: string | null
  summary: string | null
  actionRequired: boolean
  deadline: string | null
  extractedEntities: unknown
  rawEml: string | null
  quarantined: boolean
  isDeleted: boolean
  createdAt: string
  updatedAt: string
}

export type MailboxAccount = {
  id: string
  provider: string
  emailAddress: string
  displayName: string
  permissionMode: string
  authMode: string
  connectionStatus: string
  syncStatus: string
  lastSyncedAt: string | null
  imapHost: string | null
  imapPort: number | null
  imapSecure: boolean
  smtpHost: string | null
  smtpPort: number | null
  smtpSecure: boolean
  username: string | null
  isActive: boolean
  syncFrequencyMinutes: number
  syncFolders: string[]
  totalMessages: number
  unreadMessages: number
  aiProcessed: number
  pendingProcessing: number
  securityAlerts: number
  syncError: string | null
  lastErrorAt: string | null
  disconnectedAt: string | null
  isDefault: boolean
  lastTestedAt: string | null
  diagnostics: Partial<MailboxDiagnostics>
  createdAt: string
  updatedAt: string
}

export type DiagnosticCheck = { status: 'pass' | 'fail' | 'skipped'; detail: string; latencyMs?: number }

export type MailboxDiagnostics = {
  checkedAt: string
  checks: Record<'credential' | 'imap' | 'smtp', DiagnosticCheck>
  folders: string[]
}

export type SecurityAlert = {
  id: string
  messageId: string | null
  accountId: string | null
  severity: string
  classification: string | null
  riskScore: number
  threatTypes: string[]
  findings: unknown
  explanation: string | null
  suspiciousUrls: unknown
  attachmentRisk: unknown
  authentication: unknown
  status: string
  resolvedBy: string | null
  resolvedAt: string | null
  resolutionNote: string | null
  createdAt: string
  subject: string | null
  sender: string | null
  senderName: string | null
  senderDomain: string | null
  receivedAt: string | null
  category: string | null
  department: string | null
  folder: string | null
  priority: string | null
  companyId: string | null
}

export type RiskyAttachment = {
  id: string
  messageId: string
  filename: string
  mimeType: string | null
  sizeBytes: number
  sha256: string | null
  typeFamily: string | null
  riskLevel: string
  riskReasons: unknown
  scanStatus: string
  isArchive: boolean
  isPasswordProtected: boolean
  subject: string | null
  sender: string | null
  receivedAt: string | null
}

export type ActionItem = {
  id: string
  messageId: string | null
  threadUuid: string | null
  companyId: string | null
  title: string
  description: string | null
  assignedTo: string | null
  department: string
  dueAt: string | null
  priority: string
  status: string
  origin: string
  completedAt: string | null
  createdAt: string
  subject: string | null
  sender: string | null
}

export type AutomationRule = {
  id: string
  name: string
  description: string | null
  ruleType: string
  matchField: string
  matchOperator: string
  matchValues: string[]
  actions: string[]
  targetDepartment: string | null
  targetCategory: string | null
  targetPriority: string | null
  enabled: boolean
  priorityOrder: number
  scope: string
  matchCount: number
  lastTriggeredAt: string | null
  createdAt: string
  updatedAt: string
}

export type Notification = {
  id: string
  messageId: string | null
  alertId: string | null
  priority: string
  type: string
  title: string
  body: string
  roleTarget: string | null
  channels: string[]
  deliveryStatus: string
  lastError: string | null
  retryCount: number
  deliveredAt: string | null
  readAt: string | null
  acknowledgedAt: string | null
  createdAt: string
  subject: string | null
  sender: string | null
  senderName: string | null
  receivedAt: string | null
  category: string | null
}

export type CompanyRow = {
  id: string
  legalName: string
  tradeName: string | null
  companyCode: string | null
  website: string | null
  email: string | null
  gstin: string | null
  pan: string | null
  cin: string | null
  groupCode: string | null
  volume: { total: number; unread: number; p0: number; p1: number; risky: number; lastReceivedAt: string | null }
}

export type AttachmentRow = {
  id: string
  messageId: string
  accountId: string | null
  companyId: string | null
  filename: string
  mimeType: string | null
  sizeBytes: number
  sha256: string | null
  blobPathname: string | null
  typeFamily: string | null
  documentType: string | null
  pageCount: number | null
  hasExtractedText: boolean
  extractedTextLength: number
  ocrStatus: string
  scanStatus: string
  riskLevel: string
  riskReasons: unknown
  isArchive: boolean
  isPasswordProtected: boolean
  processingStatus: string
  createdAt: string
  subject: string | null
  sender: string | null
  senderName: string | null
  receivedAt: string | null
  category: string | null
  department: string | null
}

export type AuditEntry = {
  id: string
  action: string
  entityType: string
  entityId: string | null
  actorEmail: string | null
  actorRole: string | null
  summary: string
  ipAddress: string | null
  createdAt: string
}

export type BackupJob = {
  id: string
  jobType: string
  status: string
  label: string
  source: string | null
  blobPathname: string | null
  sizeBytes: number
  recordCount: number
  checksum: string | null
  encryption: string
  verifiedAt: string | null
  retentionExpiresAt: string | null
  completedAt: string | null
  createdAt: string
}

export type KnowledgeChunk = {
  id: string
  messageId: string
  sectionLabel: string
  chunkText: string
  hasEmbedding: boolean
  subject?: string | null
}

export type ThreadRow = {
  id: string
  threadUuid: string
  subject: string
  messageCount: number
  participantCount: number
  lastActivityAt: string | null
  priority: string
  category: string
}

export type Citation = { index: number; messageId: string; subject: string; quote: string }

export type AskSource = {
  messageId: string
  subject: string
  sender: string
  senderName: string | null
  receivedAt: string
  category: string
  department: string
  companyId: string | null
  sectionLabel: string
  score: number
}

/** SWR fetcher that surfaces the API's own error message rather than a generic one. */
export async function apiFetch<T>(url: string): Promise<T> {
  const response = await fetch(url)
  const payload = await response.json().catch(() => null)
  if (!response.ok) {
    throw new Error((payload as { error?: string } | null)?.error ?? `Request failed with status ${response.status}`)
  }
  return payload as T
}

/** POST/PATCH/DELETE helper returning `{ ok, data, error }` so callers can branch. */
export async function apiSend<T>(url: string, method: string, body?: unknown): Promise<{ ok: boolean; data: T | null; error: string | null }> {
  try {
    const response = await fetch(url, {
      method,
      headers: body === undefined ? undefined : { 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    const payload = await response.json().catch(() => null)
    if (!response.ok) {
      return { ok: false, data: null, error: (payload as { error?: string } | null)?.error ?? `Request failed with status ${response.status}` }
    }
    return { ok: true, data: payload as T, error: null }
  } catch (error) {
    return { ok: false, data: null, error: error instanceof Error ? error.message : 'Network error' }
  }
}

export function buildQuery(params: Record<string, string | number | boolean | null | undefined>): string {
  const search = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) {
    if (value === null || value === undefined || value === '' || value === false) continue
    search.set(key, String(value))
  }
  const encoded = search.toString()
  return encoded ? `?${encoded}` : ''
}

/** Normalises the untyped `recipients` jsonb column into plain addresses. */
export function recipientAddresses(recipients: unknown): string[] {
  if (!Array.isArray(recipients)) return []
  const addresses: string[] = []
  for (const entry of recipients) {
    if (typeof entry === 'string' && entry.trim()) addresses.push(entry.trim())
    else if (entry && typeof entry === 'object') {
      const value = (entry as { address?: unknown }).address
      if (typeof value === 'string' && value.trim()) addresses.push(value.trim())
    }
  }
  return [...new Set(addresses)]
}

export function formatBytes(bytes: number): string {
  if (!bytes || bytes < 0) return '0 B'
  const units = ['B', 'KB', 'MB', 'GB']
  const exponent = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1)
  const value = bytes / 1024 ** exponent
  return `${value >= 10 || exponent === 0 ? Math.round(value) : value.toFixed(1)} ${units[exponent]}`
}

export function formatDateTime(value: string | null | undefined): string {
  if (!value) return '—'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return '—'
  return date.toLocaleString(undefined, { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })
}

export function formatRelative(value: string | null | undefined): string {
  if (!value) return '—'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return '—'
  const seconds = Math.round((date.getTime() - Date.now()) / 1000)
  const formatter = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' })
  const steps: [number, Intl.RelativeTimeFormatUnit][] = [
    [60, 'second'], [3600, 'minute'], [86_400, 'hour'], [604_800, 'day'], [2_592_000, 'week'], [31_536_000, 'month'],
  ]
  for (let index = steps.length - 1; index >= 0; index--) {
    const [threshold, unit] = steps[index]!
    if (Math.abs(seconds) >= threshold || index === 0) {
      return formatter.format(Math.round(seconds / threshold), unit)
    }
  }
  return formatter.format(seconds, 'second')
}

export function titleCase(value: string): string {
  return value.replaceAll('_', ' ').replace(/\b\w/g, (character) => character.toUpperCase())
}
