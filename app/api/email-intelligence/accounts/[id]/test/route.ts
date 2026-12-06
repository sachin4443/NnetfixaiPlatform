import { and, eq } from 'drizzle-orm'
import { db } from '@/lib/db/index'
import { emailAccounts } from '@/lib/db/schema'
import { badRequest, canConfigure, forbidden, json, requireActor, serverError } from '@/lib/email-intelligence/api'
import { writeAudit } from '@/lib/email-intelligence/audit'
import { ensureEmailIntelligenceSchema } from '@/lib/email-intelligence/ddl'
import { testImapConnection } from '@/lib/email-intelligence/imap-sync'
import { resolveMailAuth } from '@/lib/email-intelligence/mail-auth'
import { testSmtpConnection } from '@/lib/email-intelligence/smtp'
import { withTenant } from '@/lib/db/tenant-context'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

type Params = { params: Promise<{ id: string }> }

type CheckResult = { status: 'pass' | 'fail' | 'skipped'; detail: string; latencyMs?: number }

/**
 * POST /api/email-intelligence/accounts/:id/test
 * Runs the connection diagnostics for one mailbox: credential resolution
 * (password or OAuth token refresh), IMAP login + folder list, and SMTP
 * handshake. No mail is downloaded or sent. The result is persisted on the
 * account so the settings screen can show the last known health.
 */
async function handlePOST(_request: Request, { params }: Params) {
  const context = await requireActor(_request)
  if (!context.ok) return context.response
  const { actor } = context
  if (!canConfigure(actor)) return forbidden('Only Super Admin, Admin, CEO or IT Administrator may test a mailbox connection.')
  const { id } = await params

  try {
    await ensureEmailIntelligenceSchema()
    const [account] = await db.select().from(emailAccounts)
      .where(and(eq(emailAccounts.id, id), eq(emailAccounts.ownerUserId, actor.id))).limit(1)
    if (!account) return json({ error: 'Mailbox account not found.' }, { status: 404 })
    if (!account.imapHost && !account.smtpHost) {
      return badRequest('This mailbox has no IMAP or SMTP server saved. Save the connection details first, or use the .eml/.mbox import path.')
    }

    const checks: Record<'credential' | 'imap' | 'smtp', CheckResult> = {
      credential: { status: 'skipped', detail: '' },
      imap: { status: 'skipped', detail: 'No IMAP server configured.' },
      smtp: { status: 'skipped', detail: 'No SMTP server configured.' },
    }
    let folders: string[] = []

    const authStarted = Date.now()
    const resolved = await resolveMailAuth(account)
    checks.credential = resolved.ok
      ? { status: 'pass', detail: resolved.auth.method === 'oauth' ? 'OAuth access token issued.' : 'App password unsealed from the vault.', latencyMs: Date.now() - authStarted }
      : { status: 'fail', detail: resolved.error }

    if (resolved.ok) {
      if (account.imapHost) {
        const started = Date.now()
        const imap = await testImapConnection({
          host: account.imapHost,
          port: account.imapPort || 993,
          secure: account.imapSecure !== false,
          auth: resolved.auth,
        })
        folders = imap.folders
        checks.imap = imap.ok
          ? { status: 'pass', detail: `Logged in; ${imap.folders.length} folder(s) visible.`, latencyMs: Date.now() - started }
          : { status: 'fail', detail: imap.error ?? 'IMAP login failed.' }
      }
      if (account.smtpHost) {
        const started = Date.now()
        const smtp = await testSmtpConnection(
          { host: account.smtpHost, port: account.smtpPort || 587, secure: account.smtpSecure !== false },
          resolved.auth,
        )
        checks.smtp = smtp.ok
          ? { status: 'pass', detail: 'SMTP handshake and authentication succeeded.', latencyMs: Date.now() - started }
          : { status: 'fail', detail: smtp.error ?? 'SMTP verification failed.' }
      }
    }

    const ok = Object.values(checks).every((check) => check.status !== 'fail')
    const firstError = Object.values(checks).find((check) => check.status === 'fail')?.detail ?? null
    const checkedAt = new Date()
    await db.update(emailAccounts).set({
      connectionStatus: ok ? 'connected' : (resolved.ok ? 'error' : 'reauth_required'),
      syncStatus: ok ? (account.syncStatus === 'syncing' ? 'syncing' : 'idle') : 'failed',
      syncError: ok ? null : (firstError ?? 'Connection test failed.').slice(0, 1000),
      lastErrorAt: ok ? null : checkedAt,
      lastTestedAt: checkedAt,
      diagnostics: { checkedAt: checkedAt.toISOString(), checks, folders: folders.slice(0, 40) },
      updatedAt: checkedAt,
    }).where(and(eq(emailAccounts.id, id), eq(emailAccounts.ownerUserId, actor.id)))

    await writeAudit({
      ownerUserId: actor.id,
      actor: { id: actor.id, email: actor.email },
      action: 'account_tested',
      entityType: 'email_account',
      entityId: id,
      accountId: id,
      summary: `Connection diagnostics ${ok ? 'passed' : 'failed'} for ${account.emailAddress}.`,
      after: { ok, imap: checks.imap.status, smtp: checks.smtp.status, credential: checks.credential.status },
    })

    return json({ ok, checkedAt: checkedAt.toISOString(), checks, folders, error: firstError }, { status: ok ? 200 : 502 })
  } catch (error) {
    return serverError('Unable to test the mailbox connection.', error)
  }
}

// Each request runs in its own organisation context (see lib/db/tenant-context.ts).
export const POST = withTenant(handlePOST)
