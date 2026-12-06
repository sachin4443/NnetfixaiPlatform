import { NextResponse } from 'next/server'
import { pool } from '@/lib/db/index'
import { withTenant } from '@/lib/db/tenant-context'
import { apiAuthError } from '@/lib/require-api-user'
import { del } from '@/lib/storage'
import { hrError, requireHrUser, UUID, zodError } from '@/lib/hr/api'
import { EMPLOYEE_SELECT, employeeSchema, logActivity, present, updateEmployee } from '@/lib/hr/employees'

export const dynamic = 'force-dynamic'
type Params = { params: Promise<{ id: string }> }

/** Profile: employee, documents, team (direct reports), activity history. */
async function handleGET(request: Request, { params }: Params) {
  const user = await requireHrUser(request)
  if (!user) return apiAuthError(request)
  const { id } = await params
  if (!UUID.test(id)) return NextResponse.json({ error: 'Employee not found.' }, { status: 404 })
  const { rows: [employee] } = await pool.query(`${EMPLOYEE_SELECT} WHERE e.id = $1 AND e.owner_user_id = $2`, [id, user.id])
  if (!employee) return NextResponse.json({ error: 'Employee not found.' }, { status: 404 })
  const { rows: documents } = await pool.query(
    `SELECT id, document_type AS "documentType", file_name AS "fileName", content_type AS "contentType", size_bytes::int AS size,
       to_char(expiry_date, 'YYYY-MM-DD') AS "expiryDate", uploaded_by AS "uploadedBy", uploaded_at AS "uploadedAt"
     FROM hr_employee_documents WHERE employee_id = $1 ORDER BY uploaded_at DESC`, [id])
  const { rows: reports } = await pool.query('SELECT id, employee_code, full_name, status FROM hr_employees WHERE reporting_manager_id = $1 AND owner_user_id = $2 ORDER BY full_name', [id, user.id])
  const { rows: activity } = await pool.query('SELECT action, actor_email AS actor, detail, created_at AS "createdAt" FROM hr_employee_activity WHERE employee_id = $1 AND owner_user_id = $2 ORDER BY created_at DESC LIMIT 200', [id, user.id])
  return NextResponse.json({ employee: present(employee, user.sensitive), documents, reports, activity, sensitive: user.sensitive })
}

async function handlePATCH(request: Request, { params }: Params) {
  const user = await requireHrUser(request)
  if (!user) return apiAuthError(request)
  const { id } = await params
  if (!UUID.test(id)) return NextResponse.json({ error: 'Employee not found.' }, { status: 404 })
  const parsed = employeeSchema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return zodError(parsed.error)
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    await updateEmployee(client, user.id, user.email, id, parsed.data, user.sensitive)
    await client.query('COMMIT')
    return NextResponse.json({ saved: true })
  } catch (error) {
    await client.query('ROLLBACK')
    return hrError(error)
  } finally {
    client.release()
  }
}

/** Deletes the employee and their documents. Refused while others report to them. History is kept. */
async function handleDELETE(request: Request, { params }: Params) {
  const user = await requireHrUser(request)
  if (!user) return apiAuthError(request)
  const { id } = await params
  if (!UUID.test(id)) return NextResponse.json({ error: 'Employee not found.' }, { status: 404 })
  const { rows: [employee] } = await pool.query('SELECT employee_code, full_name, photo_path FROM hr_employees WHERE id = $1 AND owner_user_id = $2', [id, user.id])
  if (!employee) return NextResponse.json({ error: 'Employee not found.' }, { status: 404 })
  const { rows: reports } = await pool.query('SELECT count(*)::int AS n FROM hr_employees WHERE reporting_manager_id = $1', [id])
  if (reports[0].n) return NextResponse.json({ error: `${reports[0].n} employee(s) report to ${employee.full_name}. Change their reporting manager first, or set this employee's status to Inactive.` }, { status: 409 })
  const { rows: documents } = await pool.query<{ storage_path: string }>('SELECT storage_path FROM hr_employee_documents WHERE employee_id = $1', [id])
  await pool.query('DELETE FROM hr_employees WHERE id = $1 AND owner_user_id = $2', [id, user.id])
  await logActivity(pool, user.id, id, employee.employee_code, 'deleted', user.email, { name: employee.full_name, documents: documents.length })
  const files = [...documents.map((d) => d.storage_path), ...(employee.photo_path ? [employee.photo_path] : [])]
  if (files.length) await del(files).catch(() => {})
  return NextResponse.json({ deleted: true })
}

export const GET = withTenant(handleGET)
export const PATCH = withTenant(handlePATCH)
export const DELETE = withTenant(handleDELETE)
