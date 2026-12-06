import { and, eq } from 'drizzle-orm'
import { db } from '@/lib/db/index'
import { emailAccounts } from '@/lib/db/schema'
import { badRequest, canConfigure, forbidden, json, notFound, readJson, requireActor, serverError } from '@/lib/email-intelligence/api'
import { writeAudit } from '@/lib/email-intelligence/audit'
import { ensureEmailIntelligenceSchema } from '@/lib/email-intelligence/ddl'
import { resolveMailAuth } from '@/lib/email-intelligence/mail-auth'
import { sendViaSmtp } from '@/lib/email-intelligence/smtp'
import { withTenant } from '@/lib/db/tenant-context'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

type Params = { params: Promise<{ id: string }> }

/**
 * POST /api/email-intelligence/accounts/:id/send-test
 * Sends one test message from the mailbox. The recipient is restricted to the
 * signed-in user or the mailbox itself so the endpoint cannot be used as a relay.
 */
async function handlePOST(request: Request, { params }: Params) {
  const context = await requireActor(request)
  if (!context.ok) return context.response
  const { actor } = context
  if (!canConfigure(actor)) return forbidden()
  const { id } = await params
  try {
    await ensureEmailIntelligenceSchema()
    const [account] = await db.select().from(emailAccounts)
      .where(and(eq(emailAccounts.id, id), eq(emailAccounts.ownerUserId, actor.id))).limit(1)
    if (!account) return notFound('Mailbox account not found.')
    if (!account.smtpHost) return badRequest('This mailbox has no SMTP server configured.')

    const body = await readJson<{ to?: string }>(request)
    const to = (body?.to ?? actor.email).trim().toLowerCase()
    if (to !== actor.email.toLowerCase() && to !== account.emailAddress.toLowerCase()) {
      return badRequest('Test messages can only be sent to your own address or to the mailbox itself.')
    }

    const resolved = await resolveMailAuth(account)
    if (!resolved.ok) return json({ ok: false, error: resolved.error }, { status: 502 })

    const sentAt = new Date()
    const result = await sendViaSmtp(
      { host: account.smtpHost, port: account.smtpPort || 587, secure: account.smtpSecure !== false },
      resolved.auth,
      {
        from: account.displayName && account.displayName !== account.emailAddress
          ? `"${account.displayName.replace(/"/g, '')}" <${account.emailAddress}>`
          : account.emailAddress,
        to: [to],
        subject: 'NETFIX V-INTEL MAIL · SMTP test',
        text: `This is a configuration test from NETFIX V-INTEL MAIL.\n\nMailbox: ${account.emailAddress}\nSMTP: ${account.smtpHost}:${account.smtpPort}\nSent: ${sentAt.toISOString()}\n\nNo action is required.`,
      },
    )

    await writeAudit({
      ownerUserId: actor.id, actor, action: 'test_email_sent', entityType: 'account', entityId: id, accountId: id,
      summary: `Sent an SMTP test message from ${account.emailAddress} to ${to}.`, after: { messageId: result.messageId }, request,
    })
    return json({ ok: result.rejected === 0, to, messageId: result.messageId })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'SMTP send failed.'
    return json({ ok: false, error: message.slice(0, 400) }, { status: 502 })
  }
}

// Each request runs in its own organisation context (see lib/db/tenant-context.ts).
export const POST = withTenant(handlePOST)
