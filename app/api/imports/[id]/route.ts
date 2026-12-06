import { NextResponse } from 'next/server'
import { activeGroupId } from '@/lib/groups/business-groups'
import { pool } from '@/lib/db/index'
import { withTenant } from '@/lib/db/tenant-context'
import { apiAuthError, requireApiUser } from '@/lib/require-api-user'
import { canImport, contextFor, describe } from '@/lib/imports/api'
import { commitRows, maskRow, type StoredRow } from '@/lib/imports/engine'
import { importType } from '@/lib/imports/registry'

export const dynamic = 'force-dynamic'
type Params = { params: Promise<{ id: string }> }
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const STALE_HOURS = 24

async function loadBatch(request: Request, id: string) {
  const user = await requireApiUser(request)
  if (!user) return { response: apiAuthError(request) }
  if (!UUID.test(id)) return { response: NextResponse.json({ error: 'Import not found.' }, { status: 404 }) }
  const { rows: [batch] } = await pool.query('SELECT * FROM data_import_batches WHERE id = $1 AND owner_user_id = $2', [id, user.id])
  const type = batch ? importType(batch.import_type) : null
  if (!batch || !type) return { response: NextResponse.json({ error: 'Import not found.' }, { status: 404 }) }
  if (!canImport(user, type)) return { response: NextResponse.json({ error: `You need Import on ${type.surface}.` }, { status: 403 }) }
  return { user, batch, type }
}

/** One import: summary and its rows (sensitive values hidden). */
async function handleGET(request: Request, { params }: Params) {
  const loaded = await loadBatch(request, (await params).id)
  if ('response' in loaded) return loaded.response
  const { batch, type } = loaded
  const rows = (batch.rows as StoredRow[]).map((r) => ({ ...r, values: maskRow(r.values) }))
  return NextResponse.json({
    id: batch.id, type: describe(type), fileName: batch.file_name, status: batch.status, mode: batch.mode, mapping: batch.mapping,
    total: batch.total_rows, valid: batch.valid_rows, errors: batch.error_rows, imported: batch.imported_rows, failure: batch.failure,
    createdBy: batch.created_by, createdAt: batch.created_at, completedAt: batch.completed_at, rows: rows.slice(0, 1000),
  })
}

/** Confirm and import: { mode: 'valid-only' | 'all-or-nothing' }. Runs once per batch. */
async function handlePOST(request: Request, { params }: Params) {
  const { id } = await params
  const loaded = await loadBatch(request, id)
  if ('response' in loaded) return loaded.response
  const { user, batch, type } = loaded
  const body = await request.json().catch(() => ({}))
  const mode = body?.mode === 'all-or-nothing' ? 'all-or-nothing' : body?.mode === 'valid-only' ? 'valid-only' : null
  if (!mode) return NextResponse.json({ error: 'Choose a mode: valid-only or all-or-nothing.' }, { status: 400 })
  if (batch.status !== 'validated') return NextResponse.json({ error: `This import is already ${batch.status}.` }, { status: 409 })
  if (Date.now() - new Date(batch.created_at).getTime() > STALE_HOURS * 3600_000) return NextResponse.json({ error: 'This validation is older than 24 hours. Upload the file again.' }, { status: 409 })
  // Claim the batch so a double click cannot import twice.
  const claim = await pool.query(`UPDATE data_import_batches SET status = 'failed', failure = 'Import in progress', mode = $3 WHERE id = $1 AND owner_user_id = $2 AND status = 'validated'`, [id, user.id, mode])
  if (!claim.rowCount) return NextResponse.json({ error: 'This import is already running or finished.' }, { status: 409 })

  const scrub = (rows: StoredRow[]) => JSON.stringify(rows.map((r) => ({ ...r, values: maskRow(r.values) })))
  try {
    const result = await commitRows(type, batch.rows as StoredRow[], { ...contextFor(user), businessGroupId: await activeGroupId(request, user.id) }, mode)
    const failed = mode === 'all-or-nothing' && result.imported === 0 && result.failed > 0
    await pool.query(
      `UPDATE data_import_batches SET status = $3, imported_rows = $4, error_rows = $5, valid_rows = total_rows - $5, rows = $6, failure = $7, completed_at = now() WHERE id = $1 AND owner_user_id = $2`,
      [id, user.id, failed ? 'failed' : 'completed', result.imported, result.failed, scrub(result.rows), failed ? result.warnings.join(' ') : (result.warnings.join(' ') || null)])
    return NextResponse.json({ status: failed ? 'failed' : 'completed', mode, total: result.rows.length, imported: result.imported, failed: result.failed, warnings: result.warnings,
      errorRows: result.rows.filter((r) => r.errors.length).slice(0, 500).map((r) => ({ row: r.row, errors: r.errors })) }, { status: failed ? 422 : 200 })
  } catch (error) {
    await pool.query(`UPDATE data_import_batches SET status = 'failed', failure = $3, rows = $4, completed_at = now() WHERE id = $1 AND owner_user_id = $2`,
      [id, user.id, `Rolled back: ${(error as Error).message}`.slice(0, 1000), scrub(batch.rows as StoredRow[])])
    return NextResponse.json({ error: `The import failed and was rolled back; nothing was saved. ${(error as Error).message}` }, { status: 500 })
  }
}

/** Cancel a validated import that will not be used. */
async function handleDELETE(request: Request, { params }: Params) {
  const { id } = await params
  const loaded = await loadBatch(request, id)
  if ('response' in loaded) return loaded.response
  const { rows: [row] } = await pool.query(`UPDATE data_import_batches SET status = 'cancelled', completed_at = now() WHERE id = $1 AND owner_user_id = $2 AND status = 'validated' RETURNING id`, [id, loaded.user.id])
  if (!row) return NextResponse.json({ error: 'Only an import that has not run can be cancelled.' }, { status: 409 })
  return NextResponse.json({ cancelled: true })
}

export const GET = withTenant(handleGET)
export const POST = withTenant(handlePOST)
export const DELETE = withTenant(handleDELETE)
