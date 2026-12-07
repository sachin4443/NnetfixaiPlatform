import 'server-only'
import { pool } from '@/lib/db/index'
import { currentTenant, oncePerDatabase } from '@/lib/db/tenant-context'

/**
 * In-app notifications of an organisation (spec §10.8 for legal updates, also
 * used for review queues and source failures). Each notification names the
 * rights surface it belongs to: only people who may view that surface see it.
 * Critical and high notifications are also emailed to the organisation
 * administrator when an email server is configured.
 */

export type Severity = 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'INFO'
export const SEVERITIES: Severity[] = ['CRITICAL', 'HIGH', 'MEDIUM', 'INFO']

export type NotificationInput = {
  ownerUserId: string
  surface: string
  severity: Severity
  category: string
  title: string
  body: string
  /** Sidebar menu or GST view to open ("GST intelligence", "Update queue" …). */
  link?: string | null
  /** Record this is about, e.g. "gst.update_queue:<id>": the same event is never notified twice. */
  sourceRef?: string | null
  detail?: Record<string, unknown>
  email?: boolean
}

export type NotificationRow = {
  id: string; severity: Severity; category: string; title: string; body: string; link: string | null; created_at: string; read: boolean; detail: Record<string, unknown> | null
}

const ensured = new Map<string, Promise<void>>()
export function ensureNotificationSchema() {
  return oncePerDatabase(ensured, async () => {
    await pool.query(`CREATE TABLE IF NOT EXISTS app_notifications (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      owner_user_id text NOT NULL,
      surface text NOT NULL,
      severity text NOT NULL CHECK (severity IN ('CRITICAL','HIGH','MEDIUM','INFO')),
      category text NOT NULL,
      title text NOT NULL,
      body text NOT NULL,
      link text,
      source_ref text,
      detail jsonb,
      emailed_at timestamptz,
      created_at timestamptz NOT NULL DEFAULT now()
    )`)
    await pool.query('CREATE INDEX IF NOT EXISTS app_notifications_owner_idx ON app_notifications (owner_user_id, created_at DESC)')
    await pool.query('CREATE UNIQUE INDEX IF NOT EXISTS app_notifications_source_uq ON app_notifications (owner_user_id, source_ref, category) WHERE source_ref IS NOT NULL')
    await pool.query(`CREATE TABLE IF NOT EXISTS app_notification_reads (
      notification_id uuid NOT NULL REFERENCES app_notifications(id) ON DELETE CASCADE,
      user_id text NOT NULL,
      read_at timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY (notification_id, user_id)
    )`)
  })
}

/** Records a notification (never twice for the same record and category). Failures never break the caller. */
export async function notify(input: NotificationInput): Promise<string | null> {
  try {
    await ensureNotificationSchema()
    const { rows } = await pool.query<{ id: string }>(
      `INSERT INTO app_notifications (owner_user_id, surface, severity, category, title, body, link, source_ref, detail)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
       ON CONFLICT (owner_user_id, source_ref, category) WHERE source_ref IS NOT NULL DO NOTHING
       RETURNING id`,
      [input.ownerUserId, input.surface, input.severity, input.category, input.title.slice(0, 300), input.body.slice(0, 4000), input.link ?? null, input.sourceRef ?? null, input.detail ? JSON.stringify(input.detail) : null])
    const id = rows[0]?.id ?? null
    if (id && (input.email ?? (input.severity === 'CRITICAL' || input.severity === 'HIGH'))) await emailAdministrator(id, input)
    return id
  } catch (error) {
    console.error('Notification not recorded:', (error as Error).message.slice(0, 200))
    return null
  }
}

async function emailAdministrator(id: string, input: NotificationInput) {
  const tenant = currentTenant()
  const to = tenant?.ownerEmail
  if (!to) return
  try {
    const { sendEmail } = await import('@/lib/saas/mailer')
    const result = await sendEmail({
      organizationId: tenant?.organizationId ?? null,
      to,
      subject: `[${input.severity}] ${input.title}`.slice(0, 250),
      text: `${input.body}\n\nOpen the portal → ${(input.link ?? 'Notifications').replace('|', ' → ')} to review it.\n\nThis is an automatic notification from the GST Intelligence engine.`,
    })
    if (result.ok) await pool.query('UPDATE app_notifications SET emailed_at = now() WHERE id = $1', [id])
  } catch (error) {
    console.error('Notification email not sent:', (error as Error).message.slice(0, 200))
  }
}

/** Latest notifications a person may see, with their read state. */
export async function listNotifications(ownerUserId: string, userId: string, canView: (surface: string) => boolean, limit = 30) {
  await ensureNotificationSchema()
  const { rows: surfaces } = await pool.query<{ surface: string }>('SELECT DISTINCT surface FROM app_notifications WHERE owner_user_id = $1', [ownerUserId])
  const allowed = surfaces.map((row) => row.surface).filter(canView)
  if (!allowed.length) return { notifications: [] as NotificationRow[], unread: 0 }
  const { rows } = await pool.query<NotificationRow>(
    `SELECT n.id, n.severity, n.category, n.title, n.body, n.link, n.created_at, n.detail, (r.user_id IS NOT NULL) AS read
     FROM app_notifications n LEFT JOIN app_notification_reads r ON r.notification_id = n.id AND r.user_id = $2
     WHERE n.owner_user_id = $1 AND n.surface = ANY($3::text[])
     ORDER BY n.created_at DESC LIMIT $4`, [ownerUserId, userId, allowed, limit])
  const { rows: count } = await pool.query<{ unread: number }>(
    `SELECT count(*)::int AS unread FROM app_notifications n
     WHERE n.owner_user_id = $1 AND n.surface = ANY($3::text[]) AND n.created_at > now() - interval '90 days'
       AND NOT EXISTS (SELECT 1 FROM app_notification_reads r WHERE r.notification_id = n.id AND r.user_id = $2)`, [ownerUserId, userId, allowed])
  return { notifications: rows, unread: count[0]?.unread ?? 0 }
}

export async function markRead(ownerUserId: string, userId: string, ids: string[] | 'all') {
  await ensureNotificationSchema()
  if (ids === 'all') {
    await pool.query(`INSERT INTO app_notification_reads (notification_id, user_id)
                      SELECT id, $2 FROM app_notifications WHERE owner_user_id = $1 ON CONFLICT DO NOTHING`, [ownerUserId, userId])
    return
  }
  const valid = ids.filter((id) => /^[0-9a-f-]{36}$/i.test(id)).slice(0, 200)
  if (!valid.length) return
  await pool.query(`INSERT INTO app_notification_reads (notification_id, user_id)
                    SELECT id, $2 FROM app_notifications WHERE owner_user_id = $1 AND id = ANY($3::uuid[]) ON CONFLICT DO NOTHING`, [ownerUserId, userId, valid])
}
