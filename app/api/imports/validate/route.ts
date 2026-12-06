import { NextResponse } from 'next/server'
import { pool } from '@/lib/db/index'
import { withTenant } from '@/lib/db/tenant-context'
import { apiAuthError, requireApiUser } from '@/lib/require-api-user'
import { canImport, contextFor, describe } from '@/lib/imports/api'
import { applyMapping, autoMap, checkRows, mappingProblems, maskRow, MAX_IMPORT_BYTES, MAX_IMPORT_ROWS, readSheet, sealRow, type Mapping } from '@/lib/imports/engine'
import { importType } from '@/lib/imports/registry'

export const dynamic = 'force-dynamic'

/**
 * Multipart: file, type, mapping (optional JSON: column key -> file header).
 * Reads the sheet, maps columns, validates every row, stores the batch and
 * returns the preview with row-wise errors. Nothing is imported yet.
 */
async function handlePOST(request: Request) {
  const user = await requireApiUser(request)
  if (!user) return apiAuthError(request)
  const form = await request.formData().catch(() => null)
  const type = importType(String(form?.get('type') ?? ''))
  if (!type) return NextResponse.json({ error: 'Choose what you are importing.' }, { status: 400 })
  if (!canImport(user, type)) return NextResponse.json({ error: `You need Import on ${type.surface}.` }, { status: 403 })
  const file = form?.get('file')
  if (!(file instanceof File) || !file.size) return NextResponse.json({ error: 'Choose an Excel file.' }, { status: 400 })
  if (file.size > MAX_IMPORT_BYTES) return NextResponse.json({ error: 'File is larger than 10 MB.' }, { status: 413 })
  if (!/\.(xlsx|xls|csv)$/i.test(file.name)) return NextResponse.json({ error: 'Upload an .xlsx, .xls or .csv file.' }, { status: 415 })

  let sheet: ReturnType<typeof readSheet>
  try { sheet = readSheet(Buffer.from(await file.arrayBuffer())) } catch (error) {
    return NextResponse.json({ error: `Could not read the file: ${(error as Error).message}` }, { status: 422 })
  }
  if (!sheet.rows.length) return NextResponse.json({ error: 'The sheet has a header row but no data rows.' }, { status: 422 })
  if (sheet.rows.length > MAX_IMPORT_ROWS) return NextResponse.json({ error: `At most ${MAX_IMPORT_ROWS} rows per file; this file has ${sheet.rows.length}.` }, { status: 413 })

  let mapping: Mapping = autoMap(type.columns, sheet.headers)
  const custom = form?.get('mapping')
  if (custom) {
    try { mapping = { ...mapping, ...(JSON.parse(String(custom)) as Mapping) } } catch { return NextResponse.json({ error: 'Mapping is not valid JSON.' }, { status: 400 }) }
  }
  const problems = mappingProblems(type, sheet.headers, mapping)
  if (problems.length) return NextResponse.json({ error: problems.join(' '), stage: 'mapping', headers: sheet.headers, mapping, type: describe(type) }, { status: 422 })

  const ctx = contextFor(user)
  const checked = await checkRows(type, applyMapping(type, sheet.headers, sheet.rows, mapping), ctx)
  const errorRows = checked.filter((r) => r.errors.length).length
  const stored = checked.map((r) => ({ ...r, values: sealRow(type, r.values) }))
  const { rows: [batch] } = await pool.query(
    `INSERT INTO data_import_batches (owner_user_id, import_type, file_name, status, mapping, total_rows, valid_rows, error_rows, rows, created_by)
     VALUES ($1, $2, $3, 'validated', $4, $5, $6, $7, $8, $9) RETURNING id`,
    [user.id, type.key, file.name.slice(0, 255), JSON.stringify(mapping), checked.length, checked.length - errorRows, errorRows, JSON.stringify(stored), user.email])
  return NextResponse.json({
    batchId: batch.id, type: describe(type), headers: sheet.headers, mapping,
    total: checked.length, valid: checked.length - errorRows, errors: errorRows,
    preview: stored.slice(0, 200).map((r) => ({ ...r, values: maskRow(r.values) })),
    errorRows: stored.filter((r) => r.errors.length).slice(0, 500).map((r) => ({ row: r.row, errors: r.errors })),
  })
}

export const POST = withTenant(handlePOST)
