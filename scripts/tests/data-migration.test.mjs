// Company data migration + Root data reset, against the running app (real sign-ins).
// The workbooks are generated here with the same quirks as real client files
// (blank company code, "Not Available" PAN, DIN and name in one cell, dates as text,
// a field-guide sheet, a header row that is not the first row) — no real data.
//   BASE_URL=... ROOT_EMAIL/PASSWORD ORG_EMAIL/PASSWORD USER_EMAIL/PASSWORD RESET_ORG_CODE=ACME033400 \
//   node scripts/tests/data-migration.test.mjs
import { writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'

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
  return { status: r.status, json: await r.json().catch(() => null), setCookie: (r.headers.getSetCookie?.() ?? []).map((c) => c.split(';')[0]) }
}
const book = (sheets) => {
  const wb = XLSX.utils.book_new()
  for (const [name, rows] of sheets) XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), name)
  return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' })
}
const form = (files, commit) => {
  const f = new FormData()
  for (const [name, data] of files) f.append('files', new Blob([data]), name)
  f.set('commit', commit ? '1' : '0')
  return f
}

// ── Synthetic client files ──────────────────────────────────────────────────
const gc = (n) => `TGC-${stamp}-${n}`
const name = (n) => `TEST MIGRATION ${stamp} COMPANY ${n} PRIVATE LIMITED`
const pan = (n) => `AAACT${String(stamp).slice(-3)}${n}P`.slice(0, 10)
const guide = [['Column heading', 'Field key', 'Type', 'Required'], ['Legal name', 'legalName', 'text', 'Yes']]
const profileHead = ['Group company code', 'Company code', 'Legal name', 'Group company code', 'Trade name / brand', 'Entity type', 'Date of incorporation / formation', 'CIN / LLPIN / registration number', 'PAN', 'TAN', 'Industry / sector', 'Fiscal year', 'Accounting currency', 'Entity status', 'Record verification status', 'Website', 'Primary email', 'Primary phone', 'Registered address · line 1', 'City / district', 'State / union territory', 'Postal code', 'Country']
const profileRow = (n, extra = {}) => {
  const row = [gc(n), '', name(n), gc(n), 'Test Group', 'Private limited company', '11-Jan-2007', `U45200TN2007PTC0${stamp}${n}`.slice(0, 21), pan(n), '', 'Construction', 'April - March', 'INR', 'Active', 'Draft', 'www.example.com', 'accounts@example.com', '+91 98400 00000', `${n} Test Street, Chennai`, 'Chennai', 'Tamil Nadu ', 600041, 'India']
  for (const [i, v] of Object.entries(extra)) row[Number(i)] = v
  return row
}
const profile = book([
  ['Template', [['Company master — import'], [], profileHead,
    profileRow(1, { 5: 'Limited company' }),
    profileRow(2, { 8: 'Not Available', 5: 'Institutions' }),
    profileRow(3, { 7: `U45200PY2009PTC00${stamp}\``, 6: 39500 }),
    profileRow(4, { 8: pan(3) }), // same PAN as company 3 → left empty
    profileRow(5, { 16: '' }), // no email → skipped
  ]],
  ['Field guide', guide],
])
const peopleHead = ['', 'Group company code', 'Company code', 'Company name', 'Full legal name', 'Person type', 'DIN / DPIN', 'Designation', 'Appointment date', 'Nationality', 'Conflict declaration', 'Status']
const people = book([['Template', [peopleHead,
  ['a', gc(1), gc(1), name(1), '', 'Director', '06919674-RAVI KUMAR', 'Director', ' 2015-12-14', 'Indian', 'Declared', 'Active'],
  ['a', gc(1), gc(1), name(1), '', 'Director', '07645211-PRIYA RAMAN', 'Additional Director', 43417, 'Indian', 'Declared', 'Active'],
  ['b', gc(2), gc(2), name(2), '', 'Director', '03085076-Additional Director', 'Additional Director', 'GANESH .', 'Indian', 'Declared', 'Active'],
  ['w', gc(3), gc(3), name(3), '', 'Director', '', '', '', 'Indian', 'Declared', 'Active'], // no name, no DIN → skipped
  ['a', 'NOPE-1', 'NOPE-1', 'UNKNOWN CO', '', 'Director', '01234567-X Y', 'Director', '', 'Indian', 'Declared', 'Active'], // unknown company → skipped
]], ['Field guide', guide]])
const addressHead = ['Group company code', 'Company code', 'Company name', 'Office type', 'Address line 1', 'City / district', 'State / union territory', 'PIN / postal code', 'Country', 'Effective from', 'Effective to', 'Verification status']
const addresses = book([['Template', [addressHead,
  ['', '', name(1).toLowerCase().replace('private limited', 'pvt ltd'), 'Head office', '1 Test Street', 'Chennai', 'Tamil Nadu', '600041', 'India', '11-Jan-2007', '11-Jan-2007', 'Verified'],
  [gc(2), '', '', 'Head office', '2 Test Street', 'Chennai', 'Tamil Nadu', '600041', 'India', '09-08-2010', '', 'Verified'],
  [gc(4), '', name(4), 'head office', '4 Test Street', 'Chennai', 'Tamil Nadu', '600041', 'India', '2009-07-08', '', 'Verified'],
]]])
const notes = book([['Notes', [['Hello', 'World'], ['just', 'text']]]])
const FILES = [['01.profile.xlsx', profile], ['02.people.xlsx', people], ['03.addresses.xlsx', addresses]]

// ── Sign in ────────────────────────────────────────────────────────────────
const root = await signIn(process.env.ROOT_EMAIL, process.env.ROOT_PASSWORD)
const org = await signIn(process.env.ORG_EMAIL, process.env.ORG_PASSWORD)
const user = await signIn(process.env.USER_EMAIL, process.env.USER_PASSWORD)
record('MG-01', 'Root, organisation administrator and company user sign in', '200/200/200', `${root.status}/${org.status}/${user.status}`, root.status === 200 && org.status === 200 && user.status === 200)
const URL_ = '/api/organization-master/import/migration'

let r = await call('', 'POST', URL_, form(FILES, false))
record('MG-02', 'No session: refused', 401, r.status, r.status === 401)
r = await call(user.cookie, 'POST', URL_, form(FILES, false))
record('MG-03', 'Company user without Import on Organisation records: refused', 403, r.status, r.status === 403)
r = await call(org.cookie, 'POST', URL_, form([['bad.txt', Buffer.from('x')]], false))
record('MG-04', 'Only Excel / CSV files accepted', 400, r.status, r.status === 400)

// ── Check (nothing written) ────────────────────────────────────────────────
r = await call(org.cookie, 'POST', URL_, form([...FILES, ['notes.xlsx', notes]], false))
const plan = r.json?.plan
const kinds = (plan?.sheets ?? []).map((s) => `${s.file}:${s.kind}`).join(' ')
record('MG-05', 'Each file recognised from its headings; field-guide sheets ignored; unknown file flagged', 'companies, people, addresses, notes=null', kinds,
  r.status === 200 && /01\.profile\.xlsx:companies/.test(kinds) && /02\.people\.xlsx:people/.test(kinds) && /03\.addresses\.xlsx:addresses/.test(kinds) && /notes\.xlsx:null/.test(kinds) && plan.sheets.length === 4)
const t = plan?.totals ?? {}
record('MG-06', 'Plan: 4 new companies + 4 group companies, 3 directors + 3 addresses, 3 rows skipped', '4/4/6/3', `${t.companiesNew}/${t.groupsNew}/${t.recordsNew}/${t.rowsSkipped}`, t.companiesNew === 4 && t.groupsNew === 4 && t.recordsNew === 6 && t.rowsSkipped === 3)
const profileSheet = plan?.sheets.find((s) => s.kind === 'companies')
const peopleSheet = plan?.sheets.find((s) => s.kind === 'people')
const addressSheet = plan?.sheets.find((s) => s.kind === 'addresses')
const notesOf = (s) => (s?.warnings ?? []).map((w) => w.message).join(' | ')
record('MG-07', 'Header row found below a title row', 'headerRow=3', `headerRow=${profileSheet?.headerRow}`, profileSheet?.headerRow === 3)
record('MG-08', 'Company code taken from the group company code; entity types mapped', 'notes', notesOf(profileSheet).slice(0, 120),
  /group company code .* is used as the company code/.test(notesOf(profileSheet)) && /"Limited company" read as "Public limited company"/.test(notesOf(profileSheet)) && /"Institutions" is not a listed option, saved as "Other"/.test(notesOf(profileSheet)))
record('MG-09', 'Duplicate PAN left empty on the second company; stray character removed from CIN', 'notes', '', /already used by another company/.test(notesOf(profileSheet)) && /cleaned to/.test(notesOf(profileSheet)))
record('MG-10', 'Row without the required email is skipped with a reason', 'Primary email', profileSheet?.errors?.[0]?.message, profileSheet?.errors?.length === 1 && /email/i.test(profileSheet.errors[0].message))
record('MG-11', 'Directors: name split from "DIN-NAME", unnamed DIN kept, bad date emptied', 'notes', notesOf(peopleSheet).slice(0, 120),
  /Name taken from the DIN column/.test(notesOf(peopleSheet)) && /No name in the DIN column/.test(notesOf(peopleSheet)) && /"GANESH \." is not a date/.test(notesOf(peopleSheet)))
record('MG-12', 'Directors: empty row and unknown company skipped', 2, peopleSheet?.errors?.length, peopleSheet?.errors?.length === 2 && peopleSheet.errors.some((e) => /Company not found/.test(e.message)))
record('MG-13', 'Addresses linked by company name ("pvt ltd" spelling) and by group code; same from/to date fixed', '3 ready',
  `${addressSheet?.ready} ready; ${notesOf(addressSheet).slice(0, 60)}`, addressSheet?.ready === 3 && /Effective to was the same/.test(notesOf(addressSheet)))
r = await call(org.cookie, 'POST', URL_, form(FILES, false))
record('MG-14', 'Checking twice still plans new companies (the check saved nothing)', 4, r.json?.plan?.totals?.companiesNew, r.json?.plan?.totals?.companiesNew === 4)

// ── Import, re-import, history, undo ───────────────────────────────────────
r = await call(org.cookie, 'POST', URL_, form(FILES, true))
const runId = r.json?.runId
record('MG-15', 'Import saves everything in one go and returns a run', '200 + runId', `${r.status} ${runId ? 'runId' : '-'}`, r.status === 200 && Boolean(runId))
r = await call(org.cookie, 'POST', URL_, form(FILES, false))
const again = r.json?.plan?.totals ?? {}
record('MG-16', 'Same files again: nothing new, existing rows are updated (no duplicates)', '0 new / 4 + 6 updated', `${again.companiesNew}/${again.groupsNew} new, ${again.companiesUpdated} + ${again.recordsUpdated} updated`,
  again.companiesNew === 0 && again.groupsNew === 0 && again.recordsNew === 0 && again.companiesUpdated === 4 && again.recordsUpdated === 6)
r = await call(org.cookie, 'GET', `/api/organization-master?q=${stamp}`)
const companiesList = JSON.stringify(r.json ?? {})
record('MG-17', 'Imported companies visible in Organisation master with the group link', name(1), companiesList.includes(name(1)) ? 'found' : 'missing', companiesList.includes(name(1)) && companiesList.includes(gc(1)))
r = await call(org.cookie, 'GET', URL_)
record('MG-18', 'Migration history lists the run with its files', runId, r.json?.runs?.[0]?.id, r.json?.runs?.[0]?.id === runId && r.json.runs[0].files.includes('02.people.xlsx'))
r = await call(user.cookie, 'POST', `${URL_}/undo`, { runId })
record('MG-19', 'Company user cannot undo', 403, r.status, r.status === 403)
r = await call(org.cookie, 'POST', `${URL_}/undo`, { runId })
record('MG-20', 'Undo removes what the run created', '4 companies, 4 groups, 6 records', JSON.stringify(r.json?.removed), r.status === 200 && r.json.removed.companies === 4 && r.json.removed.groups === 4 && r.json.removed.records === 6)
r = await call(org.cookie, 'POST', `${URL_}/undo`, { runId })
record('MG-21', 'Undo twice refused', 409, r.status, r.status === 409)
r = await call(org.cookie, 'POST', URL_, form(FILES, false))
record('MG-22', 'After undo the companies are gone (check plans them as new again)', 4, r.json?.plan?.totals?.companiesNew, r.json?.plan?.totals?.companiesNew === 4)

// ── Root: import into another organisation (support session), then reset its data ──
const orgs = (await call(root.cookie, 'GET', `/api/root/organizations?q=${process.env.RESET_ORG_CODE ?? 'ACME'}`)).json?.rows ?? []
const target = orgs.find((o) => o.code === (process.env.RESET_ORG_CODE ?? o.code) && o.status === 'Active')
record('MG-23', 'Root finds a test organisation to reset', process.env.RESET_ORG_CODE ?? 'ACME…', target?.code, Boolean(target))
r = await call(root.cookie, 'POST', '/api/context', { organizationId: target?.id, reason: 'Load trial data migration for reset test' })
const support = `${root.cookie}; ${r.setCookie.find((c) => c.startsWith('nx_ctx=')) ?? ''}`
r = await call(support, 'POST', URL_, form(FILES, true))
record('MG-24', 'Root (support session) imports the files into that organisation', 200, r.status, r.status === 200 && r.json?.plan?.totals?.companiesNew === 4)
await call(support, 'DELETE', '/api/context')
r = await call(root.cookie, 'GET', `/api/root/organizations/${target?.id}/reset`)
record('MG-25', 'Reset preview shows counts only', 'companies ≥ 4', JSON.stringify(r.json?.counts), r.status === 200 && r.json.counts.master.companies >= 4 && !JSON.stringify(r.json).includes(name(1)))
r = await call(org.cookie, 'POST', `/api/root/organizations/${target?.id}/reset`, { scopes: ['master'], confirm: target?.code, reason: 'not allowed' })
record('MG-26', 'Organisation administrator cannot use the Root reset', 403, r.status, r.status === 403)
r = await call(root.cookie, 'POST', `/api/root/organizations/${target?.id}/reset`, { scopes: ['master'], confirm: 'WRONG', reason: 'Remove trial data' })
record('MG-27', 'Reset needs the organisation code typed exactly', 400, r.status, r.status === 400)
r = await call(root.cookie, 'POST', `/api/root/organizations/${target?.id}/reset`, { scopes: [], confirm: target?.code, reason: 'Remove trial data' })
record('MG-28', 'Reset needs at least one area chosen', 400, r.status, r.status === 400)
r = await call(root.cookie, 'POST', `/api/root/organizations/${target?.id}/reset`, { scopes: ['master', 'employees'], confirm: target?.code.toLowerCase(), reason: 'Remove trial migration data' })
record('MG-29', 'Reset clears companies, group companies and records', 'removed', JSON.stringify(r.json?.removed ?? r.json).slice(0, 140), r.status === 200 && r.json.removed.organization_master_companies >= 4 && r.json.removed.group_company_master >= 4)
r = await call(root.cookie, 'GET', `/api/root/organizations/${target?.id}/reset`)
record('MG-30', 'After reset: 0 companies, 0 group companies, 0 records, 0 employees', '0/0/0/0', `${r.json?.counts?.master?.companies}/${r.json?.counts?.master?.groups}/${r.json?.counts?.master?.records}/${r.json?.counts?.employees?.employees}`,
  r.json?.counts?.master?.companies === 0 && r.json.counts.master.groups === 0 && r.json.counts.master.records === 0 && r.json.counts.employees.employees === 0)
r = await call(root.cookie, 'GET', `/api/root/audit?q=${target?.code ?? ''}`)
record('MG-31', 'Reset recorded in the platform audit log', 'organization_data_reset', '', JSON.stringify(r.json ?? {}).includes('organization_data_reset'))
r = await call(root.cookie, 'GET', `/api/root/organizations/${target?.id}`)
record('MG-32', 'Organisation, its logins and plan are untouched by the reset', 'Active + users', `${r.json?.organization?.status} ${r.json?.members?.length} users`, r.json?.organization?.status === 'Active' && r.json.members.length > 0)

const failed = results.filter((x) => !x.pass)
console.log(`\n${results.length - failed.length}/${results.length} passed`)
writeFileSync(process.env.RESULTS_FILE ?? '/tmp/migration-results.json', JSON.stringify(results, null, 2))
process.exit(failed.length ? 1 : 0)
