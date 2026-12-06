// Company groups: create / rename / delete groups, add companies by Excel upload,
// move companies between groups, and the group chosen at the top (nf_group cookie)
// filtering every company list. Runs against the running app with a real sign-in.
// The test companies are fictional, created by a migration import and removed again with Undo.
//   BASE_URL=... ORG_EMAIL/ORG_PASSWORD node scripts/tests/business-groups.test.mjs
import { writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { loadEnv } from '../_env.mjs'

loadEnv()
const XLSX = createRequire(import.meta.url)('xlsx')
const BASE = process.env.BASE_URL ?? 'http://localhost:3000'
const ORIGIN = process.env.ORIGIN ?? 'http://localhost:3000'
const stamp = String(Date.now()).slice(-6)
const results = []
const record = (id, scenario, expected, actual, pass) => {
  results.push({ id, scenario, expected: String(expected), actual: String(actual), pass: Boolean(pass) })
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
  const isForm = body instanceof FormData
  const r = await fetch(`${BASE}${path}`, { method, headers: { origin: ORIGIN, ...(cookie ? { cookie } : {}), ...(body && !isForm ? { 'content-type': 'application/json' } : {}) }, body: body ? (isForm ? body : JSON.stringify(body)) : undefined })
  const text = await r.text()
  let json = null
  try { json = JSON.parse(text) } catch { /* not JSON */ }
  return { status: r.status, json, text }
}
const xlsx = (rows, sheet = 'Sheet1') => {
  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), sheet)
  return new Blob([XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' })])
}
const HEAD = ['Company code', 'Legal name', 'Entity type', 'Accounting currency', 'Country', 'Primary email', 'Primary phone', 'Registered address · line 1', 'City / district', 'State / union territory', 'Postal code', 'PAN']
const company = (code, name, pan) => [code, name, 'Private limited company', 'INR', 'India', `info@${code.toLowerCase()}.test`, '+91 98400 00001', '1 Test Street', 'Chennai', 'Tamil Nadu', '600041', pan]
async function migrate(cookie, rows, groupId) {
  const form = new FormData()
  form.append('files', xlsx([HEAD, ...rows], 'Companies'), 'companies.xlsx')
  form.set('commit', '1')
  if (groupId !== undefined) form.set('groupId', groupId)
  return call(cookie, 'POST', '/api/organization-master/import/migration', form)
}
const panOf = (n) => `AAACT${stamp.slice(-4)}${String.fromCharCode(64 + n)}`.slice(0, 9) + String.fromCharCode(64 + n)

const org = await signIn(process.env.ORG_EMAIL, process.env.ORG_PASSWORD)
record('BG-01', 'Organisation administrator signs in', 200, org.status, org.status === 200)
let r = await call('', 'GET', '/api/business-groups')
record('BG-02', 'Groups need a sign-in', 401, r.status, r.status === 401)

r = await call(org.cookie, 'GET', '/api/business-groups')
const before = r.json
const sum = (before?.groups ?? []).reduce((n, g) => n + g.companies, 0) + (before?.ungrouped ?? 0)
record('BG-03', 'Existing companies are in a group (first use puts them in one)', `${before?.total} = groups + ungrouped`, `${sum}`, r.status === 200 && before.groups.length >= 1 && sum === before.total)

// Five fictional companies, outside every group.
const names = [1, 2, 3, 4, 5].map((n) => `TEST GROUP ${stamp} COMPANY ${n} PRIVATE LIMITED`)
const codes = [1, 2, 3, 4, 5].map((n) => `TG${n}-${stamp}`)
r = await migrate(org.cookie, names.map((name, i) => company(codes[i], name, panOf(i + 1))), 'none')
const runs = [r.json?.runId]
record('BG-04', 'Five test companies imported with "No group"', 5, r.json?.plan?.totals?.companiesNew, r.status === 200 && r.json?.plan?.totals?.companiesNew === 5)
r = await call(org.cookie, 'GET', '/api/business-groups/ungrouped/companies')
const ids = Object.fromEntries((r.json?.companies ?? []).filter((c) => names.includes(c.legalName)).map((c) => [c.legalName, c.id]))
record('BG-05', 'They are listed under "No group"', 5, Object.keys(ids).length, Object.keys(ids).length === 5)

r = await call(org.cookie, 'POST', '/api/business-groups', { name: `TEST North ${stamp}`, description: 'Test group' })
const A = r.json?.id
record('BG-06', 'A new group is created', 201, r.status, r.status === 201 && A)
r = await call(org.cookie, 'POST', '/api/business-groups', { name: `TEST South ${stamp}` })
const B = r.json?.id
record('BG-07', 'A second group is created', 201, r.status, r.status === 201 && B)
r = await call(org.cookie, 'POST', '/api/business-groups', { name: `test north ${stamp}` })
record('BG-08', 'A duplicate group name is refused', 409, r.status, r.status === 409)
r = await call(org.cookie, 'POST', '/api/business-groups', { name: 'x' })
record('BG-09', 'A too short group name is refused', 400, r.status, r.status === 400)
r = await call(org.cookie, 'PATCH', `/api/business-groups/${A}`, { name: `TEST North Renamed ${stamp}` })
const r2 = await call(org.cookie, 'GET', '/api/business-groups')
record('BG-10', 'The group is renamed', `TEST North Renamed ${stamp}`, r2.json?.groups?.find((g) => g.id === A)?.name, r.status === 200 && r2.json?.groups?.find((g) => g.id === A)?.name === `TEST North Renamed ${stamp}`)

// Excel for group A: by code, by name, by PAN, plus one unknown company.
const sheetA = xlsx([['Company code', 'Company name', 'PAN'], [codes[0], '', ''], ['', names[1].toLowerCase(), ''], ['', '', panOf(3)], ['ZZ-NOPE', 'NO SUCH COMPANY LTD', '']])
let form = new FormData()
form.append('file', sheetA, 'group-north.xlsx')
form.set('commit', '0')
r = await call(org.cookie, 'POST', `/api/business-groups/${A}/import`, form)
record('BG-11', 'Check file: 3 found (code, name, PAN), 1 not found', '3 / 1', `${r.json?.summary?.found} / ${r.json?.summary?.notFound}`, r.status === 200 && r.json?.summary?.found === 3 && r.json?.summary?.notFound === 1)
const how = (r.json?.rows ?? []).map((x) => x.how).join(',')
record('BG-12', 'Each row says how it matched', 'code, name, PAN', how, /code/i.test(how) && /name/i.test(how) && /pan/i.test(how))
r = await call(org.cookie, 'GET', `/api/business-groups/${A}/companies`)
record('BG-13', 'Checking the file changes nothing', 0, r.json?.companies?.length, r.json?.companies?.length === 0)
form = new FormData()
form.append('file', sheetA, 'group-north.xlsx')
form.set('commit', '1')
r = await call(org.cookie, 'POST', `/api/business-groups/${A}/import`, form)
record('BG-14', 'Upload adds the 3 companies to the group', 3, r.json?.summary?.moved, r.status === 200 && r.json?.summary?.moved === 3)
r = await call(org.cookie, 'GET', `/api/business-groups/${A}/companies`)
record('BG-15', 'Group North now has the 3 companies', 3, r.json?.companies?.length, r.json?.companies?.length === 3)

// A separate Excel for group B: company 4 and 5, and company 3 (now in North).
form = new FormData()
form.append('file', new Blob([`Legal name\n${names[3]}\n${names[4]}\n${names[2]}\n`]), 'group-south.csv')
form.set('commit', '0')
r = await call(org.cookie, 'POST', `/api/business-groups/${B}/import`, form)
record('BG-16', 'CSV for South: 3 found, 1 of them moves from another group', '3 / 1', `${r.json?.summary?.found} / ${r.json?.summary?.movedFromOtherGroup}`, r.status === 200 && r.json?.summary?.found === 3 && r.json?.summary?.movedFromOtherGroup === 1)
form.set('commit', '1')
r = await call(org.cookie, 'POST', `/api/business-groups/${B}/import`, form)
const [inA, inB] = await Promise.all([call(org.cookie, 'GET', `/api/business-groups/${A}/companies`), call(org.cookie, 'GET', `/api/business-groups/${B}/companies`)])
record('BG-17', 'After the upload: North 2, South 3', '2 / 3', `${inA.json?.companies?.length} / ${inB.json?.companies?.length}`, inA.json?.companies?.length === 2 && inB.json?.companies?.length === 3)

form = new FormData()
form.append('file', new Blob(['Remarks\nhello\n']), 'nothing.csv')
r = await call(org.cookie, 'POST', `/api/business-groups/${B}/import`, form)
record('BG-18', 'A file without a company column is refused', 400, r.status, r.status === 400)
form = new FormData()
form.append('file', new Blob(['x']), 'list.pdf')
r = await call(org.cookie, 'POST', `/api/business-groups/${B}/import`, form)
record('BG-19', 'A non-Excel file is refused', 400, r.status, r.status === 400)

// Move one company from South back to North.
r = await call(org.cookie, 'PATCH', `/api/business-groups/${A}/companies`, { companyIds: [ids[names[2]]] })
const afterMove = await call(org.cookie, 'GET', `/api/business-groups/${A}/companies`)
record('BG-20', 'A company is moved from South to North', 3, afterMove.json?.companies?.length, r.status === 200 && r.json?.moved === 1 && afterMove.json?.companies?.length === 3)
r = await call(org.cookie, 'PATCH', `/api/business-groups/${A}/companies`, { companyIds: ['00000000-0000-4000-8000-000000000000'] })
record('BG-21', 'An unknown company id moves nothing', 0, r.json?.moved, (r.status === 200 && r.json?.moved === 0) || r.status === 400)

// Group chosen at the top filters every company list.
const inNorth = new Set(afterMove.json?.companies?.map((c) => c.id))
const cookieA = `${org.cookie}; nf_group=${A}`
const lists = [
  ['BG-22', 'Financial intelligence company dropdown', '/api/finance', (j) => j],
  ['BG-23', 'Organisation master company list', '/api/organization-master?resource=companies', (j) => j.companies],
  ['BG-24', 'Employees company dropdown', '/api/employees/masters', (j) => j.companies],
  ['BG-25', 'Executive dashboard companies', '/api/executive-dashboard', (j) => j.companies],
  ['BG-26', 'Email intelligence companies', '/api/email-intelligence/companies', (j) => j.companies],
  ['BG-27', 'Company email senders', '/api/organization/company-email', (j) => j.companies],
  ['BG-28', 'GST intelligence companies', '/api/gst-intelligence/bootstrap', (j) => j.companies],
  ['BG-29', 'Property intelligence companies', '/api/property-intelligence/bootstrap', (j) => j.companies],
]
for (const [id, label, path, pick] of lists) {
  r = await call(cookieA, 'GET', path)
  const rows = r.json ? pick(r.json) ?? [] : []
  const got = rows.map((c) => c.id)
  record(id, `${label} shows only the chosen group`, `${inNorth.size} companies of North`, `${r.status} · ${got.length}`, r.status === 200 && got.length === inNorth.size && got.every((x) => inNorth.has(x)))
}
r = await call(org.cookie, 'GET', '/api/organization-master?resource=companies')
record('BG-30', '"All groups" shows every company', before.total + 5, r.json?.companies?.length, r.json?.companies?.length === before.total + 5)
r = await call(`${org.cookie}; nf_group=00000000-0000-4000-8000-000000000000`, 'GET', '/api/finance')
record('BG-31', 'An unknown group in the cookie is ignored (all companies)', before.total + 5, r.json?.length, r.status === 200 && r.json?.length === before.total + 5)

// New companies join the chosen group.
r = await migrate(org.cookie, [company(`TG6-${stamp}`, `TEST GROUP ${stamp} COMPANY 6 PRIVATE LIMITED`, panOf(6))], B)
runs.push(r.json?.runId)
let south = await call(org.cookie, 'GET', `/api/business-groups/${B}/companies`)
record('BG-32', 'Migration with "New companies go to group = South" puts the new company in South', 3, south.json?.companies?.length, r.status === 200 && south.json?.companies?.length === 3)
r = await migrate(cookieA, [company(`TG7-${stamp}`, `TEST GROUP ${stamp} COMPANY 7 PRIVATE LIMITED`, panOf(7))])
runs.push(r.json?.runId)
const north = await call(org.cookie, 'GET', `/api/business-groups/${A}/companies`)
record('BG-33', 'Without a choice, a new company joins the group chosen at the top', 4, north.json?.companies?.length, r.status === 200 && north.json?.companies?.length === 4)

// Delete South: its companies are kept, in no group.
r = await call(org.cookie, 'DELETE', `/api/business-groups/${B}`)
const loose = await call(org.cookie, 'GET', '/api/business-groups/ungrouped/companies')
const looseTest = (loose.json?.companies ?? []).filter((c) => c.legalName.startsWith(`TEST GROUP ${stamp}`)).length
record('BG-34', 'Deleting a group keeps its companies (now in no group)', 3, looseTest, r.status === 200 && looseTest === 3)
r = await call(org.cookie, 'GET', `/api/business-groups/${B}/companies`)
record('BG-35', 'The deleted group is gone', 0, r.json?.companies?.length ?? 0, (r.json?.companies?.length ?? 0) === 0)

// Clean up.
for (const runId of runs.reverse()) if (runId) await call(org.cookie, 'POST', '/api/organization-master/import/migration/undo', { runId })
r = await call(org.cookie, 'DELETE', `/api/business-groups/${A}`)
const after = await call(org.cookie, 'GET', '/api/business-groups')
record('BG-36', 'Clean-up: test companies and groups removed, counts as before', before.total, after.json?.total, r.status === 200 && after.json?.total === before.total && !after.json?.groups?.some((g) => g.id === A || g.id === B))

const failed = results.filter((x) => !x.pass).length
console.log(`\n${results.length - failed}/${results.length} passed`)
writeFileSync(process.env.RESULTS_FILE ?? '/tmp/business-groups-results.json', JSON.stringify(results, null, 2))
process.exit(failed ? 1 : 0)
