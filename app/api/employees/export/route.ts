import { NextResponse } from 'next/server'
import { withTenant } from '@/lib/db/tenant-context'
import { apiAuthError, hasRight } from '@/lib/require-api-user'
import { requireHrUser } from '@/lib/hr/api'
import { listEmployees, present } from '@/lib/hr/employees'
import { exportResponse, type Column } from '@/lib/exports/server-export'

export const dynamic = 'force-dynamic'

const BASE: Column[] = [
  ['employee_code', 'Employee ID'], ['full_name', 'Name'], ['company_name', 'Company'], ['department_name', 'Department'],
  ['designation_name', 'Designation'], ['email', 'Email'], ['mobile', 'Mobile'], ['joining_date', 'Joining date'],
  ['employment_type', 'Employment type'], ['manager_name', 'Reporting manager'], ['status', 'Status'], ['city', 'City'], ['state', 'State'],
]
const SENSITIVE: Column[] = [
  ['salary_ctc_annual', 'Annual CTC'], ['pan', 'PAN'], ['bank_name', 'Bank'], ['bank_ifsc', 'IFSC'], ['bank_account_masked', 'Account (masked)'], ['aadhaar_masked', 'Aadhaar (masked)'],
]

/** ?format=xlsx|pdf plus the list filters. Needs Export (Print for PDF) on Employee records; salary columns only with View on salary & bank. */
async function handleGET(request: Request) {
  const user = await requireHrUser(request)
  if (!user) return apiAuthError(request)
  const params = new URL(request.url).searchParams
  const format = params.get('format') === 'pdf' ? 'pdf' : 'xlsx'
  const action = format === 'pdf' ? 'print' : 'export'
  if (!hasRight(user, 'Employee records', action) && !hasRight(user, 'Employee records', 'export'))
    return NextResponse.json({ error: `You need ${action === 'print' ? 'Print or Export' : 'Export'} on Employee records.` }, { status: 403 })
  const { rows } = await listEmployees(user.id, params, true)
  const columns = user.sensitive.canSensitiveView ? [...BASE, ...SENSITIVE] : BASE
  return exportResponse(format, `employees-${new Date().toISOString().slice(0, 10)}`, 'Employees', columns, rows.map((row) => present(row, user.sensitive)))
}

export const GET = withTenant(handleGET)
