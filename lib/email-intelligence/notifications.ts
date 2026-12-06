import { and, desc, eq, sql } from 'drizzle-orm'
import { db } from '@/lib/db/index'
import { masterPool } from '@/lib/db/master'
import { emailNotifications, userRightsDirectoryUsers } from '@/lib/db/schema'
import { PRIORITY_LABELS, type PriorityLevel } from './constants'
import { notificationDedupeKey } from './text'

/**
 * Which roles care about which category. Mirrors the specification's role-based
 * notification rules; a rule can add roles on top of this via `notify:<Role>`.
 */
const CATEGORY_ROLE_ROUTING: Record<string, string[]> = {
  CEO: ['CEO', 'Super Admin'],
  Board: ['CEO', 'Super Admin', 'Admin'],
  Investment: ['CEO', 'CFO', 'Super Admin'],
  Management: ['CEO', 'Admin', 'Department Head'],
  Government: ['CEO', 'Legal Manager', 'Super Admin', 'Compliance'],
  Legal: ['Legal Manager', 'CEO'],
  Contracts: ['Legal Manager', 'Admin'],
  Compliance: ['Legal Manager', 'Super Admin', 'Admin'],
  Banking: ['CFO', 'Finance Manager'],
  Finance: ['CFO', 'Finance Manager'],
  Accounting: ['CFO', 'Finance Manager'],
  GST: ['CFO', 'Finance Manager'],
  'Income Tax': ['CFO', 'Finance Manager', 'Legal Manager'],
  Payroll: ['HR Manager', 'CFO'],
  HR: ['HR Manager', 'Admin'],
  Recruitment: ['HR Manager', 'Department Head'],
  Vendor: ['Admin', 'Finance Manager'],
  Supplier: ['Admin', 'Finance Manager'],
  Purchase: ['Admin', 'Finance Manager'],
  Operations: ['Admin', 'Department Head'],
  Customer: ['Department Head', 'Admin'],
  Sales: ['Department Head', 'CEO'],
  Marketing: ['Department Head'],
  Technology: ['IT Administrator'],
  'IT Support': ['IT Administrator'],
  Cybersecurity: ['Super Admin', 'IT Administrator', 'CEO'],
  Suspicious: ['Super Admin', 'IT Administrator'],
  Spam: [],
  Notifications: [],
  Property: ['Admin', 'Legal Manager'],
}

/** System events always go to Super Admin regardless of category. */
const SYSTEM_EVENT_ROLES = ['Super Admin', 'IT Administrator']

export type NotificationCandidate = {
  messageId: string | null
  alertId?: string | null
  priority: PriorityLevel
  type: string
  title: string
  body: string
  category: string
  department: string
  extraRoles?: string[]
  isSystemEvent?: boolean
}

export type ResolvedRecipient = {
  userId: string
  email: string
  name: string
  role: string
  department: string
}

/**
 * Resolves role names to real directory users. Falls back to the workspace owner
 * when the directory has no user for a role, so a P0 alert is never silently
 * dropped because a role happens to be unstaffed.
 */
export async function resolveRecipients(ownerUserId: string, roles: string[]): Promise<ResolvedRecipient[]> {
  if (!roles.length) return []
  const directory = await db.select({
    userId: userRightsDirectoryUsers.userId,
    id: userRightsDirectoryUsers.id,
    email: userRightsDirectoryUsers.email,
    name: userRightsDirectoryUsers.name,
    role: userRightsDirectoryUsers.role,
    department: userRightsDirectoryUsers.department,
    status: userRightsDirectoryUsers.status,
  }).from(userRightsDirectoryUsers).where(eq(userRightsDirectoryUsers.userId, ownerUserId)).limit(500)

  const active = directory.filter((entry) => !entry.status || entry.status.toLowerCase() !== 'disabled')
  const matched: ResolvedRecipient[] = []
  for (const role of roles) {
    const normalized = role.toLowerCase()
    const hits = active.filter((entry) => (entry.role ?? '').toLowerCase().includes(normalized) || normalized.includes((entry.role ?? '').toLowerCase()))
    for (const hit of hits) {
      matched.push({ userId: hit.userId || hit.id, email: hit.email, name: hit.name, role: hit.role ?? role, department: hit.department ?? '' })
    }
  }
  const unique = new Map<string, ResolvedRecipient>()
  for (const recipient of matched) unique.set(recipient.userId || recipient.email, recipient)
  if (unique.size) return [...unique.values()]

  // No directory match: deliver to the workspace owner so the alert is not lost.
  // Logins live in the master database.
  const { rows: [owner] } = await masterPool.query<{ id: string; email: string; name: string }>(
    'SELECT id, email, name FROM "user" WHERE id = $1', [ownerUserId])
  return [{
    userId: ownerUserId,
    email: owner?.email ?? '',
    name: owner?.name ?? 'Workspace owner',
    role: roles[0] ?? 'Admin',
    department: '',
  }]
}

export function rolesForCandidate(candidate: NotificationCandidate): string[] {
  const roles = new Set<string>(candidate.extraRoles ?? [])
  for (const role of CATEGORY_ROLE_ROUTING[candidate.category] ?? []) roles.add(role)
  if (candidate.isSystemEvent) for (const role of SYSTEM_EVENT_ROLES) roles.add(role)
  if (candidate.priority === 'P0') { roles.add('Super Admin'); roles.add('CEO') }
  if (candidate.priority === 'P1') roles.add('Admin')
  // P3 is digest-only: it never produces an immediate per-role alert.
  if (candidate.priority === 'P3') return []
  return [...roles]
}

function withinQuietHours(quietHours: Record<string, unknown>, now = new Date()): boolean {
  const start = typeof quietHours.start === 'string' ? quietHours.start : ''
  const end = typeof quietHours.end === 'string' ? quietHours.end : ''
  const enabled = quietHours.enabled === true
  if (!enabled || !start || !end) return false
  const toMinutes = (value: string) => {
    const match = value.match(/^(\d{1,2}):(\d{2})$/)
    return match ? Number(match[1]) * 60 + Number(match[2]) : -1
  }
  const startMinutes = toMinutes(start)
  const endMinutes = toMinutes(end)
  if (startMinutes < 0 || endMinutes < 0) return false
  const current = now.getHours() * 60 + now.getMinutes()
  return startMinutes <= endMinutes
    ? current >= startMinutes && current < endMinutes
    : current >= startMinutes || current < endMinutes
}

/**
 * Creates notifications for one candidate. Delivery is suppressed (not dropped)
 * during quiet hours for P2/P3, and duplicate suppression is enforced by a
 * unique dedupe key so re-processing a message never re-alerts the same person.
 */
export async function dispatchNotification(input: {
  ownerUserId: string
  candidate: NotificationCandidate
  channels: string[]
  quietHours: Record<string, unknown>
  digestMode: string
  autoNotify: boolean
}): Promise<{ created: number; suppressed: number }> {
  if (!input.autoNotify) return { created: 0, suppressed: 0 }
  const roles = rolesForCandidate(input.candidate)
  if (!roles.length) return { created: 0, suppressed: 0 }

  const recipients = await resolveRecipients(input.ownerUserId, roles)
  if (!recipients.length) return { created: 0, suppressed: 0 }

  const quiet = withinQuietHours(input.quietHours)
  const deferrable = input.candidate.priority === 'P2' || input.candidate.priority === 'P3'
  const digest = input.digestMode !== 'off' && deferrable

  let created = 0
  let suppressed = 0
  for (const recipient of recipients) {
    const dedupeKey = notificationDedupeKey(
      input.candidate.type,
      input.candidate.messageId ?? 'system',
      recipient.userId || recipient.email,
      input.candidate.priority,
    )
    const status = quiet && deferrable ? 'suppressed' : digest ? 'pending' : 'delivered'
    if (status === 'suppressed') suppressed++
    try {
      const [inserted] = await db.insert(emailNotifications).values({
        ownerUserId: input.ownerUserId,
        recipientUserId: recipient.userId || recipient.email,
        messageId: input.candidate.messageId,
        alertId: input.candidate.alertId ?? null,
        priority: input.candidate.priority,
        type: input.candidate.type,
        title: input.candidate.title.slice(0, 300),
        body: input.candidate.body.slice(0, 1200),
        roleTarget: recipient.role,
        channels: input.channels.length ? input.channels : ['in_app'],
        deliveryStatus: status,
        dedupeKey,
        deliveredAt: status === 'delivered' ? new Date() : null,
      }).onConflictDoNothing().returning({ id: emailNotifications.id })
      if (inserted) created++
    } catch (error) {
      console.error('[v0] Notification dispatch failed:', error instanceof Error ? error.message : error)
    }
  }
  return { created, suppressed }
}

/** Raises a system-level alert (sync failure, backup failure, integration error). */
export async function dispatchSystemAlert(input: {
  ownerUserId: string
  type: string
  title: string
  body: string
  priority: PriorityLevel
  channels?: string[]
}): Promise<number> {
  const result = await dispatchNotification({
    ownerUserId: input.ownerUserId,
    candidate: {
      messageId: null, priority: input.priority, type: input.type,
      title: input.title, body: input.body, category: 'Cybersecurity',
      department: 'Technology', isSystemEvent: true,
    },
    channels: input.channels ?? ['in_app'],
    quietHours: {},
    digestMode: 'off',
    autoNotify: true,
  })
  return result.created
}

export async function listNotifications(input: {
  ownerUserId: string
  recipientUserId?: string
  unreadOnly?: boolean
  priority?: PriorityLevel
  limit?: number
}) {
  const limit = Math.min(Math.max(input.limit ?? 50, 1), 200)
  const conditions = [eq(emailNotifications.ownerUserId, input.ownerUserId)]
  if (input.recipientUserId) conditions.push(eq(emailNotifications.recipientUserId, input.recipientUserId))
  if (input.unreadOnly) conditions.push(sql`${emailNotifications.readAt} IS NULL`)
  if (input.priority) conditions.push(eq(emailNotifications.priority, input.priority))
  return db.select().from(emailNotifications)
    .where(and(...conditions))
    .orderBy(desc(emailNotifications.createdAt))
    .limit(limit)
}

export async function markNotification(input: {
  ownerUserId: string
  notificationId: string
  read?: boolean
  acknowledged?: boolean
}): Promise<boolean> {
  const patch: Record<string, unknown> = {}
  if (input.read) patch.readAt = new Date()
  if (input.acknowledged) { patch.acknowledgedAt = new Date(); patch.deliveryStatus = 'delivered' }
  if (!Object.keys(patch).length) return false
  const [updated] = await db.update(emailNotifications).set(patch)
    .where(and(eq(emailNotifications.id, input.notificationId), eq(emailNotifications.ownerUserId, input.ownerUserId)))
    .returning({ id: emailNotifications.id })
  return Boolean(updated)
}

export async function notificationStats(ownerUserId: string) {
  const [row] = await db.select({
    total: sql<number>`count(*)::int`,
    unread: sql<number>`count(*) filter (where read_at is null)::int`,
    p0: sql<number>`count(*) filter (where priority = 'P0')::int`,
    p1: sql<number>`count(*) filter (where priority = 'P1')::int`,
    failed: sql<number>`count(*) filter (where delivery_status = 'failed')::int`,
    suppressed: sql<number>`count(*) filter (where delivery_status = 'suppressed')::int`,
  }).from(emailNotifications).where(eq(emailNotifications.ownerUserId, ownerUserId))
  return row ?? { total: 0, unread: 0, p0: 0, p1: 0, failed: 0, suppressed: 0 }
}

export { PRIORITY_LABELS }
export type { PriorityLevel }
export const NOTIFICATION_TYPES = [
  'critical_email', 'high_priority_email', 'important_customer', 'legal_notice',
  'government_notice', 'finance', 'banking', 'security', 'payment', 'deadline',
  'task', 'follow_up', 'integration_failure', 'backup_failure', 'sync_failure',
] as const

/** Maps a classified message onto a notification type for the alert centre. */
export function notificationTypeOf(input: { category: string; priority: PriorityLevel; securityClassification: string; hasDeadline: boolean }): string {
  if (input.securityClassification === 'critical' || input.securityClassification === 'high_risk') return 'security'
  if (input.category === 'Legal' || input.category === 'Contracts') return 'legal_notice'
  if (input.category === 'Government') return 'government_notice'
  if (input.category === 'Banking') return 'banking'
  if (['Finance', 'GST', 'Income Tax', 'Accounting'].includes(input.category)) return 'finance'
  if (input.hasDeadline) return 'deadline'
  if (input.priority === 'P0') return 'critical_email'
  if (input.priority === 'P1') return 'high_priority_email'
  if (input.category === 'Customer') return 'important_customer'
  return 'follow_up'
}
