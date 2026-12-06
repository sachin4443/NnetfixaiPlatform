import { and, eq } from 'drizzle-orm'
import { db } from '@/lib/db/index'
import { emailAccounts } from '@/lib/db/schema'
import { badRequest, json, parseInteger, requireActor, serverError } from '@/lib/email-intelligence/api'
import { ensureEmailIntelligenceSchema } from '@/lib/email-intelligence/ddl'
import { SYNC_ALREADY_RUNNING, syncAccount } from '@/lib/email-intelligence/imap-sync'
import { dispatchN8nEvent } from '@/lib/email-intelligence/n8n'
import { after } from 'next/server'
import { withTenant } from '@/lib/db/tenant-context'

export const dynamic = 'force-dynamic'
export const maxDuration = 300

type Params = { params: Promise<{ id: string }> }

/**
 * POST /api/email-intelligence/accounts/:id/sync
 * Triggers a live IMAP sync for one mailbox. Every fetched message goes through
 * the same intelligence pipeline as an import, so sync and import produce
 * identical records.
 */
async function handlePOST(request: Request, { params }: Params) {
  const context = await requireActor(request)
  if (!context.ok) return context.response
  const { actor } = context
  const { id } = await params

  try {
    await ensureEmailIntelligenceSchema()
    const [account] = await db.select({
      id: emailAccounts.id,
      emailAddress: emailAccounts.emailAddress,
      isActive: emailAccounts.isActive,
      syncStatus: emailAccounts.syncStatus,
    }).from(emailAccounts)
      .where(and(eq(emailAccounts.id, id), eq(emailAccounts.ownerUserId, actor.id))).limit(1)
    if (!account) return json({ error: 'Mailbox account not found.' }, { status: 404 })
    if (!account.isActive) return badRequest('This mailbox is deactivated. Reactivate it before syncing.')
    // Fast path only; the authoritative guard is the atomic claim inside syncAccount.
    if (account.syncStatus === 'syncing') {
      return json({ error: 'A sync is already running for this mailbox. Wait for it to finish.' }, { status: 409 })
    }

    const body = await request.json().catch(() => null) ?? {}
    const maxMessages = parseInteger(String(body.maxMessages ?? 200), 200, 1000)
    const folders = Array.isArray(body.folders) ? body.folders.map(String).slice(0, 10) : undefined
    const since = typeof body.since === 'string' ? new Date(body.since) : null

    if (since && Number.isNaN(since.getTime())) return badRequest('Provide a valid ISO date for "since".')

    const result = await syncAccount({
      ownerUserId: actor.id,
      actorEmail: actor.email,
      accountId: id,
      maxMessages,
      folders,
      since: since && !Number.isNaN(since.getTime()) ? since : null,
    })

    if (result.error !== SYNC_ALREADY_RUNNING) {
      after(() => dispatchN8nEvent({
        ownerUserId: actor.id,
        event: 'sync.completed',
        accountId: id,
        data: {
          accountId: id,
          mailbox: account.emailAddress,
          ok: result.ok,
          fetched: result.fetched,
          inserted: result.inserted,
          duplicates: result.duplicates,
          failed: result.failed,
          error: result.error ?? null,
        },
      }).then(() => undefined).catch(() => undefined))
    }

    if (!result.ok && result.error === SYNC_ALREADY_RUNNING) {
      return json({ error: SYNC_ALREADY_RUNNING }, { status: 409 })
    }
    return json({ account: account.emailAddress, result }, { status: result.ok ? 200 : 502 })
  } catch (error) {
    return serverError('Unable to sync the mailbox.', error)
  }
}

// Each request runs in its own organisation context (see lib/db/tenant-context.ts).
export const POST = withTenant(handlePOST)
