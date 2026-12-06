import { NextResponse } from 'next/server'
import { pool } from '@/lib/db/index'
import { withTenant } from '@/lib/db/tenant-context'
import { apiAuthError, requireApiUser } from '@/lib/require-api-user'
import { canImport } from '@/lib/imports/api'
import { errorBook, type StoredRow } from '@/lib/imports/engine'
import { importType } from '@/lib/imports/registry'

export const dynamic = 'force-dynamic'
type Params = { params: Promise<{ id: string }> }

/** Excel of the rows with errors, to fix and upload again. */
async function handleGET(request: Request, { params }: Params) {
  const user = await requireApiUser(request)
  if (!user) return apiAuthError(request)
  const { id } = await params
  if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: 'Import not found.' }, { status: 404 })
  const { rows: [batch] } = await pool.query('SELECT import_type, file_name, rows FROM data_import_batches WHERE id = $1 AND owner_user_id = $2', [id, user.id])
  const type = batch ? importType(batch.import_type) : null
  if (!batch || !type) return NextResponse.json({ error: 'Import not found.' }, { status: 404 })
  if (!canImport(user, type)) return NextResponse.json({ error: `You need Import on ${type.surface}.` }, { status: 403 })
  const base = String(batch.file_name).replace(/\.[^.]+$/, '').replace(/[^A-Za-z0-9._-]+/g, '_')
  return new Response(new Uint8Array(errorBook(type, batch.rows as StoredRow[])), { headers: { 'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'Content-Disposition': `attachment; filename="${base}-errors.xlsx"`, 'Cache-Control': 'no-store' } })
}

export const GET = withTenant(handleGET)
