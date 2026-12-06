import type { PoolClient } from 'pg'
import { z } from 'zod'
import { pool } from '@/lib/db/index'
import { mask, seal, unseal } from '@/lib/secure-fields'

/**
 * Employees of the current organisation (its own database). Records are
 * owned by the organisation's workspace owner id like every other module.
 * Aadhaar and bank account numbers are encrypted and only shown masked;
 * salary / bank / Aadhaar need the "Employee salary & bank" right.
 */

export const EMPLOYMENT_TYPES = ['Full-time', 'Part-time', 'Contract', 'Intern', 'Consultant', 'Temporary'] as const
export const EMPLOYEE_STATUSES = ['Active', 'On leave', 'Notice period', 'Resigned', 'Terminated', 'Inactive'] as const
export const PII_PURPOSE = 'employee-pii'

const text = (max: number) => z.string().trim().max(max).optional().transform((v) => v || null)
const realDate = (v: string) => { const d = new Date(`${v}T00:00:00Z`); return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v }
const date = z.union([z.literal(''), z.null(), z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must be YYYY-MM-DD').refine(realDate, 'Date is not a real calendar date')]).optional().transform((v) => v || null)
const uuid = z.union([z.literal(''), z.null(), z.string().uuid()]).optional().transform((v) => v || null)

export const employeeSchema = z.object({
  companyId: z.string().uuid('Choose the company'),
  employeeCode: z.string().trim().min(1, 'Employee ID is required').max(40).regex(/^[A-Za-z0-9][A-Za-z0-9/_.-]*$/, 'Employee ID: letters, digits, / _ . -'),
  fullName: z.string().trim().min(2, 'Name is required').max(200),
  email: z.union([z.literal(''), z.null(), z.string().trim().toLowerCase().email('Email is not valid').max(254)]).optional().transform((v) => v || null),
  mobile: z.union([z.literal(''), z.null(), z.string().trim().regex(/^[+0-9 ()-]{7,20}$/, 'Mobile number is not valid')]).optional().transform((v) => v || null),
  departmentId: uuid,
  designationId: uuid,
  joiningDate: date,
  leavingDate: date,
  employmentType: z.enum(EMPLOYMENT_TYPES).optional().default('Full-time'),
  reportingManagerId: uuid,
  status: z.enum(EMPLOYEE_STATUSES).optional().default('Active'),
  pan: z.union([z.literal(''), z.null(), z.string().trim().toUpperCase().regex(/^[A-Z]{5}[0-9]{4}[A-Z]$/, 'PAN format is AAAAA9999A')]).optional().transform((v) => v || null),
  dateOfBirth: date,
  gender: z.union([z.literal(''), z.null(), z.enum(['Male', 'Female', 'Other'])]).optional().transform((v) => v || null),
  address: text(500), city: text(100), state: text(100),
  pinCode: z.union([z.literal(''), z.null(), z.string().trim().regex(/^\d{6}$/, 'PIN code must be 6 digits')]).optional().transform((v) => v || null),
  emergencyContactName: text(200), emergencyContactRelation: text(60),
  emergencyContactPhone: z.union([z.literal(''), z.null(), z.string().trim().regex(/^[+0-9 ()-]{7,20}$/, 'Emergency phone is not valid')]).optional().transform((v) => v || null),
  notes: text(2000),
  // Sensitive: only applied when the caller has "Employee salary & bank" (Edit).
  salaryCtcAnnual: z.union([z.literal(''), z.null(), z.coerce.number().min(0).max(1e11)]).optional().transform((v) => (v === '' || v === null || v === undefined ? null : Number(v))),
  salaryNotes: text(1000),
  bankAccountName: text(200), bankName: text(200),
  bankIfsc: z.union([z.literal(''), z.null(), z.string().trim().toUpperCase().regex(/^[A-Z]{4}0[A-Z0-9]{6}$/, 'IFSC format is ABCD0123456')]).optional().transform((v) => v || null),
  /** Full number; empty = keep the saved one. */
  bankAccountNumber: z.union([z.literal(''), z.null(), z.string().trim().regex(/^\d{6,20}$/, 'Bank account number: 6-20 digits')]).optional().transform((v) => v || null),
  /** Full Aadhaar; empty = keep the saved one. */
  aadhaar: z.union([z.null(), z.string()]).optional().transform((v) => (v ? v.replace(/[\s-]/g, '') : null))
    .refine((v) => v === null || /^\d{12}$/.test(v), 'Aadhaar must be 12 digits'),
}).refine((v) => !v.leavingDate || !v.joiningDate || v.leavingDate >= v.joiningDate, { message: 'Leaving date is before the joining date', path: ['leavingDate'] })
export type EmployeeInput = z.infer<typeof employeeSchema>

export type Access = { canSensitiveView: boolean; canSensitiveEdit: boolean }

type Queryable = Pick<PoolClient, 'query'>

export class EmployeeError extends Error {
  constructor(message: string, public status = 400) { super(message) }
}

/** Company, department, designation and manager must belong to this organisation. */
async function checkReferences(db: Queryable, owner: string, input: EmployeeInput, selfId?: string) {
  const { rows: [refs] } = await db.query<{ company: boolean; department: boolean; designation: boolean; manager: boolean }>(
    `SELECT EXISTS (SELECT 1 FROM organization_master_companies WHERE id = $2 AND owner_user_id = $1) AS company,
            ($3::uuid IS NULL OR EXISTS (SELECT 1 FROM hr_departments WHERE id = $3 AND owner_user_id = $1)) AS department,
            ($4::uuid IS NULL OR EXISTS (SELECT 1 FROM hr_designations WHERE id = $4 AND owner_user_id = $1)) AS designation,
            ($5::uuid IS NULL OR EXISTS (SELECT 1 FROM hr_employees WHERE id = $5 AND owner_user_id = $1)) AS manager`,
    [owner, input.companyId, input.departmentId, input.designationId, input.reportingManagerId])
  if (!refs.company) throw new EmployeeError('Company not found in this organisation.')
  if (!refs.department) throw new EmployeeError('Department not found.')
  if (!refs.designation) throw new EmployeeError('Designation not found.')
  if (!refs.manager) throw new EmployeeError('Reporting manager not found.')
  if (selfId && input.reportingManagerId) {
    if (input.reportingManagerId === selfId) throw new EmployeeError('An employee cannot report to themselves.')
    // No loops in the reporting line.
    const { rows } = await db.query(
      `WITH RECURSIVE chain AS (SELECT id, reporting_manager_id FROM hr_employees WHERE id = $1
         UNION SELECT e.id, e.reporting_manager_id FROM hr_employees e JOIN chain c ON e.id = c.reporting_manager_id)
       SELECT 1 FROM chain WHERE id = $2 LIMIT 1`, [input.reportingManagerId, selfId])
    if (rows.length) throw new EmployeeError('This reporting manager would create a loop in the reporting line.')
  }
}

function duplicateMessage(error: unknown): string | null {
  const e = error as { code?: string; constraint?: string }
  if (e.code !== '23505') return null
  if (e.constraint?.includes('email')) return 'Another employee already uses this email.'
  return 'Another employee already has this Employee ID.'
}

export async function logActivity(db: Queryable, owner: string, employeeId: string, code: string | null, action: string, actor: string, detail?: unknown) {
  await db.query('INSERT INTO hr_employee_activity (owner_user_id, employee_id, employee_code, action, actor_email, detail) VALUES ($1, $2, $3, $4, $5, $6)',
    [owner, employeeId, code, action, actor, detail === undefined ? null : JSON.stringify(detail)])
}

const BASE_COLUMNS: Array<[keyof EmployeeInput, string]> = [
  ['companyId', 'company_id'], ['employeeCode', 'employee_code'], ['fullName', 'full_name'], ['email', 'email'], ['mobile', 'mobile'],
  ['departmentId', 'department_id'], ['designationId', 'designation_id'], ['joiningDate', 'joining_date'], ['leavingDate', 'leaving_date'],
  ['employmentType', 'employment_type'], ['reportingManagerId', 'reporting_manager_id'], ['status', 'status'], ['pan', 'pan'],
  ['dateOfBirth', 'date_of_birth'], ['gender', 'gender'], ['address', 'address'], ['city', 'city'], ['state', 'state'], ['pinCode', 'pin_code'],
  ['emergencyContactName', 'emergency_contact_name'], ['emergencyContactRelation', 'emergency_contact_relation'],
  ['emergencyContactPhone', 'emergency_contact_phone'], ['notes', 'notes'],
]
const SENSITIVE_COLUMNS: Array<[keyof EmployeeInput, string]> = [
  ['salaryCtcAnnual', 'salary_ctc_annual'], ['salaryNotes', 'salary_notes'], ['bankAccountName', 'bank_account_name'], ['bankName', 'bank_name'], ['bankIfsc', 'bank_ifsc'],
]

function values(input: EmployeeInput, access: Access) {
  const pairs: Array<[string, unknown]> = BASE_COLUMNS.map(([key, column]) => [column, input[key]])
  if (access.canSensitiveEdit) {
    for (const [key, column] of SENSITIVE_COLUMNS) pairs.push([column, input[key]])
    if (input.bankAccountNumber) pairs.push(['bank_account_enc', seal(PII_PURPOSE, input.bankAccountNumber)], ['bank_account_last4', input.bankAccountNumber.slice(-4)])
    if (input.aadhaar) pairs.push(['aadhaar_enc', seal(PII_PURPOSE, input.aadhaar)], ['aadhaar_last4', input.aadhaar.slice(-4)])
  }
  return pairs
}

export async function createEmployee(db: Queryable, owner: string, actor: string, input: EmployeeInput, access: Access): Promise<string> {
  await checkReferences(db, owner, input)
  const pairs = values(input, access)
  try {
    const { rows: [row] } = await db.query<{ id: string }>(
      `INSERT INTO hr_employees (owner_user_id, created_by, ${pairs.map(([c]) => c).join(', ')})
       VALUES ($1, $2, ${pairs.map((_p, i) => `$${i + 3}`).join(', ')}) RETURNING id`,
      [owner, actor, ...pairs.map(([, v]) => v)])
    await logActivity(db, owner, row.id, input.employeeCode, 'created', actor, { company: input.companyId, status: input.status })
    return row.id
  } catch (error) {
    const duplicate = duplicateMessage(error)
    if (duplicate) throw new EmployeeError(duplicate, 409)
    throw error
  }
}

export async function updateEmployee(db: Queryable, owner: string, actor: string, id: string, input: EmployeeInput, access: Access) {
  const { rows: [before] } = await db.query('SELECT * FROM hr_employees WHERE id = $1 AND owner_user_id = $2', [id, owner])
  if (!before) throw new EmployeeError('Employee not found.', 404)
  await checkReferences(db, owner, input, id)
  const pairs = values(input, access)
  try {
    await db.query(`UPDATE hr_employees SET ${pairs.map(([c], i) => `${c} = $${i + 3}`).join(', ')}, updated_by = $${pairs.length + 3}, updated_at = now() WHERE id = $1 AND owner_user_id = $2`,
      [id, owner, ...pairs.map(([, v]) => v), actor])
  } catch (error) {
    const duplicate = duplicateMessage(error)
    if (duplicate) throw new EmployeeError(duplicate, 409)
    throw error
  }
  // History: which fields changed (sensitive values are never written to the log).
  const changed = pairs.filter(([column, value]) => {
    if (['bank_account_enc', 'aadhaar_enc'].includes(column)) return true
    const old = before[column]
    const oldText = old instanceof Date ? old.toISOString().slice(0, 10) : old === null || old === undefined ? null : String(old)
    const newText = value === null || value === undefined ? null : String(value)
    return oldText !== newText && !(oldText !== null && newText !== null && Number(oldText) === Number(newText) && !Number.isNaN(Number(oldText)))
  }).map(([column]) => column).filter((column) => !column.endsWith('_last4'))
  if (changed.length) {
    const sensitive = new Set(['salary_ctc_annual', 'salary_notes', 'bank_account_enc', 'aadhaar_enc', 'bank_account_name', 'bank_name', 'bank_ifsc'])
    const detail = Object.fromEntries(changed.map((column) => [column, sensitive.has(column) ? 'changed' : { from: before[column] instanceof Date ? (before[column] as Date).toISOString().slice(0, 10) : before[column], to: pairs.find(([c]) => c === column)?.[1] }]))
    await logActivity(db, owner, id, input.employeeCode, 'updated', actor, detail)
  }
}

export type EmployeeRow = Record<string, unknown>

/** Shapes a row for the API: sensitive fields masked, or removed without the right. */
export function present(row: EmployeeRow, access: Access): EmployeeRow {
  const out: EmployeeRow = { ...row }
  delete out.bank_account_enc
  delete out.aadhaar_enc
  out.aadhaar_masked = mask(row.aadhaar_last4 as string | null)
  out.bank_account_masked = row.bank_account_last4 ? `XXXXXX${row.bank_account_last4}` : null
  if (!access.canSensitiveView) {
    for (const key of ['salary_ctc_annual', 'salary_notes', 'bank_account_name', 'bank_name', 'bank_ifsc', 'bank_account_masked', 'aadhaar_masked', 'aadhaar_last4', 'bank_account_last4']) delete out[key]
    out.sensitiveHidden = true
  }
  return out
}

/** Full Aadhaar / bank account for one employee (audited by the caller). */
export async function revealField(owner: string, id: string, field: 'aadhaar' | 'bank'): Promise<string | null> {
  const column = field === 'aadhaar' ? 'aadhaar_enc' : 'bank_account_enc'
  const { rows: [row] } = await pool.query(`SELECT ${column} AS v FROM hr_employees WHERE id = $1 AND owner_user_id = $2`, [id, owner])
  if (!row) throw new EmployeeError('Employee not found.', 404)
  return row.v ? unseal(PII_PURPOSE, row.v) : null
}

export const EMPLOYEE_SELECT = `
  SELECT e.*, to_char(e.joining_date, 'YYYY-MM-DD') AS joining_date, to_char(e.leaving_date, 'YYYY-MM-DD') AS leaving_date,
    to_char(e.date_of_birth, 'YYYY-MM-DD') AS date_of_birth, e.salary_ctc_annual::float AS salary_ctc_annual,
    c.legal_name AS company_name, c.company_code, d.name AS department_name, g.name AS designation_name,
    m.full_name AS manager_name, m.employee_code AS manager_code
  FROM hr_employees e
  JOIN organization_master_companies c ON c.id = e.company_id
  LEFT JOIN hr_departments d ON d.id = e.department_id
  LEFT JOIN hr_designations g ON g.id = e.designation_id
  LEFT JOIN hr_employees m ON m.id = e.reporting_manager_id`

const SORTS: Record<string, string> = {
  code: 'e.employee_code', name: 'lower(e.full_name)', company: 'lower(c.legal_name)', department: 'lower(d.name)', designation: 'lower(g.name)',
  joining: 'e.joining_date', status: 'e.status', created: 'e.created_at',
}

export async function listEmployees(owner: string, params: URLSearchParams, limitAll = false) {
  const where = ['e.owner_user_id = $1']
  const values: unknown[] = [owner]
  const add = (sqlText: string, value: unknown) => { values.push(value); where.push(sqlText.replace('?', `$${values.length}`)) }
  const q = params.get('q')?.trim().toLowerCase()
  if (q) add(`lower(concat_ws(' ', e.employee_code, e.full_name, e.email, e.mobile, e.pan)) LIKE ?`, `%${q}%`)
  for (const [param, column] of [['companyId', 'e.company_id'], ['departmentId', 'e.department_id'], ['designationId', 'e.designation_id']] as const) {
    const value = params.get(param)
    if (value && /^[0-9a-f-]{36}$/i.test(value)) add(`${column} = ?`, value)
  }
  const status = params.get('status')
  if (status && (EMPLOYEE_STATUSES as readonly string[]).includes(status)) add('e.status = ?', status)
  const type = params.get('employmentType')
  if (type && (EMPLOYMENT_TYPES as readonly string[]).includes(type)) add('e.employment_type = ?', type)
  const sort = SORTS[params.get('sort') ?? 'code'] ?? SORTS.code
  const dir = params.get('dir') === 'desc' ? 'DESC' : 'ASC'
  const pageSize = limitAll ? 50_000 : Math.min(Math.max(Number(params.get('pageSize')) || 25, 1), 500)
  const page = limitAll ? 1 : Math.max(Number(params.get('page')) || 1, 1)
  const whereSql = where.join(' AND ')
  const { rows: [{ total }] } = await pool.query<{ total: number }>(
    `SELECT count(*)::int AS total FROM hr_employees e JOIN organization_master_companies c ON c.id = e.company_id
     LEFT JOIN hr_departments d ON d.id = e.department_id LEFT JOIN hr_designations g ON g.id = e.designation_id WHERE ${whereSql}`, values)
  const { rows } = await pool.query(`${EMPLOYEE_SELECT} WHERE ${whereSql} ORDER BY ${sort} ${dir} NULLS LAST, e.employee_code LIMIT ${pageSize} OFFSET ${(page - 1) * pageSize}`, values)
  return { rows, total, page, pageSize }
}
