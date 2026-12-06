import { NextResponse } from 'next/server'
import { activeGroupId } from '@/lib/groups/business-groups'
import { pool } from '@/lib/db/index'
import { withTenant } from '@/lib/db/tenant-context'
import { commit, prepare, type WorkbookInput } from '@/lib/migration/engine'
import { apiAuthError, requireApiUser } from '@/lib/require-api-user'

export const dynamic = 'force-dynamic'
export const maxDuration = 300

const MAX_FILES = 20
const MAX_BYTES = 15 * 1024 * 1024
const MAX_ROWS = 20000

function json(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } })
}

async function readFiles(form: FormData): Promise<WorkbookInput[] | string> {
  const files = form.getAll('files').filter((f): f is File => f instanceof File && f.size > 0)
  if (!files.length) return 'Choose one or more Excel files.'
  if (files.length > MAX_FILES) return `Up to ${MAX_FILES} files at a time.`
  const out: WorkbookInput[] = []
  for (const file of files) {
    if (!/\.(xlsx|xlsm|xls|csv)$/i.test(file.name)) return `${file.name}: only .xlsx, .xls or .csv files.`
    if (file.size > MAX_BYTES) return `${file.name} is larger than 15 MB.`
    out.push({ name: file.name.slice(0, 200), data: Buffer.from(await file.arrayBuffer()) })
  }
  return out
}

/** History of data migration runs. */
async function handleGET(request: Request) {
  const user = await requireApiUser(request)
  if (!user) return apiAuthError(request)
  const exists = await pool.query<{ ok: boolean }>(`SELECT to_regclass('data_migration_runs') IS NOT NULL AS ok`)
  if (!exists.rows[0]?.ok) return json({ runs: [] })
  const { rows } = await pool.query(
    `SELECT id, created_by AS "createdBy", files, summary, status, undone_by AS "undoneBy", undone_at AS "undoneAt", created_at AS "createdAt"
     FROM data_migration_runs WHERE owner_user_id = $1 ORDER BY created_at DESC LIMIT 50`, [user.id])
  return json({ runs: rows })
}

/**
 * Analyse (commit=0, nothing is written) or import (commit=1) several workbooks.
 * The files are sent again for the import, and checked again, so what is written is
 * exactly what the preview showed for the data as it is now.
 */
async function handlePOST(request: Request) {
  const user = await requireApiUser(request)
  if (!user) return apiAuthError(request)
  const form = await request.formData().catch(() => null)
  if (!form) return json({ error: 'Send the files as a form upload.' }, 400)
  const files = await readFiles(form)
  if (typeof files === 'string') return json({ error: files }, 400)
  const apply = form.get('commit') === '1'
  // Business group for the new companies: the one chosen in the import, else the one at the top.
  const askedGroup = String(form.get('groupId') ?? '')
  const businessGroup = askedGroup === 'none' ? null
    : askedGroup ? ((await pool.query('SELECT id FROM business_groups WHERE id::text = $1 AND owner_user_id = $2', [askedGroup, user.id])).rows[0]?.id ?? null)
    : await activeGroupId(request, user.id)

  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    const prepared = await prepare(client, user.id, files)
    const rows = prepared.plan.sheets.reduce((n, s) => n + s.rows, 0)
    if (rows > MAX_ROWS) { await client.query('ROLLBACK'); return json({ error: `Too many rows (${rows}). Split the files into parts of up to ${MAX_ROWS} rows.` }, 400) }
    if (!apply) { await client.query('ROLLBACK'); return json({ plan: prepared.plan }) }
    const nothing = prepared.groups.length + prepared.companies.length + prepared.records.length === 0
    if (nothing) { await client.query('ROLLBACK'); return json({ error: 'Nothing to import: every row has an error or no sheet was recognised.', plan: prepared.plan }, 400) }
    const result = await commit(client, user.id, user.email, prepared, files.map((f) => f.name), businessGroup)
    await client.query('COMMIT')
    return json({ plan: prepared.plan, runId: result.runId })
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {})
    const code = (error as { code?: string }).code
    if (code === '23505') return json({ error: 'A company code, PAN or group company ID in the files is already used. Run the check again and fix the rows it lists.' }, 409)
    console.error('data migration failed', (error as Error).message)
    return json({ error: 'The import failed and nothing was saved. Try again; if it keeps failing, send the files to support.' }, 500)
  } finally {
    client.release()
  }
}

export const GET = withTenant(handleGET)
export const POST = withTenant(handlePOST)
