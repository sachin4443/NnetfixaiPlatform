import type { PoolClient } from 'pg'
import { companySchema } from '@/lib/organization-master-validation'
import { createEmployee, employeeSchema, EmployeeError, type Access } from '@/lib/hr/employees'
import { gstinProblem } from '@/lib/validators/gstin'
import { DEFAULT_ROLES } from '@/lib/user-rights-catalog'

/**
 * Reusable Excel import: one definition per import type. The wizard, the
 * template, validation, duplicate checks and the transactional commit all
 * work from these definitions, so adding a master means adding one entry here.
 */

export type ColumnType = 'text' | 'date' | 'number'
export type ColumnDef = { key: string; label: string; required?: boolean; aliases?: string[]; example?: string; help?: string; type?: ColumnType; sensitive?: boolean }
export type ImportContext = { owner: string; actor: string; sensitive: Access; maxCompanies: number | null; /** Group chosen at the top: new companies join it. */ businessGroupId?: string | null }
export type RawRow = Record<string, string>
/** One checked row: errors (empty = valid) and the value the insert uses. */
export type Checked = { errors: string[]; value?: unknown }

export type ImportType = {
  key: string
  label: string
  description: string
  /** Rights surface: the user needs Import on it. */
  surface: string
  columns: ColumnDef[]
  /** Checks every row against the file itself and the organisation's data. */
  check(rows: RawRow[], ctx: ImportContext, db: Pick<PoolClient, 'query'>): Promise<Checked[]>
  insert(db: PoolClient, value: unknown, ctx: ImportContext): Promise<void>
  /** Work after all rows are in (e.g. reporting managers that are in the same file). */
  after?(db: PoolClient, inserted: unknown[], ctx: ImportContext): Promise<string[]>
}

const lower = (v: string | undefined) => (v ?? '').trim().toLowerCase()

/** Marks the second and later rows that repeat a value (case-insensitive). */
function flagDuplicates(rows: RawRow[], results: Checked[], key: string, label: string) {
  const seen = new Map<string, number>()
  rows.forEach((row, i) => {
    const value = lower(row[key])
    if (!value) return
    const first = seen.get(value)
    if (first !== undefined) results[i].errors.push(`${label} "${row[key]}" is repeated (first at row ${first + 2}).`)
    else seen.set(value, i)
  })
}

function zodMessages(error: { issues: Array<{ path: PropertyKey[]; message: string }> }, labels: Record<string, string>) {
  return error.issues.map((issue) => {
    const field = labels[String(issue.path[0] ?? '')]
    return field && !issue.message.toLowerCase().includes(field.toLowerCase()) ? `${field}: ${issue.message}` : issue.message
  })
}

// ── Departments / designations ─────────────────────────────────────────────

function simpleMaster(kind: 'department' | 'designation'): ImportType {
  const table = kind === 'department' ? 'hr_departments' : 'hr_designations'
  const extra: ColumnDef = kind === 'department'
    ? { key: 'description', label: 'Description', example: 'Accounts, audit and treasury' }
    : { key: 'level', label: 'Level', type: 'number', example: '3', help: 'Number 0-99 (seniority)' }
  return {
    key: `${kind}s`,
    label: kind === 'department' ? 'Departments' : 'Designations',
    description: kind === 'department' ? 'Department master used by employees.' : 'Designation master used by employees.',
    surface: 'Employee records',
    columns: [
      { key: 'code', label: 'Code', required: true, example: kind === 'department' ? 'FIN' : 'MGR', help: 'Letters, digits, - and _ ; unique' },
      { key: 'name', label: 'Name', required: true, example: kind === 'department' ? 'Finance' : 'Manager' },
      extra,
    ],
    async check(rows, ctx, db) {
      const { rows: existing } = await db.query(`SELECT lower(code) AS code, lower(name) AS name FROM ${table} WHERE owner_user_id = $1`, [ctx.owner])
      const codes = new Set(existing.map((r) => r.code)), names = new Set(existing.map((r) => r.name))
      const results = rows.map((row): Checked => {
        const errors: string[] = []
        const code = (row.code ?? '').trim().toUpperCase(), name = (row.name ?? '').trim()
        if (!code) errors.push('Code is required.')
        else if (!/^[A-Z0-9_-]{1,20}$/.test(code)) errors.push('Code: up to 20 letters, digits, - or _.')
        else if (codes.has(code.toLowerCase())) errors.push(`Code ${code} already exists.`)
        if (name.length < 2) errors.push('Name is required.')
        else if (names.has(name.toLowerCase())) errors.push(`${name} already exists.`)
        let level: number | null = null
        if (kind === 'designation' && row.level?.trim()) {
          level = Number(row.level)
          if (!Number.isInteger(level) || level < 0 || level > 99) errors.push('Level must be a whole number 0-99.')
        }
        return { errors, value: { code, name, description: row.description?.trim() || null, level } }
      })
      flagDuplicates(rows, results, 'code', 'Code')
      flagDuplicates(rows, results, 'name', 'Name')
      return results
    },
    async insert(db, value, ctx) {
      const v = value as { code: string; name: string; description: string | null; level: number | null }
      if (kind === 'department') await db.query('INSERT INTO hr_departments (owner_user_id, code, name, description, created_by) VALUES ($1, $2, $3, $4, $5)', [ctx.owner, v.code, v.name, v.description, ctx.actor])
      else await db.query('INSERT INTO hr_designations (owner_user_id, code, name, level, created_by) VALUES ($1, $2, $3, $4, $5)', [ctx.owner, v.code, v.name, v.level, ctx.actor])
    },
  }
}

// ── Employees ──────────────────────────────────────────────────────────────

const EMPLOYEE_LABELS: Record<string, string> = {}
const employeeColumns: ColumnDef[] = [
  { key: 'employeeCode', label: 'Employee ID', required: true, aliases: ['emp id', 'employee code', 'emp code'], example: 'EMP001' },
  { key: 'fullName', label: 'Full name', required: true, aliases: ['name', 'employee name'], example: 'Asha Verma' },
  { key: 'company', label: 'Company code', required: true, aliases: ['company', 'company name'], example: 'MARG01', help: 'Company code (or exact legal name) from Organisation master' },
  { key: 'email', label: 'Email', aliases: ['email id', 'e-mail'], example: 'asha@example.com' },
  { key: 'mobile', label: 'Mobile', aliases: ['phone', 'mobile no', 'mobile number'], example: '9876543210' },
  { key: 'department', label: 'Department', aliases: ['department code', 'dept'], example: 'FIN', help: 'Department code or name (must exist)' },
  { key: 'designation', label: 'Designation', aliases: ['designation code'], example: 'MGR', help: 'Designation code or name (must exist)' },
  { key: 'joiningDate', label: 'Joining date', type: 'date', aliases: ['doj', 'date of joining'], example: '2024-04-01', help: 'YYYY-MM-DD or DD/MM/YYYY' },
  { key: 'leavingDate', label: 'Leaving date', type: 'date', aliases: ['dol', 'date of leaving'] },
  { key: 'employmentType', label: 'Employment type', aliases: ['type'], example: 'Full-time', help: 'Full-time, Part-time, Contract, Intern, Consultant, Temporary' },
  { key: 'reportingManager', label: 'Reporting manager ID', aliases: ['manager', 'manager id', 'reporting manager'], example: '', help: 'Employee ID of the manager (existing, or a row in this file)' },
  { key: 'status', label: 'Status', example: 'Active', help: 'Active, On leave, Notice period, Resigned, Terminated, Inactive' },
  { key: 'pan', label: 'PAN', example: 'ABCDE1234F' },
  { key: 'dateOfBirth', label: 'Date of birth', type: 'date', aliases: ['dob'] },
  { key: 'gender', label: 'Gender', help: 'Male, Female, Other' },
  { key: 'address', label: 'Address' }, { key: 'city', label: 'City' }, { key: 'state', label: 'State' },
  { key: 'pinCode', label: 'PIN code', aliases: ['pincode', 'pin'] },
  { key: 'emergencyContactName', label: 'Emergency contact name' }, { key: 'emergencyContactRelation', label: 'Emergency contact relation' },
  { key: 'emergencyContactPhone', label: 'Emergency contact phone' },
  { key: 'notes', label: 'Notes' },
  { key: 'salaryCtcAnnual', label: 'Annual CTC', type: 'number', sensitive: true, aliases: ['ctc', 'salary'], help: 'Needs the "Employee salary & bank" Edit right' },
  { key: 'bankName', label: 'Bank name', sensitive: true }, { key: 'bankAccountName', label: 'Bank account holder', sensitive: true },
  { key: 'bankAccountNumber', label: 'Bank account number', sensitive: true, help: 'Format the column as Text in Excel so long numbers are not rounded' },
  { key: 'bankIfsc', label: 'IFSC', sensitive: true, aliases: ['ifsc code'] },
  { key: 'aadhaar', label: 'Aadhaar', sensitive: true, help: 'Only if required; stored encrypted' },
]
for (const c of employeeColumns) EMPLOYEE_LABELS[c.key] = c.label
Object.assign(EMPLOYEE_LABELS, { companyId: 'Company code', departmentId: 'Department', designationId: 'Designation' })

type EmployeeValue = { input: ReturnType<typeof employeeSchema.parse>; managerCode: string | null }

const employees: ImportType = {
  key: 'employees',
  label: 'Employees',
  description: 'Employee master with company, department, designation and reporting manager.',
  surface: 'Employee records',
  columns: employeeColumns,
  async check(rows, ctx, db) {
    const [companies, departments, designations, existing] = await Promise.all([
      db.query('SELECT id, lower(company_code) AS code, lower(legal_name) AS name FROM organization_master_companies WHERE owner_user_id = $1', [ctx.owner]),
      db.query('SELECT id, lower(code) AS code, lower(name) AS name, is_active FROM hr_departments WHERE owner_user_id = $1', [ctx.owner]),
      db.query('SELECT id, lower(code) AS code, lower(name) AS name, is_active FROM hr_designations WHERE owner_user_id = $1', [ctx.owner]),
      db.query('SELECT id, lower(employee_code) AS code, lower(email) AS email FROM hr_employees WHERE owner_user_id = $1', [ctx.owner]),
    ])
    const find = (list: Array<{ id: string; code: string; name: string }>, value: string) => { const v = lower(value); return list.find((r) => r.code === v) ?? list.find((r) => r.name === v) }
    const existingCodes = new Map(existing.rows.map((r) => [r.code, r.id]))
    const existingEmails = new Set(existing.rows.map((r) => r.email).filter(Boolean))
    const fileCodes = new Map(rows.map((r, i) => [lower(r.employeeCode), i]))
    const results = rows.map((row): Checked => {
      const errors: string[] = []
      const company = row.company?.trim() ? find(companies.rows, row.company) : undefined
      if (!row.company?.trim()) errors.push('Company code is required.')
      else if (!company) errors.push(`Company "${row.company}" is not in Organisation master.`)
      const department = row.department?.trim() ? find(departments.rows, row.department) : undefined
      if (row.department?.trim() && !department) errors.push(`Department "${row.department}" does not exist — import departments first.`)
      const designation = row.designation?.trim() ? find(designations.rows, row.designation) : undefined
      if (row.designation?.trim() && !designation) errors.push(`Designation "${row.designation}" does not exist — import designations first.`)
      const sensitiveGiven = employeeColumns.filter((c) => c.sensitive && row[c.key]?.trim()).map((c) => c.label)
      if (sensitiveGiven.length && !ctx.sensitive.canSensitiveEdit) errors.push(`You need Edit on "Employee salary & bank" to import: ${sensitiveGiven.join(', ')}.`)
      const managerCode = row.reportingManager?.trim() || null
      let reportingManagerId: string | null = null
      if (managerCode) {
        if (lower(managerCode) === lower(row.employeeCode)) errors.push('An employee cannot report to themselves.')
        else if (existingCodes.has(lower(managerCode))) reportingManagerId = existingCodes.get(lower(managerCode)) ?? null
        else if (!fileCodes.has(lower(managerCode))) errors.push(`Reporting manager "${managerCode}" is neither an existing employee nor in this file.`)
      }
      const parsed = employeeSchema.safeParse({
        ...row, companyId: company?.id ?? '00000000-0000-4000-8000-000000000000', departmentId: department?.id ?? null, designationId: designation?.id ?? null,
        reportingManagerId, employmentType: row.employmentType?.trim() || undefined, status: row.status?.trim() || undefined,
      })
      if (!parsed.success) errors.push(...zodMessages(parsed.error, EMPLOYEE_LABELS))
      if (row.employeeCode?.trim() && existingCodes.has(lower(row.employeeCode))) errors.push(`Employee ID ${row.employeeCode} already exists.`)
      if (row.email?.trim() && existingEmails.has(lower(row.email))) errors.push(`Email ${row.email} is already used by another employee.`)
      return { errors, value: parsed.success ? { input: parsed.data, managerCode: reportingManagerId ? null : managerCode } satisfies EmployeeValue : undefined }
    })
    flagDuplicates(rows, results, 'employeeCode', 'Employee ID')
    flagDuplicates(rows, results, 'email', 'Email')
    // A manager that is a row of this file must itself be importable, and the file must not contain a reporting loop.
    rows.forEach((row, i) => {
      const managerCode = lower(row.reportingManager)
      if (!managerCode || existingCodes.has(managerCode)) return
      const managerRow = fileCodes.get(managerCode)
      if (managerRow !== undefined && results[managerRow].errors.length) results[i].errors.push(`Reporting manager ${row.reportingManager} (row ${managerRow + 2}) has errors.`)
      const seen = new Set<number>([i])
      for (let at = managerRow; at !== undefined; at = fileCodes.get(lower(rows[at].reportingManager))) {
        if (seen.has(at)) { results[i].errors.push('Reporting managers in this file form a loop.'); break }
        seen.add(at)
      }
    })
    return results
  },
  async insert(db, value, ctx) {
    const v = value as EmployeeValue
    try {
      await createEmployee(db, ctx.owner, ctx.actor, v.input, ctx.sensitive)
    } catch (error) {
      if (error instanceof EmployeeError) throw new Error(error.message)
      throw error
    }
  },
  async after(db, inserted, ctx) {
    const warnings: string[] = []
    for (const value of inserted as EmployeeValue[]) {
      if (!value.managerCode) continue
      const { rowCount } = await db.query(
        `UPDATE hr_employees e SET reporting_manager_id = m.id FROM hr_employees m
         WHERE e.owner_user_id = $1 AND lower(e.employee_code) = lower($2) AND m.owner_user_id = $1 AND lower(m.employee_code) = lower($3)`,
        [ctx.owner, value.input.employeeCode, value.managerCode])
      if (!rowCount) warnings.push(`${value.input.employeeCode}: reporting manager ${value.managerCode} was not imported, so it was left empty.`)
    }
    return warnings
  },
}

// ── Companies (Organisation master) ────────────────────────────────────────

const ENTITY_TYPES = ['Private limited company', 'Public limited company', 'Limited liability partnership', 'Partnership firm', 'Sole proprietorship', 'Trust / Section 8', 'Other']
const companyColumns: ColumnDef[] = [
  { key: 'companyCode', label: 'Company code', required: true, aliases: ['code', 'company id'], example: 'ACME01' },
  { key: 'legalName', label: 'Legal name', required: true, aliases: ['company name', 'name'], example: 'Acme Infra Private Limited' },
  { key: 'tradeName', label: 'Trade name' },
  { key: 'entityType', label: 'Entity type', required: true, example: 'Private limited company', help: ENTITY_TYPES.join(', ') },
  { key: 'incorporationDate', label: 'Incorporation date', type: 'date' },
  { key: 'cin', label: 'CIN / LLPIN' }, { key: 'pan', label: 'PAN', example: 'ABCDE1234F' }, { key: 'tan', label: 'TAN' },
  { key: 'gstin', label: 'GSTIN', example: '22ABCDE1234F1ZA', help: 'Checked for format, state code, check digit and PAN' },
  { key: 'email', label: 'Email', required: true, example: 'accounts@acme.example' },
  { key: 'phone', label: 'Phone', required: true, example: '+91 22 4000 1000' },
  { key: 'registeredAddressLine1', label: 'Registered address', required: true, aliases: ['address', 'address line 1'], example: '12 MG Road' },
  { key: 'registeredAddressLine2', label: 'Address line 2' },
  { key: 'city', label: 'City', required: true, example: 'Mumbai' }, { key: 'state', label: 'State', required: true, example: 'Maharashtra' },
  { key: 'postalCode', label: 'PIN / postal code', required: true, aliases: ['pin code', 'pincode'], example: '400001' },
  { key: 'country', label: 'Country', example: 'India' },
  { key: 'industry', label: 'Industry' }, { key: 'website', label: 'Website' },
  { key: 'status', label: 'Status', example: 'Active', help: 'Active, Inactive, Under review, Dissolved' },
]
const COMPANY_LABELS = Object.fromEntries(companyColumns.map((c) => [c.key, c.label]))

const companies: ImportType = {
  key: 'companies',
  label: 'Companies',
  description: 'Companies of this organisation (Organisation master).',
  surface: 'Organisation records',
  columns: companyColumns,
  async check(rows, ctx, db) {
    const { rows: existing } = await db.query(
      'SELECT lower(company_code) AS code, upper(pan) AS pan, upper(gstin) AS gstin, upper(cin) AS cin FROM organization_master_companies WHERE owner_user_id = $1', [ctx.owner])
    const taken = { code: new Set(existing.map((r) => r.code)), pan: new Set(existing.map((r) => r.pan).filter(Boolean)), gstin: new Set(existing.map((r) => r.gstin).filter(Boolean)), cin: new Set(existing.map((r) => r.cin).filter(Boolean)) }
    let room = ctx.maxCompanies === null ? Infinity : Math.max(0, ctx.maxCompanies - existing.length)
    const results = rows.map((row): Checked => {
      const errors: string[] = []
      const parsed = companySchema.safeParse({
        ...row, accountingCurrency: 'INR', country: row.country?.trim() || 'India', status: row.status?.trim() || 'Active', recordStatus: 'Draft',
        entityType: ENTITY_TYPES.find((t) => lower(t) === lower(row.entityType)) ?? row.entityType,
      })
      if (!parsed.success) errors.push(...zodMessages(parsed.error, COMPANY_LABELS))
      if (row.gstin?.trim()) { const problem = gstinProblem(row.gstin, row.pan?.trim() || null); if (problem) errors.push(problem) }
      if (taken.code.has(lower(row.companyCode))) errors.push(`Company code ${row.companyCode} already exists.`)
      if (row.pan?.trim() && taken.pan.has(row.pan.trim().toUpperCase())) errors.push(`PAN ${row.pan} is already registered.`)
      if (row.gstin?.trim() && taken.gstin.has(row.gstin.trim().toUpperCase())) errors.push(`GSTIN ${row.gstin} is already registered.`)
      if (row.cin?.trim() && taken.cin.has(row.cin.trim().toUpperCase())) errors.push(`CIN ${row.cin} is already registered.`)
      if (!errors.length) {
        if (room <= 0) errors.push(`Your plan allows ${ctx.maxCompanies} companies; this row would go over the limit.`)
        else room -= 1
      }
      return { errors, value: parsed.success ? parsed.data : undefined }
    })
    flagDuplicates(rows, results, 'companyCode', 'Company code')
    flagDuplicates(rows, results, 'pan', 'PAN')
    flagDuplicates(rows, results, 'gstin', 'GSTIN')
    return results
  },
  async insert(db, value, ctx) {
    const v = value as ReturnType<typeof companySchema.parse>
    const { rows: [created] } = await db.query(
      `INSERT INTO organization_master_companies (owner_user_id, company_code, legal_name, trade_name, entity_type, incorporation_date, cin, pan, tan, gstin,
         email, phone, registered_address_line1, registered_address_line2, city, state, postal_code, country, industry, website, accounting_currency, status, record_status)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23) RETURNING id, legal_name`,
      [ctx.owner, v.companyCode, v.legalName, v.tradeName, v.entityType, v.incorporationDate, v.cin, v.pan, v.tan, v.gstin, v.email, v.phone,
        v.registeredAddressLine1, v.registeredAddressLine2, v.city, v.state, v.postalCode, v.country, v.industry, v.website, v.accountingCurrency, v.status, v.recordStatus])
    await db.query(
      `INSERT INTO organization_master_audit_logs (owner_user_id, organization_id, section_key, record_id, action, summary, actor_email, after_data)
       VALUES ($1, $2::uuid, 'profile', $2::text, 'created', $3, $4, $5)`,
      [ctx.owner, created.id, `Excel import created organisation ${created.legal_name}.`, ctx.actor, JSON.stringify(v)])
    if (ctx.businessGroupId) await db.query('UPDATE organization_master_companies SET business_group_id = $2 WHERE id = $1', [created.id, ctx.businessGroupId])
  },
}

// ── User rights: users and their role ──────────────────────────────────────

const userColumns: ColumnDef[] = [
  { key: 'name', label: 'Full name', required: true, aliases: ['name', 'user name'], example: 'Asha Verma' },
  { key: 'email', label: 'Email', required: true, aliases: ['email id', 'login email'], example: 'asha@example.com', help: 'The address the person signs in with' },
  { key: 'title', label: 'Designation', required: true, aliases: ['title', 'job title'], example: 'Manager' },
  { key: 'department', label: 'Department', required: true, example: 'Finance' },
  { key: 'company', label: 'Company', required: true, aliases: ['company code', 'company name'], example: 'ACME01', help: 'Company code or legal name from Organisation master' },
  { key: 'role', label: 'Role', required: true, example: 'Finance Team', help: `A role from User rights, e.g. ${DEFAULT_ROLES.map((r) => r.name).join(', ')}` },
]

const users: ImportType = {
  key: 'users',
  label: 'Users & roles',
  description: 'People who sign in, with the role that sets their rights (User rights → directory).',
  surface: 'User directory',
  columns: userColumns,
  async check(rows, ctx, db) {
    const [roles, existing, companyRows] = await Promise.all([
      db.query('SELECT name FROM user_rights_roles WHERE "userId" = $1', [ctx.owner]),
      db.query('SELECT lower(email) AS email FROM user_rights_directory_users WHERE "userId" = $1', [ctx.owner]),
      db.query('SELECT lower(company_code) AS code, lower(legal_name) AS name, legal_name FROM organization_master_companies WHERE owner_user_id = $1', [ctx.owner]),
    ])
    // Roles are created the first time User rights opens; the defaults always count.
    const roleNames = new Map([...DEFAULT_ROLES.map((r) => r.name), ...roles.rows.map((r) => String(r.name))].map((name) => [name.toLowerCase(), name]))
    const taken = new Set(existing.rows.map((r) => r.email))
    const results = rows.map((row): Checked => {
      const errors: string[] = []
      const email = lower(row.email)
      if (!row.name?.trim() || row.name.trim().length < 2) errors.push('Full name is required.')
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) errors.push('Email is not valid.')
      else if (taken.has(email)) errors.push(`${row.email} is already in the user directory.`)
      if (!row.title?.trim()) errors.push('Designation is required.')
      if (!row.department?.trim()) errors.push('Department is required.')
      const company = companyRows.rows.find((c) => c.code === lower(row.company) || c.name === lower(row.company))
      if (!row.company?.trim()) errors.push('Company is required.')
      else if (!company) errors.push(`Company "${row.company}" is not in Organisation master.`)
      const role = roleNames.get(lower(row.role))
      if (!role) errors.push(`Role "${row.role}" does not exist. Use one of: ${[...roleNames.values()].join(', ')}.`)
      return { errors, value: { name: row.name?.trim(), email, title: row.title?.trim(), department: row.department?.trim(), company: company?.legal_name ?? row.company?.trim(), role } }
    })
    flagDuplicates(rows, results, 'email', 'Email')
    return results
  },
  async insert(db, value, ctx) {
    const v = value as { name: string; email: string; title: string; department: string; company: string; role: string }
    await db.query(
      `INSERT INTO user_rights_directory_users ("userId", name, email, title, department, company, role, status, mfa, "lastSeen")
       VALUES ($1, $2, $3, $4, $5, $6, $7, 'Pending', false, 'Invitation not sent')`,
      [ctx.owner, v.name, v.email, v.title, v.department, v.company, v.role])
  },
}

export const IMPORT_TYPES: ImportType[] = [employees, simpleMaster('department'), simpleMaster('designation'), companies, users]
export const importType = (key: string) => IMPORT_TYPES.find((t) => t.key === key) ?? null

