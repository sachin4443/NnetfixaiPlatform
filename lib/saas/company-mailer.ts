import { z } from 'zod'
import { pool } from '@/lib/db/index'
import { masterPool } from '@/lib/db/master'
import { ensureEmailIntelligenceSchema } from '@/lib/email-intelligence/ddl'
import { resolveMailAuth } from '@/lib/email-intelligence/mail-auth'
import { sendViaSmtp } from '@/lib/email-intelligence/smtp'
import { ensureMasterSchema } from '@/lib/saas/master-schema'
import { encryptSecret, sendEmail, smtpInputSchema, smtpTransport, type OutgoingSender, type SendResult } from '@/lib/saas/mailer'

/**
 * Outgoing email of one company of the organisation (organisation database,
 * table company_email_settings). A company sends either
 *  - through its own SMTP server (password AES-256-GCM, never returned), or
 *  - through a mailbox already connected in Email Intelligence (app password
 *    or Google / Microsoft sign-in), from that mailbox's address.
 * Without settings, or while they are disabled, the company's mails use the
 * organisation server and then the platform server (see lib/saas/mailer.ts).
 * Every query runs in the organisation's own database (tenant context).
 */

const replyTo = z.union([z.literal(''), z.string().trim().email().max(254)]).optional().default('')

export const companyEmailInputSchema = z.discriminatedUnion('mode', [
  smtpInputSchema.extend({ mode: z.literal('smtp') }),
  z.object({
    mode: z.literal('mailbox'),
    mailboxId: z.string().uuid('Choose a connected mailbox.'),
    fromName: z.string().trim().max(200).optional().default(''),
    replyTo,
    enabled: z.boolean().optional().default(true),
  }),
])
export type CompanyEmailInput = z.infer<typeof companyEmailInputSchema>

export type CompanyEmailPublic = {
  companyId: string
  mode: 'smtp' | 'mailbox'
  mailboxId: string | null
  mailboxAddress: string | null
  host: string
  port: number | null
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

type Row = {
  id: string; owner_user_id: string; company_id: string; mode: 'smtp' | 'mailbox'; mailbox_id: string | null
  host: string | null; port: number | null; security: 'none' | 'starttls' | 'ssl' | null; username: string | null; password_enc: string | null
  from_name: string; from_email: string; reply_to: string | null; enabled: boolean
  last_test_at: Date | null; last_test_ok: boolean | null; last_test_error: string | null; updated_by: string | null; updated_at: Date
  mailbox_address?: string | null
}

type Mailbox = {
  id: string; ownerUserId: string; emailAddress: string; displayName: string; authMode: string; username: string | null
  credentialRef: string | null; smtpHost: string | null; smtpPort: number | null; smtpSecure: boolean; isActive: boolean
}

const MAILBOX_COLUMNS = `id, owner_user_id AS "ownerUserId", email_address AS "emailAddress", display_name AS "displayName",
  auth_mode AS "authMode", username, credential_ref AS "credentialRef", smtp_host AS "smtpHost", smtp_port AS "smtpPort",
  smtp_secure AS "smtpSecure", is_active AS "isActive"`

export class CompanyEmailError extends Error {
  status: number
  constructor(message: string, status = 400) {
    super(message)
    this.status = status
  }
}

async function ready() {
  // Mailbox columns (auth_mode, credential_ref …) are added by the Email Intelligence schema.
  await ensureEmailIntelligenceSchema()
}

function toPublic(row: Row): CompanyEmailPublic {
  return {
    companyId: row.company_id, mode: row.mode, mailboxId: row.mailbox_id, mailboxAddress: row.mailbox_address ?? null,
    host: row.host ?? '', port: row.port, security: row.security ?? 'starttls', username: row.username ?? '',
    passwordSet: Boolean(row.password_enc), fromName: row.from_name, fromEmail: row.from_email, replyTo: row.reply_to ?? '',
    enabled: row.enabled, lastTestAt: row.last_test_at?.toISOString() ?? null, lastTestOk: row.last_test_ok,
    lastTestError: row.last_test_error, updatedBy: row.updated_by, updatedAt: row.updated_at.toISOString(),
  }
}

async function loadRow(companyId: string, owner?: string): Promise<Row | null> {
  const { rows } = await pool.query<Row>(
    `SELECT s.*, a.email_address AS mailbox_address FROM company_email_settings s
     LEFT JOIN email_accounts a ON a.id = s.mailbox_id
     WHERE s.company_id = $1 ${owner ? 'AND s.owner_user_id = $2' : ''}`, owner ? [companyId, owner] : [companyId])
  return rows[0] ?? null
}

async function loadMailbox(id: string, owner: string): Promise<Mailbox | null> {
  const { rows } = await pool.query<Mailbox>(`SELECT ${MAILBOX_COLUMNS} FROM email_accounts WHERE id = $1 AND owner_user_id = $2`, [id, owner])
  return rows[0] ?? null
}

export async function findCompany(owner: string, companyId: string) {
  if (!z.string().uuid().safeParse(companyId).success) return null
  const { rows } = await pool.query<{ id: string; legalName: string; companyCode: string }>(
    `SELECT id, legal_name AS "legalName", company_code AS "companyCode" FROM organization_master_companies WHERE id = $1 AND owner_user_id = $2`,
    [companyId, owner])
  return rows[0] ?? null
}

/** Mailboxes connected in Email Intelligence that a company can send from. */
export async function sendingMailboxes(owner: string) {
  await ready()
  const { rows } = await pool.query<{ id: string; emailAddress: string; displayName: string; canSend: boolean; active: boolean }>(
    `SELECT id, email_address AS "emailAddress", display_name AS "displayName",
       (smtp_host IS NOT NULL AND smtp_host <> '' AND credential_ref IS NOT NULL) AS "canSend", is_active AS active
     FROM email_accounts WHERE owner_user_id = $1 ORDER BY email_address`, [owner])
  return rows
}

export type CompanySenderRow = {
  id: string; legalName: string; companyCode: string; status: string | null
  mode: 'smtp' | 'mailbox' | null; fromEmail: string | null; enabled: boolean | null; lastTestOk: boolean | null; lastTestAt: string | null
}

/** Every company with its own sender (if any), for the overview list. */
export async function listCompanySenders(owner: string, groupId: string | null = null): Promise<CompanySenderRow[]> {
  await ready()
  const { rows } = await pool.query<CompanySenderRow>(
    `SELECT c.id, c.legal_name AS "legalName", c.company_code AS "companyCode", c.status,
       s.mode, CASE WHEN s.mode = 'mailbox' THEN a.email_address ELSE s.from_email END AS "fromEmail",
       s.enabled, s.last_test_ok AS "lastTestOk", s.last_test_at AS "lastTestAt"
     FROM organization_master_companies c
     LEFT JOIN company_email_settings s ON s.company_id = c.id AND s.owner_user_id = c.owner_user_id
     LEFT JOIN email_accounts a ON a.id = s.mailbox_id
     WHERE c.owner_user_id = $1 AND ($2::uuid IS NULL OR c.business_group_id = $2)
     ORDER BY lower(c.legal_name) LIMIT 5000`, [owner, groupId])
  return rows
}

export async function getCompanyEmail(owner: string, companyId: string): Promise<CompanyEmailPublic | null> {
  await ready()
  const row = await loadRow(companyId, owner)
  return row ? toPublic(row) : null
}

export async function saveCompanyEmail(owner: string, companyId: string, input: CompanyEmailInput, actorEmail: string): Promise<CompanyEmailPublic> {
  await ready()
  const existing = await loadRow(companyId, owner)
  let values: Array<string | number | boolean | null>
  if (input.mode === 'mailbox') {
    const mailbox = await loadMailbox(input.mailboxId, owner)
    if (!mailbox) throw new CompanyEmailError('That mailbox is not connected in this organisation.')
    if (!mailbox.smtpHost || !mailbox.credentialRef) throw new CompanyEmailError(`The mailbox ${mailbox.emailAddress} has no SMTP server or sign-in saved. Complete it in Email Intelligence → Mailboxes first.`)
    values = ['mailbox', mailbox.id, null, null, null, null, null, input.fromName || mailbox.displayName || '', mailbox.emailAddress, input.replyTo || null, input.enabled]
  } else {
    // Keep the saved password only while the server stays the same kind (smtp).
    const keep = existing?.mode === 'smtp' ? existing.password_enc : null
    const passwordEnc = input.password ? encryptSecret(input.password) : keep
    values = ['smtp', null, input.host, input.port, input.security, input.username || null, passwordEnc, input.fromName, input.fromEmail, input.replyTo || null, input.enabled]
  }
  await pool.query(
    `INSERT INTO company_email_settings (owner_user_id, company_id, mode, mailbox_id, host, port, security, username, password_enc, from_name, from_email, reply_to, enabled, updated_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)
     ON CONFLICT (owner_user_id, company_id) DO UPDATE SET mode = EXCLUDED.mode, mailbox_id = EXCLUDED.mailbox_id, host = EXCLUDED.host,
       port = EXCLUDED.port, security = EXCLUDED.security, username = EXCLUDED.username, password_enc = EXCLUDED.password_enc,
       from_name = EXCLUDED.from_name, from_email = EXCLUDED.from_email, reply_to = EXCLUDED.reply_to, enabled = EXCLUDED.enabled,
       updated_by = EXCLUDED.updated_by, updated_at = now(), last_test_at = NULL, last_test_ok = NULL, last_test_error = NULL`,
    [owner, companyId, ...values, actorEmail])
  return (await getCompanyEmail(owner, companyId))!
}

export async function deleteCompanyEmail(owner: string, companyId: string) {
  await ready()
  await pool.query('DELETE FROM company_email_settings WHERE owner_user_id = $1 AND company_id = $2', [owner, companyId])
}

function senderFor(row: Row): OutgoingSender {
  if (row.mode === 'mailbox') {
    return {
      scope: 'company', fromName: row.from_name, fromEmail: row.from_email, replyTo: row.reply_to,
      send: async (mail) => {
        const mailbox = row.mailbox_id ? await loadMailbox(row.mailbox_id, row.owner_user_id) : null
        if (!mailbox?.smtpHost) throw new Error('The mailbox chosen for this company is no longer connected or has no SMTP server.')
        const auth = await resolveMailAuth(mailbox)
        if (!auth.ok) throw new Error(auth.error)
        const name = mail.from.name.replace(/["\r\n]/g, '')
        const result = await sendViaSmtp(
          { host: mailbox.smtpHost, port: mailbox.smtpPort || 587, secure: mailbox.smtpSecure !== false }, auth.auth,
          { from: name ? `"${name}" <${mailbox.emailAddress}>` : mailbox.emailAddress, to: [mail.to], subject: mail.subject, text: mail.text, replyTo: mail.replyTo })
        return { messageId: result.messageId }
      },
    }
  }
  return {
    scope: 'company', fromName: row.from_name, fromEmail: row.from_email, replyTo: row.reply_to,
    send: async (mail) => {
      const info = await smtpTransport({ host: row.host ?? '', port: row.port ?? 587, security: row.security ?? 'starttls', username: row.username, password_enc: row.password_enc }).sendMail(mail)
      return { messageId: info.messageId }
    },
  }
}

/**
 * The company's own sender, or null when it has none (or it is disabled), so
 * the caller falls back to the organisation and platform servers.
 */
export async function companySender(companyId: string, options: { includeDisabled?: boolean } = {}): Promise<OutgoingSender | null> {
  if (!z.string().uuid().safeParse(companyId).success) return null
  const exists = await pool.query(`SELECT to_regclass('public.company_email_settings') AS t`)
  if (!exists.rows[0]?.t) return null
  const row = await loadRow(companyId)
  if (!row || (!row.enabled && !options.includeDisabled)) return null
  return senderFor(row)
}

/** Sends a test with the company's saved settings (even while disabled) and records the outcome. */
export async function testCompanyEmail(organizationId: string, owner: string, company: { id: string; legalName: string }, to: string): Promise<SendResult> {
  await ready()
  const row = await loadRow(company.id, owner)
  if (!row) return { ok: false, error: 'Save the company email settings first.' }
  const result = await sendEmail({ organizationId, companyId: company.id, to, template: 'test', vars: { organization: company.legalName }, sender: senderFor(row) })
  await pool.query('UPDATE company_email_settings SET last_test_at = now(), last_test_ok = $2, last_test_error = $3 WHERE id = $1',
    [row.id, result.ok, result.ok ? null : result.error.slice(0, 1000)])
  return result
}

export async function companyEmailLog(organizationId: string, companyId: string, limit = 30) {
  await ensureMasterSchema()
  const { rows } = await masterPool.query(
    `SELECT id, to_address AS "to", subject, template, status, error, attempts, settings_scope AS via, created_at AS "createdAt"
     FROM email_log WHERE organization_id = $1 AND company_id = $2 ORDER BY created_at DESC LIMIT $3`, [organizationId, companyId, limit])
  return rows
}

/** Sends one mail for a company: from its own address when it has one, else from the organisation's. */
export function sendCompanyEmail(input: { organizationId: string; companyId: string; to: string; subject?: string; text?: string; template?: string; vars?: Record<string, string> }) {
  return sendEmail(input)
}
