import { ImapFlow } from 'imapflow'
import { lookup } from 'node:dns/promises'
import net from 'node:net'
import { db } from '@/lib/db/index'
import { emailAccounts } from '@/lib/db/schema'
import { and, eq, sql } from 'drizzle-orm'
import { parseEml } from './parse-eml'
import { ingestEmail } from './pipeline'
import { internalDomainsOf, loadCompanyMaster } from './company-match'
import { loadEnabledRules, loadSenderLists, seedDefaultRules } from './rules-engine'
import { getSettings, writeAudit } from './audit'
import { dispatchSystemAlert } from './notifications'
import { imapAuth, resolveMailAuth, type MailAuth } from './mail-auth'
import type { ParsedEmail } from './types'

export type SyncOptions = {
  ownerUserId: string
  actorEmail: string
  accountId: string
  maxMessages?: number
  folders?: string[]
  /** Only fetch messages newer than this. Falls back to the account's lastSyncAt. */
  since?: Date | null
}

export type SyncResult = {
  ok: boolean
  fetched: number
  inserted: number
  duplicates: number
  failed: number
  ragIndexed: number
  actionItemsCreated: number
  notificationsCreated: number
  folders: string[]
  error?: string
  startedAt: Date
  finishedAt: Date
}

const DEFAULT_MAX_MESSAGES = 200
/** Messages above this are skipped rather than buffered, matching the import cap. */
const MAX_MESSAGE_BYTES = 25 * 1024 * 1024

/** Returned when another sync already holds the atomic claim on this mailbox. */
export const SYNC_ALREADY_RUNNING = 'A sync is already running for this mailbox. Wait for it to finish.'

function isPrivateIp(ip: string): boolean {
  const lower = ip.toLowerCase()
  // IPv4-mapped IPv6 (::ffff:10.0.0.1) is judged by its embedded IPv4.
  const mapped = lower.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/)
  const v4 = mapped ? mapped[1] : net.isIPv4(lower) ? lower : null
  if (v4) {
    const [a, b] = v4.split('.').map(Number)
    return a === 0 || a === 10 || a === 127 || (a === 169 && b === 254)
      || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168)
      || (a === 100 && b >= 64 && b <= 127) || a >= 224
  }
  if (net.isIPv6(lower)) {
    return lower === '::' || lower === '::1' || /^f[cd]/.test(lower) || /^fe[89ab]/.test(lower)
  }
  // Unparseable addresses are treated as blocked.
  return true
}

/**
 * SSRF guard: mailbox hosts are user-supplied, so every resolved address must
 * be public. Loopback, RFC1918, link-local (including the cloud metadata
 * address 169.254.169.254), CGNAT and reserved ranges are refused before any
 * socket is opened.
 */
export async function assertPublicHost(host: string): Promise<void> {
  const trimmed = host.trim().replace(/^\[|\]$/g, '')
  if (!trimmed) throw new Error('Mailbox host is required.')
  if (net.isIP(trimmed)) {
    if (isPrivateIp(trimmed)) throw new Error('Mailbox host points at a private or reserved address.')
    return
  }
  const records = await lookup(trimmed, { all: true, verbatim: true })
  if (!records.length) throw new Error('Mailbox host could not be resolved.')
  for (const record of records) {
    if (isPrivateIp(record.address)) throw new Error('Mailbox host resolves to a private or reserved address.')
  }
}

/**
 * Connects to a mailbox over IMAP, downloads unseen or recent messages as raw
 * RFC 5322 source and runs each one through the intelligence pipeline.
 *
 * The raw source is what gets stored, so every downstream stage (threading,
 * security header analysis, attachment hashing, reprocessing) works on the
 * original message rather than on a lossy provider summary.
 */
export async function syncAccount(options: SyncOptions): Promise<SyncResult> {
  const startedAt = new Date()
  const maxMessages = Math.min(Math.max(options.maxMessages ?? DEFAULT_MAX_MESSAGES, 1), 1000)

  const [account] = await db.select().from(emailAccounts)
    .where(and(eq(emailAccounts.id, options.accountId), eq(emailAccounts.ownerUserId, options.ownerUserId)))
    .limit(1)
  if (!account) {
    return { ok: false, fetched: 0, inserted: 0, duplicates: 0, failed: 0, ragIndexed: 0, actionItemsCreated: 0, notificationsCreated: 0, folders: [], error: 'Mailbox account not found.', startedAt, finishedAt: new Date() }
  }
  // The password never lives in the database; it is fetched from the encrypted
  // vault via credential_ref. A missing or undecryptable secret is reported as a
  // re-authentication requirement rather than attempted with empty credentials.
  const resolved = account.imapHost ? await resolveMailAuth(account) : null
  if (!account.imapHost || !resolved?.ok) {
    const error = resolved && !resolved.ok
      ? resolved.error
      : 'This mailbox has no IMAP server configured. Add the IMAP host, or use the .eml/.mbox import path instead.'
    await markSyncFailure(options, account.emailAddress, error, startedAt)
    return { ok: false, fetched: 0, inserted: 0, duplicates: 0, failed: 0, ragIndexed: 0, actionItemsCreated: 0, notificationsCreated: 0, folders: [], error, startedAt, finishedAt: new Date() }
  }

  // The stored host is user-supplied; refuse internal targets before connecting.
  try {
    await assertPublicHost(account.imapHost)
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Invalid IMAP host.'
    await markSyncFailure(options, account.emailAddress, message, startedAt)
    return { ok: false, fetched: 0, inserted: 0, duplicates: 0, failed: 0, ragIndexed: 0, actionItemsCreated: 0, notificationsCreated: 0, folders: [], error: message, startedAt, finishedAt: new Date() }
  }

  // Atomic claim: only the request that actually flips the status to 'syncing'
  // may run, so two concurrent triggers cannot both pass a read-then-check guard.
  const [claim] = await db.update(emailAccounts)
    .set({ syncStatus: 'syncing', syncError: null, updatedAt: new Date() })
    .where(and(
      eq(emailAccounts.id, account.id),
      eq(emailAccounts.ownerUserId, options.ownerUserId),
      sql`${emailAccounts.syncStatus} <> 'syncing'`,
    ))
    .returning({ id: emailAccounts.id })
  if (!claim) {
    return { ok: false, fetched: 0, inserted: 0, duplicates: 0, failed: 0, ragIndexed: 0, actionItemsCreated: 0, notificationsCreated: 0, folders: [], error: SYNC_ALREADY_RUNNING, startedAt, finishedAt: new Date() }
  }

  const client = new ImapFlow({
    host: account.imapHost,
    port: account.imapPort || 993,
    secure: account.imapSecure !== false,
    auth: imapAuth(resolved.auth),
    logger: false,
    emitLogs: false,
    connectionTimeout: 20_000,
    socketTimeout: 60_000,
  })

  const result: SyncResult = {
    ok: false, fetched: 0, inserted: 0, duplicates: 0, failed: 0,
    ragIndexed: 0, actionItemsCreated: 0, notificationsCreated: 0, folders: [], startedAt, finishedAt: startedAt,
  }

  try {
    await client.connect()
    const settings = await getSettings(options.ownerUserId)
    const companies = await loadCompanyMaster(options.ownerUserId)
    const internalDomains = internalDomainsOf(companies)
    const senderLists = await loadSenderLists(options.ownerUserId)
    await seedDefaultRules(options.ownerUserId, options.actorEmail)
    const rules = await loadEnabledRules(options.ownerUserId)

    const requestedFolders = options.folders?.length ? options.folders : (account.syncFolders?.length ? account.syncFolders : ['INBOX'])
    const since = options.since ?? account.lastSyncedAt ?? new Date(Date.now() - 30 * 86_400_000)

    for (const folder of requestedFolders) {
      let lock
      try {
        lock = await client.getMailboxLock(folder)
        const mailbox = client.mailbox
        if (!mailbox) continue
        result.folders.push(folder)

        // Search for messages arrived since the last successful sync. When the
        // mailbox is small we simply take the most recent window instead.
        const total = mailbox.exists ?? 0
        if (!total) continue
        const startSeq = Math.max(1, total - maxMessages + 1)

        for await (const message of client.fetch(`${startSeq}:*`, {
          uid: true,
          flags: true,
          internalDate: true,
          size: true,
          // `source` returns the complete RFC 5322 bytes, which is what the
          // pipeline stores and re-processes from.
          source: true,
        })) {
          // Skip anything the provider reports as larger than the ingest cap
          // rather than buffering it, so one huge message cannot exhaust memory.
          if ((message.size ?? 0) > MAX_MESSAGE_BYTES) {
            result.failed++
            continue
          }
          if (result.fetched >= maxMessages) break
          const receivedAt = message.internalDate ?? since
          if (receivedAt < since) continue
          if (!message.source) continue

          result.fetched++
          const raw = message.source.toString('utf8')
          try {
            const parsed: ParsedEmail = parseEml(raw)
            const outcome = await ingestEmail({
              ownerUserId: options.ownerUserId,
              actorEmail: options.actorEmail,
              accountId: account.id,
              email: parsed,
              source: 'sync',
              folder: folder.toLowerCase() === 'inbox' ? undefined : folder.toLowerCase().slice(0, 40),
              providerMessageId: `${folder}:${message.uid}`,
              companies,
              internalDomains,
              blockedSenders: senderLists.blocked,
              allowedSenders: senderLists.allowed,
              rules,
              settings,
              storeAttachments: true,
            })
            if (outcome.duplicate) result.duplicates++
            else result.inserted++
            if (outcome.ragIndexed) result.ragIndexed++
            result.actionItemsCreated += outcome.actionItemsCreated
            result.notificationsCreated += outcome.notificationsCreated
          } catch (error) {
            result.failed++
            console.error('[v0] IMAP message ingestion failed:', error instanceof Error ? error.message : error)
          }
        }
      } catch (error) {
        result.failed++
        console.error(`[v0] IMAP folder "${folder}" sync failed:`, error instanceof Error ? error.message : error)
      } finally {
        lock?.release()
      }
    }

    await client.logout()
    result.ok = true
    result.finishedAt = new Date()

    await db.update(emailAccounts).set({
      connectionStatus: 'connected',
      syncStatus: result.failed && !result.inserted ? 'failed' : 'idle',
      lastSyncedAt: result.finishedAt,
      syncError: result.failed && !result.inserted ? `${result.failed} message(s) could not be ingested.` : null,
      lastErrorAt: result.failed && !result.inserted ? result.finishedAt : null,
      totalMessages: sql`${emailAccounts.totalMessages} + ${result.inserted}`,
      pendingProcessing: 0,
      aiProcessed: sql`${emailAccounts.aiProcessed} + ${result.inserted}`,
      updatedAt: new Date(),
    }).where(and(eq(emailAccounts.id, account.id), eq(emailAccounts.ownerUserId, options.ownerUserId)))

    await writeAudit({
      ownerUserId: options.ownerUserId,
      actor: { id: options.ownerUserId, email: options.actorEmail },
      action: 'email_synced', entityType: 'account', entityId: account.id, accountId: account.id,
      summary: `IMAP sync of ${account.emailAddress}: ${result.fetched} fetched, ${result.inserted} new, ${result.duplicates} duplicate, ${result.failed} failed across ${result.folders.join(', ') || 'no folders'}.`,
      after: { fetched: result.fetched, inserted: result.inserted, duplicates: result.duplicates, failed: result.failed, folders: result.folders },
    })
    return result
  } catch (error) {
    const message = error instanceof Error ? error.message : 'IMAP connection failed.'
    result.error = message
    result.finishedAt = new Date()
    try { await client.logout() } catch { /* the connection is already gone */ }
    await markSyncFailure(options, account.emailAddress, message, startedAt)
    return result
  }
}

async function markSyncFailure(options: SyncOptions, emailAddress: string, message: string, startedAt: Date) {
  const failedAt = new Date()
  await db.update(emailAccounts).set({
    connectionStatus: 'error',
    syncStatus: 'failed',
    lastSyncedAt: failedAt,
    lastErrorAt: failedAt,
    syncError: message.slice(0, 1000),
    updatedAt: failedAt,
  }).where(and(eq(emailAccounts.id, options.accountId), eq(emailAccounts.ownerUserId, options.ownerUserId)))

  await writeAudit({
    ownerUserId: options.ownerUserId,
    actor: { id: options.ownerUserId, email: options.actorEmail },
    action: 'sync_failed', entityType: 'account', entityId: options.accountId, accountId: options.accountId,
    summary: `IMAP sync of ${emailAddress} failed: ${message}`,
    after: { error: message, startedAt: startedAt.toISOString() },
  })
  // Integration failures are a specification-required P1 system alert.
  await dispatchSystemAlert({
    ownerUserId: options.ownerUserId, type: 'sync_failure', priority: 'P1',
    title: `Mailbox sync failed: ${emailAddress}`,
    body: message.slice(0, 600),
  })
}

/**
 * Verifies IMAP credentials without downloading mail. Used by the "test
 * connection" action so a misconfigured mailbox is caught before the first sync.
 */
export async function testImapConnection(input: {
  host: string; port: number; secure: boolean; auth: MailAuth
}): Promise<{ ok: boolean; folders: string[]; error?: string }> {
  try {
    await assertPublicHost(input.host)
  } catch (error) {
    return { ok: false, folders: [], error: error instanceof Error ? error.message : 'Invalid IMAP host.' }
  }
  const client = new ImapFlow({
    host: input.host, port: input.port, secure: input.secure,
    auth: imapAuth(input.auth),
    logger: false, emitLogs: false, connectionTimeout: 15_000, socketTimeout: 20_000,
  })
  try {
    await client.connect()
    const list = await client.list()
    const folders = list.map((entry) => entry.path).slice(0, 40)
    await client.logout()
    return { ok: true, folders }
  } catch (error) {
    try { await client.logout() } catch { /* already disconnected */ }
    return { ok: false, folders: [], error: error instanceof Error ? error.message : 'Connection failed.' }
  }
}
