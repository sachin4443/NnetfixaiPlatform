import { NextResponse } from 'next/server'
import { activeGroupId } from '@/lib/groups/business-groups'
import { z } from 'zod'
import { pool } from '@/lib/db/index'
import { withTenant } from '@/lib/db/tenant-context'
import { apiAuthError } from '@/lib/require-api-user'
import { requireHrUser, UUID, zodError } from '@/lib/hr/api'

export const dynamic = 'force-dynamic'

const TABLE = { department: 'hr_departments', designation: 'hr_designations' } as const
const kindSchema = z.enum(['department', 'designation'])
const masterSchema = z.object({
  kind: kindSchema,
  code: z.string().trim().min(1, 'Code is required').max(20, 'Code: at most 20 characters').regex(/^[A-Za-z0-9_-]+$/, 'Code: letters, digits, - and _ only').transform((v) => v.toUpperCase()),
  name: z.string().trim().min(2, 'Name is required').max(120),
  description: z.string().trim().max(500).optional().nullable(),
  level: z.coerce.number().int().min(0).max(99).optional().nullable(),
  isActive: z.boolean().optional(),
})

function conflict(error: unknown) {
  if ((error as { code?: string }).code === '23505') return NextResponse.json({ error: 'That code or name is already used.' }, { status: 409 })
  throw error
}

/** Departments, designations (with employee counts) and the organisation's companies, for forms and filters. */
async function handleGET(request: Request) {
  const user = await requireHrUser(request)
  if (!user) return apiAuthError(request)
  const groupId = await activeGroupId(request, user.id)
  const [departments, designations, companies] = await Promise.all([
    pool.query(`SELECT d.id, d.code, d.name, d.description, d.is_active, (SELECT count(*)::int FROM hr_employees e WHERE e.department_id = d.id) AS employees
                FROM hr_departments d WHERE d.owner_user_id = $1 ORDER BY d.name`, [user.id]),
    pool.query(`SELECT g.id, g.code, g.name, g.level, g.is_active, (SELECT count(*)::int FROM hr_employees e WHERE e.designation_id = g.id) AS employees
                FROM hr_designations g WHERE g.owner_user_id = $1 ORDER BY g.level NULLS LAST, g.name`, [user.id]),
    pool.query(`SELECT id, company_code, legal_name, status FROM organization_master_companies WHERE owner_user_id = $1 AND ($2::uuid IS NULL OR business_group_id = $2) ORDER BY legal_name`, [user.id, groupId]),
  ])
  return NextResponse.json({ departments: departments.rows, designations: designations.rows, companies: companies.rows })
}

async function handlePOST(request: Request) {
  const user = await requireHrUser(request)
  if (!user) return apiAuthError(request)
  const parsed = masterSchema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return zodError(parsed.error)
  const m = parsed.data
  try {
    const { rows: [row] } = m.kind === 'department'
      ? await pool.query('INSERT INTO hr_departments (owner_user_id, code, name, description, created_by) VALUES ($1, $2, $3, $4, $5) RETURNING id', [user.id, m.code, m.name, m.description || null, user.email])
      : await pool.query('INSERT INTO hr_designations (owner_user_id, code, name, level, created_by) VALUES ($1, $2, $3, $4, $5) RETURNING id', [user.id, m.code, m.name, m.level ?? null, user.email])
    return NextResponse.json({ id: row.id }, { status: 201 })
  } catch (error) { return conflict(error) }
}

async function handlePATCH(request: Request) {
  const user = await requireHrUser(request)
  if (!user) return apiAuthError(request)
  const body = await request.json().catch(() => null)
  const parsed = masterSchema.safeParse(body)
  if (!parsed.success) return zodError(parsed.error)
  const id = String(body?.id ?? '')
  if (!UUID.test(id)) return NextResponse.json({ error: 'Record not found.' }, { status: 404 })
  const m = parsed.data
  try {
    const { rowCount } = m.kind === 'department'
      ? await pool.query('UPDATE hr_departments SET code = $3, name = $4, description = $5, is_active = $6, updated_at = now() WHERE id = $1 AND owner_user_id = $2', [id, user.id, m.code, m.name, m.description || null, m.isActive ?? true])
      : await pool.query('UPDATE hr_designations SET code = $3, name = $4, level = $5, is_active = $6, updated_at = now() WHERE id = $1 AND owner_user_id = $2', [id, user.id, m.code, m.name, m.level ?? null, m.isActive ?? true])
    if (!rowCount) return NextResponse.json({ error: 'Record not found.' }, { status: 404 })
    return NextResponse.json({ saved: true })
  } catch (error) { return conflict(error) }
}

/** ?kind=department|designation&id= ; refused while employees still use it. */
async function handleDELETE(request: Request) {
  const user = await requireHrUser(request)
  if (!user) return apiAuthError(request)
  const params = new URL(request.url).searchParams
  const kind = kindSchema.safeParse(params.get('kind'))
  const id = params.get('id') ?? ''
  if (!kind.success || !UUID.test(id)) return NextResponse.json({ error: 'Record not found.' }, { status: 404 })
  const column = kind.data === 'department' ? 'department_id' : 'designation_id'
  const { rows: [{ n }] } = await pool.query(`SELECT count(*)::int AS n FROM hr_employees WHERE ${column} = $1`, [id])
  if (n > 0) return NextResponse.json({ error: `${n} employee(s) still use this ${kind.data}. Move them first, or mark it inactive.` }, { status: 409 })
  const { rowCount } = await pool.query(`DELETE FROM ${TABLE[kind.data]} WHERE id = $1 AND owner_user_id = $2`, [id, user.id])
  if (!rowCount) return NextResponse.json({ error: 'Record not found.' }, { status: 404 })
  return NextResponse.json({ deleted: true })
}

export const GET = withTenant(handleGET)
export const POST = withTenant(handlePOST)
export const PATCH = withTenant(handlePATCH)
export const DELETE = withTenant(handleDELETE)
