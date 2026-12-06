// End-to-end test of Employee management and the Excel import center against the
// running app: real HTTP, real PostgreSQL (MARG + a second organisation), real files.
//
//   BASE_URL=http://localhost:3000 MARG_EMAIL=... MARG_PASSWORD=... \
//   OTHER_EMAIL=... OTHER_PASSWORD=... node scripts/tests/employees-imports.test.mjs
import { writeFileSync } from 'node:fs'
import pg from 'pg'
import * as XLSX from 'xlsx'
import { loadEnv, requireDatabaseUrl } from '../_env.mjs'

loadEnv()
const BASE = process.env.BASE_URL ?? 'http://localhost:3000'
const ORIGIN = process.env.ORIGIN ?? 'http://localhost:3000'
const results = []
const record = (id, scenario, expected, actual, pass) => {
  results.push({ id, scenario, expected: String(expected), actual: String(actual), pass })
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${id}  ${scenario}  expected=${expected} actual=${actual}`)
}
async function signIn(email, password) {
  let r
  for (let attempt = 0; attempt < 6; attempt++) {
    r = await fetch(`${BASE}/api/auth/sign-in/email`, { method: 'POST', headers: { 'content-type': 'application/json', origin: ORIGIN }, body: JSON.stringify({ email, password }) })
    if (r.status !== 429) break
    await new Promise((done) => setTimeout(done, 11000))
  }
  return { status: r.status, cookie: (r.headers.getSetCookie?.() ?? []).map((c) => c.split(';')[0]).join('; ') }
}
async function call(cookie, method, path, body) {
  const headers = { origin: ORIGIN, ...(cookie ? { cookie } : {}) }
  let payload
  if (body instanceof FormData) payload = body
  else if (body !== undefined) { headers['content-type'] = 'application/json'; payload = JSON.stringify(body) }
  const r = await fetch(`${BASE}${path}`, { method, headers, body: payload })
  const buffer = Buffer.from(await r.arrayBuffer())
  const text = buffer.toString('utf8')
  let json = null; try { json = JSON.parse(text) } catch {}
  return { status: r.status, json, text, buffer, type: r.headers.get('content-type') ?? '' }
}
const show = (res) => `${res.status}${res.json?.error ? ` (${res.json.error})` : ''}`
const expectStatus = (id, scenario, res, expected) => {
  const list = Array.isArray(expected) ? expected : [expected]
  record(id, scenario, list.join('|'), show(res), list.includes(res.status))
  return res
}
const check = (id, scenario, expected, actual) => record(id, scenario, expected, actual, String(expected) === String(actual))
const truthy = (id, scenario, expected, actual, pass) => record(id, scenario, expected, actual, Boolean(pass))

function xlsxFile(name, rows, sheet = 'Data') {
  const book = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet(rows), sheet)
  return new File([XLSX.write(book, { type: 'buffer', bookType: name.endsWith('.csv') ? 'csv' : 'xlsx' })], name)
}
function form(fields) {
  const f = new FormData()
  for (const [k, v] of Object.entries(fields)) f.set(k, v)
  return f
}
const validate = (cookie, type, file, mapping) => call(cookie, 'POST', '/api/imports/validate', form({ type, file, ...(mapping ? { mapping: JSON.stringify(mapping) } : {}) }))

const stamp = Date.now().toString().slice(-6)
// Unique PAN / GSTIN per run (with a correct GSTIN check digit).
const CH = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ'
const gstin = (state, pan) => { const b = `${state}${pan}1Z`; let sum = 0; for (let i = 0; i < 14; i++) { const p = CH.indexOf(b[i]) * (i % 2 ? 2 : 1); sum += Math.floor(p / 36) + (p % 36) } return b + CH[(36 - (sum % 36)) % 36] }
const letters = (n) => String(n).split('').map((d) => 'ABCDEFGHIJ'[Number(d)]).join('')
const PAN1 = `P${letters(stamp.slice(0, 3))}C${stamp.slice(2, 6)}A`, PAN2 = `Q${letters(stamp.slice(0, 3))}C${stamp.slice(2, 6)}B`
const GST1 = gstin('27', PAN1), GST2 = gstin('29', PAN2)
const MARG = { email: process.env.MARG_EMAIL, password: process.env.MARG_PASSWORD }
const OTHER = { email: process.env.OTHER_EMAIL, password: process.env.OTHER_PASSWORD }
const MEMBER = { email: `hr.member.${stamp}@example.com`, password: 'HrMember@1234' }
const margDb = new pg.Client({ connectionString: requireDatabaseUrl() })
await margDb.connect()

// ================================================================ sign in
const owner = await signIn(MARG.email, MARG.password)
check('EM-01', 'MARG administrator signs in', 200, owner.status)
expectStatus('EM-02', 'No session: employees list refused', await call('', 'GET', '/api/employees'), 401)
expectStatus('EM-03', 'No session: import types refused', await call('', 'GET', '/api/imports'), 401)

// ================================================================ import center: companies (GSTIN validation)
let r = expectStatus('IM-01', 'Import types listed for the administrator', await call(owner.cookie, 'GET', '/api/imports'), 200)
check('IM-02', 'Four import types available', 'employees,departments,designations,companies', (r.json?.types ?? []).map((t) => t.key).join(','))
for (const [i, type] of ['employees', 'departments', 'designations', 'companies'].entries()) {
  r = await call(owner.cookie, 'GET', `/api/imports/template?type=${type}`)
  const book = r.status === 200 ? XLSX.read(r.buffer) : null
  const header = book ? XLSX.utils.sheet_to_json(book.Sheets.Data, { header: 1 })[0] : []
  truthy(`IM-0${3 + i}`, `Template for ${type}: Data + Instructions sheets, required columns marked *`, '200 + sheets + *', `${r.status} ${book?.SheetNames.join('/')} ${header.filter((h) => String(h).endsWith('*')).length} required`, r.status === 200 && book?.SheetNames.join() === 'Data,Instructions' && header.some((h) => String(h).endsWith('*')))
}
expectStatus('IM-07', 'Template for an unknown type', await call(owner.cookie, 'GET', '/api/imports/template?type=nope'), 404)

const C1 = `MC${stamp}A`, C2 = `MC${stamp}B`
const companyHeader = ['Company code *', 'Legal name *', 'Entity type *', 'PAN', 'GSTIN', 'Email *', 'Phone *', 'Registered address *', 'City *', 'State *', 'PIN / postal code *']
r = await validate(owner.cookie, 'companies', xlsxFile('companies.xlsx', [companyHeader,
  [C1, `Marg Test Infra ${stamp}`, 'Private limited company', PAN1, GST1, 'infra@marg.test', '+91 22 4000 1000', '1 MG Road', 'Mumbai', 'Maharashtra', '400001'],
  [C2, `Marg Test Realty ${stamp}`, 'private limited company', PAN2, GST2, 'realty@marg.test', '080 4000 2000', '2 Brigade Rd', 'Bengaluru', 'Karnataka', '560001'],
  [`MC${stamp}C`, 'Bad GST Ltd', 'Private limited company', 'ABCDE1234F', '27ABCDE1234F1Z5', 'bad@marg.test', '0221234567', '3 Road', 'Pune', 'Maharashtra', '411001'],
  [`MC${stamp}D`, 'PAN mismatch Ltd', 'Private limited company', 'ABCDE1234F', GST1, 'pm@marg.test', '0221234567', '4 Road', 'Pune', 'Maharashtra', '411001'],
  [C1, 'Repeat Ltd', 'Other', '', '', 'not-an-email', '12', '', 'Pune', 'Maharashtra', '411001'],
]))
expectStatus('IM-08', 'Companies file validated (nothing saved yet)', r, 200)
check('IM-09', 'Preview counts: 5 rows, 2 valid, 3 with errors', '5/2/3', `${r.json?.total}/${r.json?.valid}/${r.json?.errors}`)
const rowErr = (res, row) => (res.json?.errorRows ?? []).find((e) => e.row === row)?.errors.join(' | ') ?? ''
truthy('IM-10', 'GSTIN check digit is validated', 'check digit', rowErr(r, 4), /check digit/.test(rowErr(r, 4)))
truthy('IM-11', 'GSTIN must contain the PAN', 'does not contain this PAN', rowErr(r, 5), /PAN/.test(rowErr(r, 5)))
truthy('IM-12', 'Repeated code, bad email, missing required field reported on the row', 'repeated + email + required', rowErr(r, 6), /repeated/.test(rowErr(r, 6)) && /mail/i.test(rowErr(r, 6)) && /required/.test(rowErr(r, 6)))
let { rows: [{ n: companiesBefore }] } = await margDb.query('SELECT count(*)::int AS n FROM organization_master_companies')
check('IM-13', 'Validation alone saved nothing', 0, (await margDb.query('SELECT count(*)::int AS n FROM organization_master_companies WHERE company_code = ANY($1)', [[C1, C2]])).rows[0].n)
const companyBatch = r.json?.batchId
r = await call(owner.cookie, 'POST', `/api/imports/${companyBatch}`, { mode: 'all-or-nothing' })
expectStatus('IM-14', 'All-or-nothing with error rows is refused and rolled back', r, 422)
check('IM-15', 'Nothing imported after the all-or-nothing refusal', companiesBefore, (await margDb.query('SELECT count(*)::int AS n FROM organization_master_companies')).rows[0].n)
expectStatus('IM-16', 'The same batch cannot be run again', await call(owner.cookie, 'POST', `/api/imports/${companyBatch}`, { mode: 'valid-only' }), 409)
r = await call(owner.cookie, 'GET', `/api/imports/${companyBatch}/errors`)
const errBook = r.status === 200 ? XLSX.utils.sheet_to_json(XLSX.read(r.buffer).Sheets.Errors, { header: 1 }) : []
truthy('IM-17', 'Error rows downloadable as Excel (row number + reasons)', '3 rows', `${r.status} ${errBook.length - 1} rows`, r.status === 200 && errBook.length - 1 === 3 && errBook[0][1] === 'Errors')
r = await validate(owner.cookie, 'companies', xlsxFile('companies-2.xlsx', [companyHeader,
  [C1, `Marg Test Infra ${stamp}`, 'Private limited company', PAN1, GST1, 'infra@marg.test', '+91 22 4000 1000', '1 MG Road', 'Mumbai', 'Maharashtra', '400001'],
  [C2, `Marg Test Realty ${stamp}`, 'Private limited company', PAN2, GST2, 'realty@marg.test', '080 4000 2000', '2 Brigade Rd', 'Bengaluru', 'Karnataka', '560001'],
  [`MC${stamp}C`, 'Bad GST Ltd', 'Private limited company', 'ABCDE1234F', '27ABCDE1234F1Z5', 'bad@marg.test', '0221234567', '3 Road', 'Pune', 'Maharashtra', '411001'],
]))
r = expectStatus('IM-18', 'Valid-only import of companies', await call(owner.cookie, 'POST', `/api/imports/${r.json?.batchId}`, { mode: 'valid-only' }), 200)
check('IM-19', 'Summary: 2 imported, 1 skipped', '2/1', `${r.json?.imported}/${r.json?.failed}`)
check('IM-20', 'Companies are in the database with audit entries', '2/2', `${(await margDb.query('SELECT count(*)::int AS n FROM organization_master_companies WHERE company_code = ANY($1)', [[C1, C2]])).rows[0].n}/${(await margDb.query(`SELECT count(*)::int AS n FROM organization_master_audit_logs a JOIN organization_master_companies c ON c.id = a.organization_id WHERE c.company_code = ANY($1) AND a.summary LIKE 'Excel import%'`, [[C1, C2]])).rows[0].n}`)

// ================================================================ departments / designations (masters + import)
const D1 = `D${stamp}`
expectStatus('EM-04', 'Create department', await call(owner.cookie, 'POST', '/api/employees/masters', { kind: 'department', code: D1, name: `Finance ${stamp}` }), 201)
expectStatus('EM-05', 'Duplicate department code refused', await call(owner.cookie, 'POST', '/api/employees/masters', { kind: 'department', code: D1.toLowerCase(), name: `Other ${stamp}` }), 409)
expectStatus('EM-06', 'Invalid department code refused', await call(owner.cookie, 'POST', '/api/employees/masters', { kind: 'department', code: 'has space', name: 'X dept' }), 400)
r = await validate(owner.cookie, 'departments', xlsxFile('departments.xlsx', [['Code', 'Name', 'Description'], [`H${stamp}`, `HR ${stamp}`, 'People'], [D1, 'Again', ''], [`H${stamp}`, `HR again ${stamp}`, '']]))
check('IM-21', 'Departments: existing code and in-file repeat caught', '3/1/2', `${r.json?.total}/${r.json?.valid}/${r.json?.errors}`)
r = await call(owner.cookie, 'POST', `/api/imports/${r.json?.batchId}`, { mode: 'valid-only' })
check('IM-22', 'Departments: 1 imported', 1, r.json?.imported)
r = await validate(owner.cookie, 'designations', xlsxFile('designations.csv', [['code', 'NAME', 'Level'], [`MG${stamp}`, `Manager ${stamp}`, '3'], [`EX${stamp}`, `Executive ${stamp}`, '5'], [`BAD${stamp}`, `Bad level ${stamp}`, '500']]))
check('IM-23', 'Designations from CSV, header case ignored, bad level caught', '3/2/1', `${r.json?.total}/${r.json?.valid}/${r.json?.errors}`)
r = await call(owner.cookie, 'POST', `/api/imports/${r.json?.batchId}`, { mode: 'valid-only' })
check('IM-24', 'Designations: 2 imported', 2, r.json?.imported)
r = await call(owner.cookie, 'GET', '/api/employees/masters')
const company = r.json?.companies.find((c) => c.company_code === C1)
const company2 = r.json?.companies.find((c) => c.company_code === C2)
const dept = r.json?.departments.find((d) => d.code === D1)
const desig = r.json?.designations.find((d) => d.code === `MG${stamp}`)
truthy('EM-07', 'Masters list companies, departments and designations', 'all found', `${Boolean(company)}/${Boolean(dept)}/${Boolean(desig)}`, company && dept && desig)

// ================================================================ employee CRUD + validation
const E1 = `E${stamp}1`, E2 = `E${stamp}2`
const AADHAAR = '234567890123', ACCOUNT = '001234567890'
const base = { companyId: company?.id, employeeCode: E1, fullName: 'Asha Verma', email: `asha.${stamp}@marg.test`, mobile: '9876543210', departmentId: dept?.id, designationId: desig?.id, joiningDate: '2024-04-01', employmentType: 'Full-time', status: 'Active', pan: 'ABCPV1234K', city: 'Mumbai', state: 'Maharashtra', pinCode: '400001', emergencyContactName: 'Ravi', emergencyContactRelation: 'Brother', emergencyContactPhone: '9800000000', salaryCtcAnnual: '1250000', bankName: 'HDFC Bank', bankAccountName: 'Asha Verma', bankIfsc: 'HDFC0001234', bankAccountNumber: ACCOUNT, aadhaar: '2345 6789 0123' }
r = expectStatus('EM-08', 'Create employee with salary, bank and Aadhaar', await call(owner.cookie, 'POST', '/api/employees', base), 201)
const e1 = r.json?.id
const { rows: [stored] } = await margDb.query('SELECT aadhaar_enc, aadhaar_last4, bank_account_enc, bank_account_last4 FROM hr_employees WHERE id = $1', [e1])
truthy('EM-09', 'Aadhaar and account number stored encrypted (last 4 kept)', 'encrypted, 0123/7890', `${stored?.aadhaar_last4}/${stored?.bank_account_last4}`, stored && !stored.aadhaar_enc.includes(AADHAAR) && !stored.bank_account_enc.includes(ACCOUNT) && stored.aadhaar_last4 === '0123' && stored.bank_account_last4 === '7890')
r = await call(owner.cookie, 'POST', '/api/employees', { ...base, employeeCode: 'X1', email: 'bad', pan: 'ABC', bankIfsc: 'HDFC1234', aadhaar: '1234', pinCode: '12' })
truthy('EM-10', 'Invalid email, PAN, IFSC, Aadhaar, PIN rejected field by field', '400 with 5 fields', `${r.status} ${Object.keys(r.json?.fields ?? {}).sort().join(',')}`, r.status === 400 && ['email', 'pan', 'bankIfsc', 'aadhaar', 'pinCode'].every((k) => r.json?.fields?.[k]))
expectStatus('EM-11', 'Duplicate Employee ID refused', await call(owner.cookie, 'POST', '/api/employees', { ...base, email: '' }), 409)
expectStatus('EM-12', 'Duplicate email refused', await call(owner.cookie, 'POST', '/api/employees', { ...base, employeeCode: `${E1}X` }), 409)
expectStatus('EM-13', 'Company from outside the organisation refused', await call(owner.cookie, 'POST', '/api/employees', { ...base, employeeCode: `${E1}Y`, email: '', companyId: '3f0c2b52-1d1e-4c39-9d6f-2f1b7d1a0e11' }), 400)
expectStatus('EM-14', 'Leaving date before joining date refused', await call(owner.cookie, 'POST', '/api/employees', { ...base, employeeCode: `${E1}Z`, email: '', leavingDate: '2023-01-01' }), 400)
r = expectStatus('EM-15', 'Create second employee reporting to the first', await call(owner.cookie, 'POST', '/api/employees', { companyId: company2?.id, employeeCode: E2, fullName: 'Bikram Rao', reportingManagerId: e1, status: 'On leave', employmentType: 'Contract' }), 201)
const e2 = r.json?.id
expectStatus('EM-16', 'Reporting loop refused (first reports to second)', await call(owner.cookie, 'PATCH', `/api/employees/${e1}`, { ...base, aadhaar: '', bankAccountNumber: '', reportingManagerId: e2 }), 400)
expectStatus('EM-17', 'Employee cannot report to themselves', await call(owner.cookie, 'PATCH', `/api/employees/${e1}`, { ...base, aadhaar: '', bankAccountNumber: '', reportingManagerId: e1 }), 400)

r = expectStatus('EM-18', 'List employees', await call(owner.cookie, 'GET', `/api/employees?q=${stamp}`), 200)
const listed = r.json?.rows?.find((x) => x.id === e1)
truthy('EM-19', 'List shows masked Aadhaar / account, never the full numbers or ciphertext', 'XXXX XXXX 0123', listed?.aadhaar_masked, listed?.aadhaar_masked?.endsWith('0123') && !r.text.includes(AADHAAR) && !r.text.includes(ACCOUNT) && !('aadhaar_enc' in (listed ?? {})))
check('EM-20', 'Search finds both new employees', 2, r.json?.total)
r = await call(owner.cookie, 'GET', `/api/employees?q=${stamp}&status=On%20leave&companyId=${company2?.id}`)
check('EM-21', 'Filters by status and company', E2, r.json?.rows?.map((x) => x.employee_code).join(','))
r = await call(owner.cookie, 'GET', `/api/employees?q=${stamp}&departmentId=${dept?.id}&sort=name&dir=desc`)
check('EM-22', 'Filter by department', E1, r.json?.rows?.map((x) => x.employee_code).join(','))

r = expectStatus('EM-23', 'Update employee (salary change, keep Aadhaar)', await call(owner.cookie, 'PATCH', `/api/employees/${e1}`, { ...base, aadhaar: '', bankAccountNumber: '', salaryCtcAnnual: '1400000', status: 'Notice period' }), 200)
r = await call(owner.cookie, 'GET', `/api/employees/${e1}`)
const updatedLog = r.json?.activity?.find((a) => a.action === 'updated')
truthy('EM-24', 'Profile: history records changed fields; salary logged only as "changed"', 'status from/to, salary=changed', JSON.stringify(updatedLog?.detail), updatedLog?.detail?.status?.to === 'Notice period' && updatedLog?.detail?.salary_ctc_annual === 'changed')
check('EM-25', 'Aadhaar kept when left blank on update', '0123', (await margDb.query('SELECT aadhaar_last4 FROM hr_employees WHERE id = $1', [e1])).rows[0]?.aadhaar_last4)
check('EM-26', 'Profile lists direct reports', E2, r.json?.reports?.map((x) => x.employee_code).join(','))
r = await call(owner.cookie, 'POST', `/api/employees/${e1}/reveal`, { field: 'aadhaar' })
check('EM-27', 'Reveal full Aadhaar (allowed for administrator)', AADHAAR, r.json?.value)
r = await call(owner.cookie, 'GET', `/api/employees/${e1}`)
truthy('EM-28', 'Reveal is recorded in history', 'revealed_aadhaar', r.json?.activity?.[0]?.action, r.json?.activity?.some((a) => a.action === 'revealed_aadhaar'))

// ================================================================ documents + photo
const pdf = new File([Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF')], 'offer letter.pdf', { type: 'application/pdf' })
r = expectStatus('EM-29', 'Upload a PDF document', await call(owner.cookie, 'POST', `/api/employees/${e1}/documents`, form({ file: pdf, documentType: 'Offer letter', expiryDate: '2030-01-01' })), 201)
const docId = r.json?.id
const fake = new File([Buffer.from('MZ\x90\x00 this is an exe')], 'trick.pdf', { type: 'application/pdf' })
expectStatus('EM-30', 'File whose content is not a PDF is refused', await call(owner.cookie, 'POST', `/api/employees/${e1}/documents`, form({ file: fake })), 415)
r = await call(owner.cookie, 'GET', `/api/employees/${e1}/documents?docId=${docId}`)
truthy('EM-31', 'Download returns the same file', '200 %PDF', `${r.status} ${r.text.slice(0, 5)}`, r.status === 200 && r.text.startsWith('%PDF-'))
const png = new File([Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d4944415478da63f8ffff3f0005fe02fea7d6a4b40000000049454e44ae426082', 'hex')], 'me.png', { type: 'image/png' })
expectStatus('EM-32', 'Upload photo', await call(owner.cookie, 'POST', `/api/employees/${e1}/photo`, form({ file: png })), 200)
r = await call(owner.cookie, 'GET', `/api/employees/${e1}/photo`)
check('EM-33', 'Photo served as image', '200 image/png', `${r.status} ${r.type}`)
const { rows: [docRow] } = await margDb.query('SELECT storage_path FROM hr_employee_documents WHERE id = $1', [docId])
truthy('EM-34', 'Files stored under the organisation folder', 'orgs/<org id>/employees/...', docRow?.storage_path, /^orgs\/[0-9a-f-]{36}\/employees\//.test(docRow?.storage_path ?? ''))

// ================================================================ export
r = await call(owner.cookie, 'GET', `/api/employees/export?format=xlsx&q=${stamp}`)
const exportRows = r.status === 200 ? XLSX.utils.sheet_to_json(XLSX.read(r.buffer).Sheets.Employees) : []
truthy('EM-35', 'Excel export of the filtered list (masked Aadhaar column)', '2 rows, masked', `${r.status} ${exportRows.length} rows ${exportRows[0]?.['Aadhaar (masked)'] ?? ''}`, r.status === 200 && exportRows.length === 2 && !r.buffer.includes(AADHAAR))
r = await call(owner.cookie, 'GET', `/api/employees/export?format=pdf&q=${stamp}`)
check('EM-36', 'PDF export', '200 %PDF', `${r.status} ${r.text.slice(0, 4)}`)

// ================================================================ rights: a member with limited rights
r = await call(owner.cookie, 'POST', '/api/user-rights', { name: 'HR Member', email: MEMBER.email, title: 'HR executive', department: 'HR', company: 'MARG Group', role: 'Finance Team' })
r = await call(owner.cookie, 'POST', '/api/user-rights', { type: 'login', memberEmail: MEMBER.email, password: MEMBER.password })
expectStatus('RG-01', 'Administrator creates a login for an HR member (Finance Team role)', r, [200, 201])
const member = await signIn(MEMBER.email, MEMBER.password)
expectStatus('RG-02', 'Member without Employee rights: list refused', await call(member.cookie, 'GET', '/api/employees'), 403)
r = await call(member.cookie, 'GET', '/api/imports')
check('RG-03', 'Member without Import right sees no import types', 0, r.json?.types?.length)
expectStatus('RG-04', 'Member without Import right: template refused', await call(member.cookie, 'GET', '/api/imports/template?type=employees'), 403)
const grant = (overrides) => call(owner.cookie, 'PATCH', '/api/user-rights', { memberEmail: MEMBER.email, overrides: overrides.map(([accessSurface, permission, decision]) => ({ accessSurface, permission, decision })) })
expectStatus('RG-05', 'Administrator allows View on Employee records', await grant([['Employee records', 'view', 'Allow']]), 200)
r = expectStatus('RG-06', 'Member can now list employees', await call(member.cookie, 'GET', `/api/employees?q=${stamp}`), 200)
const memberRow = r.json?.rows?.find((x) => x.id === e1)
truthy('RG-07', 'Without salary & bank right: salary, bank, Aadhaar removed', 'hidden', JSON.stringify({ salary: memberRow?.salary_ctc_annual, aadhaar: memberRow?.aadhaar_masked, hidden: memberRow?.sensitiveHidden }), memberRow && !('salary_ctc_annual' in memberRow) && !('aadhaar_masked' in memberRow) && !('bank_ifsc' in memberRow) && memberRow.sensitiveHidden === true)
expectStatus('RG-08', 'Member (View only): create refused', await call(member.cookie, 'POST', '/api/employees', { ...base, employeeCode: `${E1}M` }), 403)
expectStatus('RG-09', 'Member (View only): delete refused', await call(member.cookie, 'DELETE', `/api/employees/${e2}`), 403)
expectStatus('RG-10', 'Member (View only): Excel export refused', await call(member.cookie, 'GET', '/api/employees/export?format=xlsx'), 403)
expectStatus('RG-11', 'Member: reveal Aadhaar refused', await call(member.cookie, 'POST', `/api/employees/${e1}/reveal`, { field: 'aadhaar' }), 403)
expectStatus('RG-12', 'Member (View only): document delete refused', await call(member.cookie, 'DELETE', `/api/employees/${e1}/documents?docId=${docId}`), 403)
await grant([['Employee records', 'view', 'Allow'], ['Employee records', 'add', 'Allow'], ['Employee records', 'print', 'Allow'], ['Employee records', 'import', 'Allow']])
r = expectStatus('RG-13', 'Member with Add: create employee (sensitive values ignored)', await call(member.cookie, 'POST', '/api/employees', { ...base, employeeCode: `${E1}M`, email: '' }), 201)
const { rows: [memberMade] } = await margDb.query('SELECT salary_ctc_annual, aadhaar_enc, bank_account_enc FROM hr_employees WHERE id = $1', [r.json?.id])
truthy('RG-14', 'Salary / Aadhaar / account not saved without the salary & bank Edit right', 'all null', JSON.stringify(memberMade), memberMade && memberMade.salary_ctc_annual === null && memberMade.aadhaar_enc === null && memberMade.bank_account_enc === null)
expectStatus('RG-15', 'Member with Print only: PDF export allowed', await call(member.cookie, 'GET', `/api/employees/export?format=pdf&q=${stamp}`), 200)
expectStatus('RG-16', 'Member with Print only: Excel export still refused', await call(member.cookie, 'GET', '/api/employees/export?format=xlsx'), 403)
r = await call(member.cookie, 'GET', '/api/imports')
check('RG-17', 'Member with Import on Employee records sees employee import types only', 'employees,departments,designations', r.json?.types?.map((t) => t.key).join(','))
r = await validate(member.cookie, 'employees', xlsxFile('emp-sensitive.xlsx', [['Employee ID', 'Full name', 'Company code', 'Aadhaar'], [`${E1}N`, 'No Rights', C1, '345678901234']]))
truthy('RG-18', 'Member importing Aadhaar without the right: row error', 'needs Edit on salary & bank', rowErr(r, 2), /salary & bank/.test(rowErr(r, 2)))
expectStatus('RG-19', 'Member cannot import companies (no Import on Organisation records)', await validate(member.cookie, 'companies', xlsxFile('c.xlsx', [companyHeader])), 403)
await grant([['Employee records', 'view', 'Allow'], ['Employee salary & bank', 'view', 'Allow']])
r = await call(member.cookie, 'GET', `/api/employees/${e1}`)
check('RG-20', 'With salary & bank View: salary visible', 1400000, r.json?.employee?.salary_ctc_annual)
expectStatus('RG-21', 'With View only on salary & bank: reveal still refused', await call(member.cookie, 'POST', `/api/employees/${e1}/reveal`, { field: 'bank' }), 403)

// ================================================================ employee import: mapping, manager in file, all checks
const E3 = `E${stamp}3`, E4 = `E${stamp}4`, E5 = `E${stamp}5`
r = await validate(owner.cookie, 'employees', xlsxFile('staff.xlsx', [['Emp No', 'Employee Name', 'Co', 'Dept', 'DOJ', 'Manager', 'PAN', 'Aadhaar'],
  [E3, 'Chitra Nair', C1, D1, '15/06/2024', E4, 'ABCPN1234K', '456789012345'],
  [E4, 'Dev Malhotra', C1, `Finance ${stamp}`, 45474, E1, '', ''],
  [E5, 'Esha Rao', 'NOPE', 'Unknown dept', '2024-13-45', 'GHOST', 'BADPAN', '12'],
  [E1, 'Existing', C1, '', '', '', '', ''],
]))
check('IM-25', 'Unmatched required column → mapping step', '422 mapping', `${r.status} ${r.json?.stage}`)
truthy('IM-26', 'Auto-mapping found what it could (Employee Name, DOJ, PAN, Aadhaar)', 'fullName/joiningDate mapped', JSON.stringify(r.json?.mapping), r.json?.mapping?.fullName === 'Employee Name' && r.json?.mapping?.joiningDate === 'DOJ' && r.json?.mapping?.company === null)
r = await validate(owner.cookie, 'employees', xlsxFile('staff.xlsx', [['Emp No', 'Employee Name', 'Co', 'Dept', 'DOJ', 'Manager', 'PAN', 'Aadhaar'],
  [E3, 'Chitra Nair', C1, D1, '15/06/2024', E4, 'ABCPN1234K', '456789012345'],
  [E4, 'Dev Malhotra', C1, `Finance ${stamp}`, 45474, E1, '', ''],
  [E5, 'Esha Rao', 'NOPE', 'Unknown dept', '2024-13-45', 'GHOST', 'BADPAN', '12'],
  [E1, 'Existing', C1, '', '', '', '', ''],
]), { employeeCode: 'Emp No', company: 'Co', department: 'Dept', reportingManager: 'Manager' })
expectStatus('IM-27', 'Validated with a manual column mapping', r, 200)
check('IM-28', '4 rows: 2 valid, 2 with errors', '4/2/2', `${r.json?.total}/${r.json?.valid}/${r.json?.errors}`)
const e5err = rowErr(r, 4)
truthy('IM-29', 'Row errors: unknown company, department, manager, bad date, PAN, Aadhaar', 'six reasons', e5err, ['Company "NOPE"', 'Department "Unknown dept"', 'GHOST', 'Date', 'PAN', 'Aadhaar'].every((s) => e5err.includes(s)))
truthy('IM-30', 'Existing Employee ID detected as duplicate', 'already exists', rowErr(r, 5), /already exists/.test(rowErr(r, 5)))
truthy('IM-31', 'Preview never shows the Aadhaar number', 'hidden', r.json?.preview?.[0]?.values?.aadhaar, !r.text.includes('456789012345'))
const { rows: [batchRow] } = await margDb.query('SELECT rows::text AS t FROM data_import_batches WHERE id = $1', [r.json?.batchId])
truthy('IM-32', 'Stored batch keeps Aadhaar encrypted, not in clear', 'encrypted', 'sealed', batchRow && !batchRow.t.includes('456789012345') && batchRow.t.includes('sealed:'))
const empBatch = r.json?.batchId
r = expectStatus('IM-33', 'Valid-only employee import', await call(owner.cookie, 'POST', `/api/imports/${empBatch}`, { mode: 'valid-only' }), 200)
check('IM-34', '2 imported, 2 not', '2/2', `${r.json?.imported}/${r.json?.failed}`)
const { rows: imported } = await margDb.query(`SELECT e.employee_code, to_char(e.joining_date, 'YYYY-MM-DD') AS doj, m.employee_code AS mgr, e.aadhaar_last4 FROM hr_employees e LEFT JOIN hr_employees m ON m.id = e.reporting_manager_id WHERE e.employee_code = ANY($1) ORDER BY 1`, [[E3, E4]])
check('IM-35', 'Manager from the same file linked; DD/MM/YYYY and Excel serial dates read', `${E3}:2024-06-15:${E4}:2345|${E4}:2024-07-01:${E1}:`, imported.map((x) => `${x.employee_code}:${x.doj}:${x.mgr}:${x.aadhaar_last4 ?? ''}`).join('|'))
const { rows: [after] } = await margDb.query('SELECT rows::text AS t FROM data_import_batches WHERE id = $1', [empBatch])
truthy('IM-36', 'After import the batch no longer keeps sensitive values', 'masked', 'masked', !after.t.includes('sealed:'))
r = await call(owner.cookie, 'GET', `/api/employees/${imported[0] ? (await margDb.query('SELECT id FROM hr_employees WHERE employee_code = $1', [E3])).rows[0].id : e1}`)
check('IM-37', 'Imported employee has a "created" history entry', 'created', r.json?.activity?.at(-1)?.action)

// Re-check at confirm time: data changed after validation
r = await validate(owner.cookie, 'departments', xlsxFile('late.xlsx', [['Code', 'Name'], [`L${stamp}`, `Late ${stamp}`], [`L${stamp}2`, `Late two ${stamp}`]]))
const lateBatch = r.json?.batchId
check('IM-38', 'Two departments validated', 2, r.json?.valid)
await call(owner.cookie, 'POST', '/api/employees/masters', { kind: 'department', code: `L${stamp}`, name: `Created meanwhile ${stamp}` })
r = await call(owner.cookie, 'POST', `/api/imports/${lateBatch}`, { mode: 'all-or-nothing' })
check('IM-39', 'Confirm re-checks: a code created meanwhile makes all-or-nothing roll back', '422 0', `${r.status} ${r.json?.imported}`)
check('IM-40', 'The other department was not imported either (rolled back)', 0, (await margDb.query('SELECT count(*)::int AS n FROM hr_departments WHERE code = $1', [`L${stamp}2`])).rows[0].n)
r = await call(owner.cookie, 'GET', '/api/imports')
const hist = r.json?.history ?? []
truthy('IM-41', 'History lists every import with status and counts', 'completed + failed entries', hist.slice(0, 8).map((h) => `${h.type}:${h.status}`).join(','), hist.some((h) => h.id === empBatch && h.status === 'completed' && h.imported === 2) && hist.some((h) => h.id === lateBatch && h.status === 'failed'))
r = await validate(owner.cookie, 'departments', xlsxFile('cancel.xlsx', [['Code', 'Name'], [`K${stamp}`, `Cancel ${stamp}`]]))
expectStatus('IM-42', 'A validated import can be cancelled', await call(owner.cookie, 'DELETE', `/api/imports/${r.json?.batchId}`), 200)
expectStatus('IM-43', 'A cancelled import cannot be run', await call(owner.cookie, 'POST', `/api/imports/${r.json?.batchId}`, { mode: 'valid-only' }), 409)
expectStatus('IM-44', 'Non-Excel upload refused', await call(owner.cookie, 'POST', '/api/imports/validate', form({ type: 'departments', file: new File(['x'], 'a.txt') })), 415)
expectStatus('IM-45', 'Header-only sheet refused', await validate(owner.cookie, 'departments', xlsxFile('empty.xlsx', [['Code', 'Name']])), 422)

// ================================================================ delete rules
expectStatus('EM-37', 'Department in use cannot be deleted', await call(owner.cookie, 'DELETE', `/api/employees/masters?kind=department&id=${dept?.id}`), 409)
expectStatus('EM-38', 'Employee with direct reports cannot be deleted', await call(owner.cookie, 'DELETE', `/api/employees/${e1}`), 409)
expectStatus('EM-39', 'Delete an employee without reports (documents removed too)', await call(owner.cookie, 'DELETE', `/api/employees/${e2}`), 200)
check('EM-40', 'History of the deleted employee is kept', true, (await margDb.query(`SELECT count(*)::int AS n FROM hr_employee_activity WHERE employee_id = $1 AND action = 'deleted'`, [e2])).rows[0].n === 1)
expectStatus('EM-41', 'Delete document', await call(owner.cookie, 'DELETE', `/api/employees/${e1}/documents?docId=${docId}`), 200)
expectStatus('EM-42', 'Deleted document is gone', await call(owner.cookie, 'GET', `/api/employees/${e1}/documents?docId=${docId}`), 404)

// ================================================================ isolation: another organisation
if (OTHER.email) {
  const other = await signIn(OTHER.email, OTHER.password)
  check('IS-01', 'Second organisation administrator signs in', 200, other.status)
  r = await call(other.cookie, 'GET', `/api/employees?q=${stamp}`)
  check('IS-02', 'Second organisation sees none of MARG\'s employees', '200 0', `${r.status} ${r.json?.total}`)
  expectStatus('IS-03', 'MARG employee id from the second organisation → not found', await call(other.cookie, 'GET', `/api/employees/${e1}`), 404)
  expectStatus('IS-04', 'MARG employee document from the second organisation → not found', await call(other.cookie, 'GET', `/api/employees/${e1}/photo`), 404)
  r = await validate(other.cookie, 'employees', xlsxFile('x.xlsx', [['Employee ID', 'Full name', 'Company code'], [`Z${stamp}`, 'Zed', C1]]))
  truthy('IS-05', 'MARG company code is unknown in the second organisation', 'not in Organisation master', rowErr(r, 2), /not in Organisation master/.test(rowErr(r, 2)))
  expectStatus('IS-06', 'MARG import batch from the second organisation → not found', await call(other.cookie, 'GET', `/api/imports/${empBatch}`), 404)
  r = await call(other.cookie, 'GET', '/api/organization/profile')
  const max = r.json?.usage?.maxCompanies, have = r.json?.usage?.companies ?? 0
  if (max) {
    const rows = Array.from({ length: max - have + 1 }, (_, i) => [`OC${stamp}${i}`, `Other Co ${stamp} ${i}`, 'Other', '', '', `o${i}@other.test`, '0221234567', '1 Road', 'Pune', 'Maharashtra', '411001'])
    r = await validate(other.cookie, 'companies', xlsxFile('other-co.xlsx', [companyHeader, ...rows]))
    truthy('IS-07', `Plan limit: only ${max - have} more compan(ies) allowed on this plan`, `${max - have} valid, last row over limit`, `${r.json?.valid} valid; ${rowErr(r, rows.length + 1)}`, r.json?.valid === max - have && /plan allows/i.test(rowErr(r, rows.length + 1)))
  }
}

await margDb.end()
const failed = results.filter((x) => !x.pass)
console.log(`\n${results.length - failed.length}/${results.length} passed`)
writeFileSync(process.env.RESULTS_FILE ?? '/tmp/employees-imports-results.json', JSON.stringify(results, null, 2))
process.exit(failed.length ? 1 : 0)
