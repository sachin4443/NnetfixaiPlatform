import { NextResponse } from 'next/server'
import { pool } from '@/lib/db/index'
import { withTenant } from '@/lib/db/tenant-context'
import { apiAuthError } from '@/lib/require-api-user'
import { hrError, requireHrUser, zodError } from '@/lib/hr/api'
import { createEmployee, employeeSchema, listEmployees, present } from '@/lib/hr/employees'

export const dynamic = 'force-dynamic'

/** Employees list: ?q=&companyId=&departmentId=&designationId=&status=&employmentType=&sort=&dir=&page=&pageSize= */
async function handleGET(request: Request) {
  const user = await requireHrUser(request)
  if (!user) return apiAuthError(request)
  const result = await listEmployees(user.id, new URL(request.url).searchParams)
  const { rows: [counts] } = await pool.query(
    `SELECT count(*)::int AS total, count(*) FILTER (WHERE status = 'Active')::int AS active,
       count(*) FILTER (WHERE status IN ('On leave', 'Notice period'))::int AS attention,
       count(*) FILTER (WHERE joining_date >= date_trunc('month', current_date))::int AS joined_this_month
     FROM hr_employees WHERE owner_user_id = $1`, [user.id])
  return NextResponse.json({ ...result, rows: result.rows.map((row) => present(row, user.sensitive)), counts, sensitive: user.sensitive })
}

async function handlePOST(request: Request) {
  const user = await requireHrUser(request)
  if (!user) return apiAuthError(request)
  const parsed = employeeSchema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return zodError(parsed.error)
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    const id = await createEmployee(client, user.id, user.email, parsed.data, user.sensitive)
    await client.query('COMMIT')
    return NextResponse.json({ id }, { status: 201 })
  } catch (error) {
    await client.query('ROLLBACK')
    return hrError(error)
  } finally {
    client.release()
  }
}

export const GET = withTenant(handleGET)
export const POST = withTenant(handlePOST)
