import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto'
import nodemailer from 'nodemailer'
import { z } from 'zod'
import { masterPool } from '@/lib/db/master'
import { ensureMasterSchema } from '@/lib/saas/master-schema'

/**
 * Outgoing email (SMTP). Three levels of settings:
 *  - platform (master database): set by the Root Administrator, used by every
 *    organisation that has none of its own, and for platform mails;
 *  - organization (master database): an organisation's own server, set by its
 *    administrator (or by the Root Administrator for it);
 *  - company (organisation database, lib/saas/company-mailer.ts): one company of
 *    the organisation sending from its own address. A mail sent with a companyId
 *    uses that company's sender, else the organisation's, else the platform's.
 * The password is encrypted with AES-256-GCM (key derived from
 * BETTER_AUTH_SECRET) and is never returned by any API or written to a log.
 */

export type SmtpScope = { scope: 'platform' } | { scope: 'organization'; organizationId: string }

export const smtpInputSchema = z.object({
  host: z.string().trim().min(1).max(255).regex(/^[A-Za-z0-9.-]+$/, 'Host name only (no scheme or path).'),
  port: z.coerce.number().int().min(1).max(65535),
  security: z.enum(['none', 'starttls', 'ssl']),
  username: z.string().trim().max(255).optional().default(''),
  /** Empty = keep the saved password. */
  password: z.string().max(512).optional().default(''),
  fromName: z.string().trim().min(1).max(200),
  fromEmail: z.string().trim().email().max(254),
  replyTo: z.union([z.literal(''), z.string().trim().email().max(254)]).optional().default(''),
  enabled: z.boolean().optional().default(true),
})
export type SmtpInput = z.infer<typeof smtpInputSchema>

export type SmtpPublic = {
  scope: 'platform' | 'organization'
  host: string
  port: number
  security: 'none' | 'starttls' | 'ssl'
  username: string
  passwordSet: boolean
  fromName: string
  fromEmail: string
  replyTo: string
  enabled: boolean
  lastTestAt: string | null
  lastTestOk: boolean | null
  lastTestError: string | null
  updatedBy: string | null
  updatedAt: string
}

function key(): Buffer {
  const secret = process.env.BETTER_AUTH_SECRET
  if (!secret || secret.length < 16) throw new Error('BETTER_AUTH_SECRET is not set; cannot store SMTP passwords securely.')
  return createHash('sha256').update(`smtp-settings:${secret}`).digest()
}

export function encryptSecret(plain: string): string {
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', key(), iv)
  const data = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()])
  return ['v1', iv.toString('base64'), cipher.getAuthTag().toString('base64'), data.toString('base64')].join(':')
}

export function decryptSecret(sealed: string): string {
  const [version, iv, tag, data] = sealed.split(':')
  if (version !== 'v1' || !iv || !tag || !data) throw new Error('Unreadable stored secret.')
  const decipher = createDecipheriv('aes-256-gcm', key(), Buffer.from(iv, 'base64'))
  decipher.setAuthTag(Buffer.from(tag, 'base64'))
  return Buffer.concat([decipher.update(Buffer.from(data, 'base64')), decipher.final()]).toString('utf8')
}

type Row = {
  id: string; scope: 'platform' | 'organization'; host: string; port: number; security: 'none' | 'starttls' | 'ssl'
  username: string | null; password_enc: string | null; from_name: string; from_email: string; reply_to: string | null
  enabled: boolean; last_test_at: Date | null; last_test_ok: boolean | null; last_test_error: string | null; updated_by: string | null; updated_at: Date
}

async function loadRow(target: SmtpScope): Promise<Row | null> {
  const { rows } = target.scope === 'platform'
    ? await masterPool.query<Row>(`SELECT * FROM smtp_settings WHERE scope = 'platform'`)
    : await masterPool.query<Row>(`SELECT * FROM smtp_settings WHERE organization_id = $1`, [target.organizationId])
  return rows[0] ?? null
}

function toPublic(row: Row): SmtpPublic {
  return {
    scope: row.scope, host: row.host, port: row.port, security: row.security, username: row.username ?? '',
    passwordSet: Boolean(row.password_enc), fromName: row.from_name, fromEmail: row.from_email, replyTo: row.reply_to ?? '',
    enabled: row.enabled, lastTestAt: row.last_test_at?.toISOString() ?? null, lastTestOk: row.last_test_ok,
    lastTestError: row.last_test_error, updatedBy: row.updated_by, updatedAt: row.updated_at.toISOString(),
  }
}

export async function getSmtpSettings(target: SmtpScope): Promise<SmtpPublic | null> {
  const row = await loadRow(target)
  return row ? toPublic(row) : null
}

export async function saveSmtpSettings(target: SmtpScope, input: SmtpInput, actorEmail: string): Promise<SmtpPublic> {
  const existing = await loadRow(target)
  const passwordEnc = input.password ? encryptSecret(input.password) : existing?.password_enc ?? null
  const organizationId = target.scope === 'organization' ? target.organizationId : null
  const values = [target.scope, organizationId, input.host, input.port, input.security, input.username || null, passwordEnc,
    input.fromName, input.fromEmail, input.replyTo || null, input.enabled, actorEmail]
  if (existing) {
    await masterPool.query(
      `UPDATE smtp_settings SET host = $3, port = $4, security = $5, username = $6, password_enc = $7, from_name = $8, from_email = $9,
       reply_to = $10, enabled = $11, updated_by = $12, updated_at = now(), last_test_at = NULL, last_test_ok = NULL, last_test_error = NULL
       WHERE id = $13 AND scope = $1::text AND organization_id IS NOT DISTINCT FROM $2::uuid`, [...values, existing.id])
  } else {
    await masterPool.query(
      `INSERT INTO smtp_settings (scope, organization_id, host, port, security, username, password_enc, from_name, from_email, reply_to, enabled, updated_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`, values)
  }
  return (await getSmtpSettings(target))!
}

export async function deleteSmtpSettings(target: SmtpScope) {
  if (target.scope === 'platform') await masterPool.query(`DELETE FROM smtp_settings WHERE scope = 'platform'`)
  else await masterPool.query('DELETE FROM smtp_settings WHERE organization_id = $1', [target.organizationId])
}

export type OutgoingMail = { from: { name: string; address: string }; replyTo?: string; to: string; subject: string; text: string }

/** Where a mail goes out from: a saved SMTP row or a company sender. */
export type OutgoingSender = {
  scope: 'platform' | 'organization' | 'company'
  fromName: string
  fromEmail: string
  replyTo: string | null
  send(mail: OutgoingMail): Promise<{ messageId: string }>
}

/** SMTP transport for saved settings (organisation, platform or a company's own server). */
export function smtpTransport(settings: { host: string; port: number; security: 'none' | 'starttls' | 'ssl'; username: string | null; password_enc: string | null }) {
  return transportFor(settings)
}

function senderFromRow(row: Row): OutgoingSender {
  return {
    scope: row.scope, fromName: row.from_name, fromEmail: row.from_email, replyTo: row.reply_to,
    send: async (mail) => {
      const info = await transportFor(row).sendMail(mail)
      return { messageId: info.messageId }
    },
  }
}

function transportFor(row: { host: string; port: number; security: 'none' | 'starttls' | 'ssl'; username: string | null; password_enc: string | null }) {
  return nodemailer.createTransport({
    host: row.host,
    port: row.port,
    secure: row.security === 'ssl',
    requireTLS: row.security === 'starttls',
    ignoreTLS: row.security === 'none',
    auth: row.username ? { user: row.username, pass: row.password_enc ? decryptSecret(row.password_enc) : '' } : undefined,
    connectionTimeout: 15_000,
    greetingTimeout: 15_000,
    socketTimeout: 30_000,
  })
}

/** Settings used for an organisation's mail: its own when enabled, else the platform's. */
async function effectiveRow(organizationId: string | null): Promise<Row | null> {
  if (organizationId) {
    const own = await loadRow({ scope: 'organization', organizationId })
    if (own?.enabled) return own
  }
  const platform = await loadRow({ scope: 'platform' })
  return platform?.enabled ? platform : null
}

export type SendResult = { ok: true; messageId: string; via: 'platform' | 'organization' | 'company' } | { ok: false; error: string }

function render(text: string, vars: Record<string, string>) {
  return text.replace(/\{\{(\w+)\}\}/g, (_match, name: string) => vars[name] ?? '')
}

export async function templateFor(code: string, organizationId: string | null) {
  const { rows } = await masterPool.query<{ subject: string; body: string }>(
    `SELECT subject, body FROM email_templates WHERE code = $1 AND (organization_id = $2 OR organization_id IS NULL)
     ORDER BY organization_id NULLS LAST LIMIT 1`, [code, organizationId])
  return rows[0] ?? null
}

/** Sends one email, retrying once on a temporary failure. Every attempt outcome lands in email_log. */
export async function sendEmail(input: {
  organizationId: string | null
  /** A company of the organisation: its own sender is used when it has one. */
  companyId?: string | null
  to: string
  subject?: string
  text?: string
  template?: string
  vars?: Record<string, string>
  /** Send with exactly this sender (used by the tests of saved settings). */
  sender?: OutgoingSender
}): Promise<SendResult> {
  let row: OutgoingSender | null = input.sender ?? null
  if (!row && input.companyId) {
    const { companySender } = await import('./company-mailer')
    row = await companySender(input.companyId)
  }
  if (!row) {
    const saved = await effectiveRow(input.organizationId)
    row = saved ? senderFromRow(saved) : null
  }
  await ensureMasterSchema()
  let subject = input.subject ?? ''
  let text = input.text ?? ''
  if (input.template) {
    const template = await templateFor(input.template, input.organizationId)
    if (template) {
      subject = render(template.subject, input.vars ?? {})
      text = render(template.body, input.vars ?? {}).replace(/\\n/g, '\n')
    }
  }
  const log = async (status: 'sent' | 'failed', attempts: number, error?: string, messageId?: string) => {
    await masterPool.query(
      `INSERT INTO email_log (organization_id, settings_scope, to_address, subject, template, status, error, attempts, message_id, company_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
      [input.organizationId, row?.scope ?? null, input.to, subject.slice(0, 500), input.template ?? null, status, error?.slice(0, 1000) ?? null, attempts, messageId ?? null, input.companyId ?? null])
  }
  if (!row) {
    const error = 'No email server is configured. Add SMTP settings (organisation or platform).'
    await log('failed', 0, error)
    return { ok: false, error }
  }
  let lastError = ''
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      const info = await row.send({
        from: { name: row.fromName, address: row.fromEmail },
        replyTo: row.replyTo ?? undefined,
        to: input.to,
        subject,
        text,
      })
      await log('sent', attempt, undefined, info.messageId)
      return { ok: true, messageId: info.messageId, via: row.scope }
    } catch (error) {
      lastError = (error as Error).message
      const code = (error as { responseCode?: number }).responseCode
      // 5xx = permanent (bad login, rejected address): do not retry.
      if (code && code >= 500) break
    }
  }
  await log('failed', 2, lastError)
  return { ok: false, error: lastError }
}

/** Sends a test email with exactly these settings and records the outcome on them. */
export async function testSmtp(target: SmtpScope, to: string, organizationName: string): Promise<SendResult> {
  const row = await loadRow(target)
  if (!row) return { ok: false, error: 'Save the SMTP settings first.' }
  const result = await sendEmail({
    organizationId: target.scope === 'organization' ? target.organizationId : null,
    to,
    template: 'test',
    vars: { organization: organizationName },
    sender: senderFromRow(row),
  })
  await masterPool.query('UPDATE smtp_settings SET last_test_at = now(), last_test_ok = $2, last_test_error = $3 WHERE id = $1',
    [row.id, result.ok, result.ok ? null : result.error.slice(0, 1000)])
  return result
}

export async function emailLog(organizationId: string | null, limit = 100) {
  const { rows } = organizationId
    ? await masterPool.query(`SELECT id, to_address AS "to", subject, template, status, error, attempts, settings_scope AS via, created_at AS "createdAt" FROM email_log WHERE organization_id = $1 ORDER BY created_at DESC LIMIT $2`, [organizationId, limit])
    : await masterPool.query(`SELECT l.id, l.to_address AS "to", l.subject, l.template, l.status, l.error, l.attempts, l.settings_scope AS via, l.created_at AS "createdAt", o.name AS organization FROM email_log l LEFT JOIN organizations o ON o.id = l.organization_id ORDER BY l.created_at DESC LIMIT $1`, [limit])
  return rows
}
