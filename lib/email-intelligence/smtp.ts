import 'server-only'
import nodemailer from 'nodemailer'
import { assertPublicHost } from './imap-sync'
import type { MailAuth } from './mail-auth'

type SmtpEndpoint = { host: string; port: number; secure: boolean }

/**
 * Port 465 is implicit TLS; any other port negotiates STARTTLS. `secure` on the
 * account means "TLS required", so STARTTLS is enforced rather than optional.
 */
function createTransport(endpoint: SmtpEndpoint, auth: MailAuth) {
  const implicitTls = endpoint.port === 465
  return nodemailer.createTransport({
    host: endpoint.host,
    port: endpoint.port,
    secure: implicitTls,
    requireTLS: !implicitTls && endpoint.secure,
    auth: auth.method === 'oauth'
      ? { type: 'OAuth2', user: auth.user, accessToken: auth.accessToken }
      : { user: auth.user, pass: auth.pass },
    connectionTimeout: 15_000,
    greetingTimeout: 10_000,
    socketTimeout: 20_000,
  })
}

export async function testSmtpConnection(endpoint: SmtpEndpoint, auth: MailAuth): Promise<{ ok: boolean; error?: string }> {
  try {
    await assertPublicHost(endpoint.host)
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : 'Invalid SMTP host.' }
  }
  const transport = createTransport(endpoint, auth)
  try {
    await transport.verify()
    return { ok: true }
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : 'SMTP verification failed.' }
  } finally {
    transport.close()
  }
}

export type OutboundMessage = {
  from: string
  to: string[]
  cc?: string[]
  subject: string
  text: string
  html?: string
  replyTo?: string
  inReplyTo?: string
  references?: string
}

export async function sendViaSmtp(endpoint: SmtpEndpoint, auth: MailAuth, message: OutboundMessage) {
  await assertPublicHost(endpoint.host)
  const transport = createTransport(endpoint, auth)
  try {
    const info = await transport.sendMail({
      from: message.from,
      to: message.to.join(', '),
      cc: message.cc?.length ? message.cc.join(', ') : undefined,
      replyTo: message.replyTo,
      subject: message.subject,
      text: message.text,
      html: message.html,
      inReplyTo: message.inReplyTo,
      references: message.references,
    })
    return { messageId: info.messageId, accepted: info.accepted.length, rejected: info.rejected.length }
  } finally {
    transport.close()
  }
}
