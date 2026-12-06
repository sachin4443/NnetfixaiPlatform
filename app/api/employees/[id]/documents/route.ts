import { NextResponse } from 'next/server'
import { pool } from '@/lib/db/index'
import { withTenant } from '@/lib/db/tenant-context'
import { apiAuthError, hasRight } from '@/lib/require-api-user'
import { del, get, put } from '@/lib/storage'
import { requireHrUser, UUID } from '@/lib/hr/api'
import { logActivity } from '@/lib/hr/employees'
import { DOCUMENT_TYPES, looksLike, MAX_DOCUMENT_BYTES, orgFolder, safeFileName } from '@/lib/hr/files'

export const dynamic = 'force-dynamic'
type Params = { params: Promise<{ id: string }> }

async function employee(id: string, owner: string) {
  if (!UUID.test(id)) return null
  const { rows: [row] } = await pool.query('SELECT id, employee_code FROM hr_employees WHERE id = $1 AND owner_user_id = $2', [id, owner])
  return row ?? null
}

/** Download one document: ?docId= */
async function handleGET(request: Request, { params }: Params) {
  const user = await requireHrUser(request)
  if (!user) return apiAuthError(request)
  const { id } = await params
  const docId = new URL(request.url).searchParams.get('docId') ?? ''
  if (!(await employee(id, user.id)) || !UUID.test(docId)) return NextResponse.json({ error: 'Document not found.' }, { status: 404 })
  const { rows: [doc] } = await pool.query('SELECT file_name, storage_path, content_type FROM hr_employee_documents WHERE id = $1 AND employee_id = $2', [docId, id])
  if (!doc) return NextResponse.json({ error: 'Document not found.' }, { status: 404 })
  const file = await get(doc.storage_path)
  if (!file?.stream) return NextResponse.json({ error: 'The file is missing from storage.' }, { status: 410 })
  return new Response(file.stream, { headers: { 'Content-Type': doc.content_type ?? 'application/octet-stream', 'Content-Disposition': `attachment; filename="${safeFileName(doc.file_name)}"`, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } })
}

/** Upload: multipart form with file, documentType, expiryDate (optional). */
async function handlePOST(request: Request, { params }: Params) {
  const user = await requireHrUser(request)
  if (!user) return apiAuthError(request)
  const { id } = await params
  const emp = await employee(id, user.id)
  if (!emp) return NextResponse.json({ error: 'Employee not found.' }, { status: 404 })
  const form = await request.formData().catch(() => null)
  const file = form?.get('file')
  if (!(file instanceof File) || file.size === 0) return NextResponse.json({ error: 'Choose a file.' }, { status: 400 })
  if (file.size > MAX_DOCUMENT_BYTES) return NextResponse.json({ error: 'File is larger than 15 MB.' }, { status: 413 })
  const type = file.type || 'application/octet-stream'
  const buffer = Buffer.from(await file.arrayBuffer())
  if (!DOCUMENT_TYPES.includes(type) || !looksLike(buffer, type)) return NextResponse.json({ error: 'Allowed: PDF, JPG, PNG, WEBP, Word, Excel, text. The file content must match its type.' }, { status: 415 })
  const documentType = String(form?.get('documentType') ?? 'Other').trim().slice(0, 80) || 'Other'
  const expiry = String(form?.get('expiryDate') ?? '').trim()
  if (expiry && !/^\d{4}-\d{2}-\d{2}$/.test(expiry)) return NextResponse.json({ error: 'Expiry date must be YYYY-MM-DD.' }, { status: 400 })
  const stored = await put(`${orgFolder()}/employees/${id}/${safeFileName(file.name)}`, buffer, { access: 'private', addRandomSuffix: true, contentType: type })
  const { rows: [doc] } = await pool.query(
    `INSERT INTO hr_employee_documents (employee_id, document_type, file_name, storage_path, content_type, size_bytes, expiry_date, uploaded_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
    [id, documentType, file.name.slice(0, 255), stored.pathname, type, file.size, expiry || null, user.email])
  await logActivity(pool, user.id, id, emp.employee_code, 'document_uploaded', user.email, { documentType, fileName: file.name })
  return NextResponse.json({ id: doc.id }, { status: 201 })
}

/** ?docId= ; needs Delete on Employee records. */
async function handleDELETE(request: Request, { params }: Params) {
  const user = await requireHrUser(request)
  if (!user) return apiAuthError(request)
  const { id } = await params
  const docId = new URL(request.url).searchParams.get('docId') ?? ''
  const emp = await employee(id, user.id)
  if (!emp || !UUID.test(docId)) return NextResponse.json({ error: 'Document not found.' }, { status: 404 })
  if (!hasRight(user, 'Employee records', 'delete')) return NextResponse.json({ error: 'You need Delete on Employee records.' }, { status: 403 })
  const { rows: [doc] } = await pool.query('DELETE FROM hr_employee_documents WHERE id = $1 AND employee_id = $2 RETURNING storage_path, file_name, document_type', [docId, id])
  if (!doc) return NextResponse.json({ error: 'Document not found.' }, { status: 404 })
  await del(doc.storage_path).catch(() => {})
  await logActivity(pool, user.id, id, emp.employee_code, 'document_deleted', user.email, { documentType: doc.document_type, fileName: doc.file_name })
  return NextResponse.json({ deleted: true })
}

export const GET = withTenant(handleGET)
export const POST = withTenant(handlePOST)
export const DELETE = withTenant(handleDELETE)
