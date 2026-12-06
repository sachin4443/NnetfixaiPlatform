import { NextResponse } from 'next/server'
import { z } from 'zod'
import { pool } from '@/lib/db/index'
import { withTenant } from '@/lib/db/tenant-context'
import { undoRun, UndoBlocked, type CreatedIds } from '@/lib/migration/engine'
import { apiAuthError, hasRight, requireApiUser } from '@/lib/require-api-user'

export const dynamic = 'force-dynamic'

const schema = z.object({ runId: z.string().uuid() })

/** Undo a data migration run: deletes what it created. Needs Import and Delete rights. */
async function handlePOST(request: Request) {
  const user = await requireApiUser(request)
  if (!user) return apiAuthError(request)
  if (!hasRight(user, 'Organisation records', 'delete')) return NextResponse.json({ error: 'You need the Delete right on Organisation records to undo an import.' }, { status: 403 })
  const parsed = schema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: 'Choose an import to undo.' }, { status: 400 })
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    const { rows: [run] } = await client.query<{ created_ids: CreatedIds; status: string }>('SELECT created_ids, status FROM data_migration_runs WHERE id = $1 AND owner_user_id = $2 FOR UPDATE', [parsed.data.runId, user.id])
    if (!run) { await client.query('ROLLBACK'); return NextResponse.json({ error: 'Import not found.' }, { status: 404 }) }
    if (run.status === 'undone') { await client.query('ROLLBACK'); return NextResponse.json({ error: 'This import was already undone.' }, { status: 409 }) }
    const counts = await undoRun(client, user.id, run.created_ids)
    await client.query(`UPDATE data_migration_runs SET status = 'undone', undone_by = $2, undone_at = now() WHERE id = $1`, [parsed.data.runId, user.email])
    await client.query('COMMIT')
    return NextResponse.json({ removed: counts })
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {})
    if (error instanceof UndoBlocked) return NextResponse.json({ error: error.message }, { status: 409 })
    console.error('undo migration failed', (error as Error).message)
    return NextResponse.json({ error: 'Could not undo the import; nothing was changed.' }, { status: 500 })
  } finally {
    client.release()
  }
}

export const POST = withTenant(handlePOST)
