import { del, put, readText } from '@/lib/storage'
import { and, desc, eq, inArray, sql } from 'drizzle-orm'
import type { PgTable } from 'drizzle-orm/pg-core'
import { db } from '@/lib/db/index'
import {
  emailActionItems, emailAttachments, emailContacts, emailDrafts, emailIntelligence,
  emailJobs, emailKnowledgeChunks, emailMessages, emailSecurityAlerts, emailThreads,
} from '@/lib/db/schema'
import {
  badRequest, canConfigure, forbidden, json, parseInteger, requireActor, serverError,
} from '@/lib/email-intelligence/api'
import { getSettings, writeAudit } from '@/lib/email-intelligence/audit'
import { ensureEmailIntelligenceSchema } from '@/lib/email-intelligence/ddl'
import { sha256 } from '@/lib/email-intelligence/text'
import { decrypt, encrypt } from '@/lib/email-intelligence/credentials'
import { dispatchSystemAlert } from '@/lib/email-intelligence/notifications'
import { withTenant } from '@/lib/db/tenant-context'

export const dynamic = 'force-dynamic'
export const maxDuration = 300

/**
 * Backups are recorded in `email_jobs` with jobType 'backup' / 'recovery'.
 * That table already carries blobPathname, checksum, sizeBytes, recordCount,
 * encryption, verifiedAt and retentionExpiresAt, so no separate backup table is
 * needed and backup history shares one timeline with import and sync jobs.
 */
const BACKUP_JOB = 'backup'

/** GET /api/email-intelligence/backups — backup history and restore window. */
async function handleGET(request: Request) {
  const context = await requireActor(request)
  if (!context.ok) return context.response
  const { actor } = context
  if (!canConfigure(actor)) return forbidden('Only Super Admin, Admin, CEO or IT Administrator may manage backups.')

  try {
    await ensureEmailIntelligenceSchema()
    const url = new URL(request.url)
    const limit = parseInteger(url.searchParams.get('limit'), 30, 100)
    const settings = await getSettings(actor.id)

    const backups = await db.select().from(emailJobs)
      .where(and(eq(emailJobs.ownerUserId, actor.id), eq(emailJobs.jobType, BACKUP_JOB)))
      .orderBy(desc(emailJobs.createdAt)).limit(limit)

    const [counts] = await db.select({
      messages: sql<number>`(select count(*)::int from email_messages where owner_user_id = ${actor.id})`,
      intelligence: sql<number>`(select count(*)::int from email_intelligence where owner_user_id = ${actor.id})`,
      attachments: sql<number>`(select count(*)::int from email_attachments where owner_user_id = ${actor.id})`,
      threads: sql<number>`(select count(*)::int from email_threads where owner_user_id = ${actor.id})`,
      contacts: sql<number>`(select count(*)::int from email_contacts where owner_user_id = ${actor.id})`,
      alerts: sql<number>`(select count(*)::int from email_security_alerts where owner_user_id = ${actor.id})`,
      chunks: sql<number>`(select count(*)::int from email_knowledge_chunks where owner_user_id = ${actor.id})`,
      actionItems: sql<number>`(select count(*)::int from email_action_items where owner_user_id = ${actor.id})`,
      drafts: sql<number>`(select count(*)::int from email_drafts where owner_user_id = ${actor.id})`,
    }).from(emailJobs).where(eq(emailJobs.ownerUserId, actor.id)).limit(1)

    return json({
      backups,
      settings: {
        backupFrequency: settings.backupFrequency,
        backupRetentionDays: settings.backupRetentionDays,
        backupEncrypted: settings.backupEncrypted,
        recoveryWindowDays: settings.recoveryWindowDays,
        restoreRequiresApproval: settings.restoreRequiresApproval,
      },
      currentCounts: counts ?? {},
    })
  } catch (error) {
    return serverError('Unable to load backups.', error)
  }
}

/**
 * POST /api/email-intelligence/backups
 * Creates a backup (full JSON export to private Blob storage) or restores one.
 * Restore is gated behind `restoreRequiresApproval` and always audited, because
 * it writes over live email records.
 */
async function handlePOST(request: Request) {
  const context = await requireActor(request)
  if (!context.ok) return context.response
  const { actor } = context
  if (!canConfigure(actor)) return forbidden('Only Super Admin, Admin, CEO or IT Administrator may manage backups.')

  try {
    await ensureEmailIntelligenceSchema()
    const body = await request.json().catch(() => null)
    if (!body) return badRequest('Provide a JSON body.')
    const settings = await getSettings(actor.id)

    // --- restore -------------------------------------------------------------
    if (typeof body.restoreBackupId === 'string') {
      if (settings.restoreRequiresApproval && body.approved !== true) {
        return json({
          error: 'Restore requires explicit approval. Re-send with "approved": true to confirm that live email records will be overwritten.',
          requiresApproval: true,
        }, { status: 409 })
      }

      const [backup] = await db.select().from(emailJobs)
        .where(and(
          eq(emailJobs.id, body.restoreBackupId),
          eq(emailJobs.ownerUserId, actor.id),
          eq(emailJobs.jobType, BACKUP_JOB),
        )).limit(1)
      if (!backup) return json({ error: 'Backup not found.' }, { status: 404 })
      if (backup.status !== 'completed' || !backup.blobPathname) {
        return badRequest('That backup did not complete successfully and cannot be restored.')
      }

      const ageDays = (Date.now() - backup.createdAt.getTime()) / 86_400_000
      if (ageDays > settings.recoveryWindowDays) {
        return json({
          error: `That backup is ${Math.round(ageDays)} days old, outside the ${settings.recoveryWindowDays}-day recovery window.`,
        }, { status: 409 })
      }

      const [recovery] = await db.insert(emailJobs).values({
        ownerUserId: actor.id, jobType: 'recovery', status: 'running', label: `Restore ${backup.label}`,
        source: backup.id, params: { backupId: backup.id, checksum: backup.checksum },
        createdBy: actor.email, startedAt: new Date(),
      }).returning({ id: emailJobs.id })

      await db.update(emailJobs).set({ status: 'restoring', updatedAt: new Date() })
        .where(and(eq(emailJobs.id, backup.id), eq(emailJobs.ownerUserId, actor.id)))

      try {
        const raw = backup.blobPathname ? await readText(backup.blobPathname) : null
        if (raw === null) throw new Error('Backup file is missing from local storage.')

        // Encrypted backups are opened before verification; a failed seal means
        // the encryption secret changed or the blob was tampered with.
        let plaintext = raw
        if (backup.encryption === 'aes-256-gcm') {
          const opened = decrypt(raw)
          if (opened) {
            plaintext = opened
          } else if (raw.trimStart().startsWith('{')) {
            // Legacy backup recorded as encrypted but stored in plaintext; the
            // checksum below is the only integrity guarantee it ever had.
            plaintext = raw
          } else {
            throw new Error('Backup could not be decrypted — the encryption secret has changed or the export has been tampered with.')
          }
        }

        // Verify the checksum before writing anything: a corrupted or tampered
        // export must never be restored over live mail. A backup without a
        // recorded checksum cannot be verified, so it fails closed.
        if (!backup.checksum) {
          throw new Error('Backup has no recorded checksum and cannot be verified; refusing to restore.')
        }
        if (sha256(Buffer.from(plaintext)) !== backup.checksum) {
          throw new Error('Backup checksum mismatch — the export has been altered or corrupted.')
        }

        const payload = JSON.parse(plaintext) as Record<string, unknown[]>
        const restored = await restoreTables(actor.id, payload)
        const total = Object.values(restored).reduce((sum, value) => sum + value, 0)

        await db.update(emailJobs).set({
          status: 'completed', result: restored, recordCount: total,
          verifiedAt: new Date(), completedAt: new Date(), updatedAt: new Date(),
        }).where(and(eq(emailJobs.id, recovery!.id), eq(emailJobs.ownerUserId, actor.id)))

        await db.update(emailJobs).set({ status: 'completed', updatedAt: new Date() })
          .where(and(eq(emailJobs.id, backup.id), eq(emailJobs.ownerUserId, actor.id)))

        await writeAudit({
          ownerUserId: actor.id, actor, action: 'backup_restored', entityType: 'backup', entityId: backup.id,
          summary: `Restored backup "${backup.label}" — ${total} record(s) across ${Object.keys(restored).join(', ')}.`,
          before: { backupId: backup.id, createdAt: backup.createdAt, checksum: backup.checksum },
          after: restored, request,
        })
        return json({ restored: true, backupId: backup.id, recoveryId: recovery!.id, counts: restored })
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Restore failed'
        await db.update(emailJobs).set({
          status: 'failed', errorSummary: [{ item: 'restore', error: message }],
          completedAt: new Date(), updatedAt: new Date(),
        }).where(and(eq(emailJobs.id, recovery!.id), eq(emailJobs.ownerUserId, actor.id)))
        await db.update(emailJobs).set({ status: 'completed', updatedAt: new Date() })
          .where(and(eq(emailJobs.id, backup.id), eq(emailJobs.ownerUserId, actor.id)))
        await dispatchSystemAlert({
          ownerUserId: actor.id, type: 'backup_failure', priority: 'P1',
          title: 'Email Intelligence restore failed',
          body: `Restore of "${backup.label}" failed: ${message}.`,
        })
        return serverError('Unable to restore the backup.', error)
      }
    }

    // --- create --------------------------------------------------------------
    const label = String(body.label ?? `Manual backup ${new Date().toISOString().slice(0, 16).replace('T', ' ')}`).slice(0, 200)
    const scope = body.scope === 'metadata' ? 'metadata' : 'full'

    const [record] = await db.insert(emailJobs).values({
      ownerUserId: actor.id, jobType: BACKUP_JOB, status: 'running', label, source: scope,
      params: { scope }, createdBy: actor.email, startedAt: new Date(),
      encryption: settings.backupEncrypted ? 'aes-256-gcm' : 'none',
      retentionExpiresAt: new Date(Date.now() + settings.backupRetentionDays * 86_400_000),
    }).returning({ id: emailJobs.id })

    if (!record) return serverError('Unable to start the backup.', new Error('Insert returned no row.'))

    try {
      const payload = await exportTables(actor.id, scope)
      const serialized = JSON.stringify(payload)
      // The checksum always covers the plaintext, so restore can verify
      // integrity after decryption regardless of how the blob is stored.
      const checksum = sha256(Buffer.from(serialized))

      // When encrypted backups are enabled the blob stores sealed ciphertext;
      // failing to seal aborts the backup rather than silently storing plaintext.
      let blobBody = serialized
      if (settings.backupEncrypted) {
        const sealed = encrypt(serialized)
        if (!sealed) {
          throw new Error('Encrypted backups are enabled but BETTER_AUTH_SECRET is not set, so the export cannot be sealed.')
        }
        blobBody = sealed
      }

      const blob = await put(`email-backups/${actor.id}/${record.id}.json`, blobBody, {
        access: 'private', contentType: settings.backupEncrypted ? 'application/octet-stream' : 'application/json', addRandomSuffix: true,
      })

      const counts = Object.fromEntries(
        Object.entries(payload).map(([key, value]) => [key, Array.isArray(value) ? value.length : 0]),
      )
      const recordCount = Object.values(counts).reduce((sum, value) => sum + value, 0)

      const [updated] = await db.update(emailJobs).set({
        status: 'completed', blobPathname: blob.pathname, sizeBytes: serialized.length,
        recordCount, checksum, result: counts, verifiedAt: new Date(),
        completedAt: new Date(), progress: 100, updatedAt: new Date(),
      }).where(and(eq(emailJobs.id, record.id), eq(emailJobs.ownerUserId, actor.id)))
        .returning({
          id: emailJobs.id, label: emailJobs.label, status: emailJobs.status,
          sizeBytes: emailJobs.sizeBytes, recordCount: emailJobs.recordCount,
          checksum: emailJobs.checksum, completedAt: emailJobs.completedAt,
          retentionExpiresAt: emailJobs.retentionExpiresAt,
        })

      const pruned = await pruneOldBackups(actor.id, settings.backupRetentionDays)
      await writeAudit({
        ownerUserId: actor.id, actor, action: 'backup_created', entityType: 'backup', entityId: record.id,
        summary: `Created ${scope} backup "${label}" — ${recordCount} record(s), ${serialized.length} bytes, checksum ${checksum.slice(0, 12)}.`,
        after: { scope, counts, checksum, pruned }, request,
      })
      return json({ backup: updated, counts, pruned }, { status: 201 })
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Backup failed'
      await db.update(emailJobs).set({
        status: 'failed', errorSummary: [{ item: 'export', error: message }],
        completedAt: new Date(), updatedAt: new Date(),
      }).where(and(eq(emailJobs.id, record.id), eq(emailJobs.ownerUserId, actor.id)))
      await dispatchSystemAlert({
        ownerUserId: actor.id, type: 'backup_failure', priority: 'P1',
        title: 'Email Intelligence backup failed',
        body: `Backup "${label}" failed: ${message}.`,
      })
      return serverError('Unable to create the backup.', error)
    }
  } catch (error) {
    return serverError('Unable to process the backup request.', error)
  }
}

async function exportTables(ownerUserId: string, scope: string) {
  const payload: Record<string, unknown[]> = {}

  // Parents first so the export can be restored into an empty workspace.
  payload.threads = await db.select().from(emailThreads).where(eq(emailThreads.ownerUserId, ownerUserId)).limit(20_000)
  payload.messages = await db.select().from(emailMessages).where(eq(emailMessages.ownerUserId, ownerUserId)).limit(20_000)
  payload.intelligence = await db.select().from(emailIntelligence).where(eq(emailIntelligence.ownerUserId, ownerUserId)).limit(20_000)
  payload.contacts = await db.select().from(emailContacts).where(eq(emailContacts.ownerUserId, ownerUserId)).limit(20_000)
  payload.alerts = await db.select().from(emailSecurityAlerts).where(eq(emailSecurityAlerts.ownerUserId, ownerUserId)).limit(20_000)
  payload.actionItems = await db.select().from(emailActionItems).where(eq(emailActionItems.ownerUserId, ownerUserId)).limit(20_000)
  payload.drafts = await db.select().from(emailDrafts).where(eq(emailDrafts.ownerUserId, ownerUserId)).limit(20_000)

  if (scope === 'full') {
    // Attachment rows are exported as metadata plus a truncated text extract;
    // the bytes themselves stay in Blob storage and are not duplicated here.
    payload.attachments = (await db.select().from(emailAttachments)
      .where(eq(emailAttachments.ownerUserId, ownerUserId)).limit(20_000))
      .map((row) => ({ ...row, extractedText: row.extractedText.slice(0, 20_000) }))
    // Embeddings are re-derivable from chunk text, so they are dropped to keep
    // the backup small; a restore re-indexes rather than shipping vectors.
    payload.knowledgeChunks = (await db.select().from(emailKnowledgeChunks)
      .where(eq(emailKnowledgeChunks.ownerUserId, ownerUserId)).limit(60_000))
      .map((row) => ({ ...row, embedding: null }))
  }

  payload.meta = [{
    ownerUserId, scope, exportedAt: new Date().toISOString(), version: 1,
    recordCounts: Object.fromEntries(Object.entries(payload).map(([key, value]) => [key, value.length])),
  }]
  return payload
}

/**
 * Restores exported rows. Records keep their original IDs and are inserted with
 * onConflictDoNothing, so restoring the same backup twice never duplicates the
 * mailbox. Rows whose ownerUserId does not match the caller are dropped, which
 * stops a tampered export from writing into another workspace.
 */
async function restoreTables(ownerUserId: string, payload: Record<string, unknown[]>) {
  const counts: Record<string, number> = {}

  const ownedRows = (rows: unknown): Record<string, unknown>[] =>
    (Array.isArray(rows) ? rows : [])
      .filter((row): row is Record<string, unknown> =>
        Boolean(row) && typeof row === 'object' && row.ownerUserId === ownerUserId)

  const targets: { key: string; table: PgTable; rows: Record<string, unknown>[] }[] = [
    { key: 'threads', table: emailThreads, rows: ownedRows(payload.threads) },
    { key: 'messages', table: emailMessages, rows: ownedRows(payload.messages) },
    { key: 'intelligence', table: emailIntelligence, rows: ownedRows(payload.intelligence) },
    { key: 'contacts', table: emailContacts, rows: ownedRows(payload.contacts) },
    { key: 'alerts', table: emailSecurityAlerts, rows: ownedRows(payload.alerts) },
    { key: 'actionItems', table: emailActionItems, rows: ownedRows(payload.actionItems) },
    { key: 'drafts', table: emailDrafts, rows: ownedRows(payload.drafts) },
    { key: 'attachments', table: emailAttachments, rows: ownedRows(payload.attachments) },
  ]

  for (const target of targets) {
    if (!target.rows.length) { counts[target.key] = 0; continue }
    // Batched so a large restore stays within statement parameter limits.
    for (let index = 0; index < target.rows.length; index += 200) {
      const batch = target.rows.slice(index, index + 200)
      await db.insert(target.table as never).values(batch as never).onConflictDoNothing()
    }
    counts[target.key] = target.rows.length
  }
  return counts
}

/** Deletes backup records past the retention window and returns how many went. */
async function pruneOldBackups(ownerUserId: string, retentionDays: number) {
  const cutoff = new Date(Date.now() - retentionDays * 86_400_000)
  const stale = await db.select({ id: emailJobs.id, blobPathname: emailJobs.blobPathname }).from(emailJobs)
    .where(and(
      eq(emailJobs.ownerUserId, ownerUserId),
      eq(emailJobs.jobType, BACKUP_JOB),
      sql`${emailJobs.createdAt} < ${cutoff}`,
    )).limit(200)
  if (!stale.length) return 0
  // Remove the blob payloads too, so pruned backups do not linger in storage
  // after their records are gone.
  await Promise.all(stale.map(async (row) => {
    if (!row.blobPathname) return
    try {
      await del(row.blobPathname)
    } catch {
      // A missing blob is already the desired end state.
    }
  }))
  await db.delete(emailJobs).where(and(
    eq(emailJobs.ownerUserId, ownerUserId),
    eq(emailJobs.jobType, BACKUP_JOB),
    inArray(emailJobs.id, stale.map((row) => row.id)),
  ))
  return stale.length
}

// Each request runs in its own organisation context (see lib/db/tenant-context.ts).
export const GET = withTenant(handleGET)
export const POST = withTenant(handlePOST)
