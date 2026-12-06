// Company email: each company of an organisation sends from its own address
// (own SMTP server or a connected mailbox), else the organisation / platform server.
// Runs against the running app with real sign-ins and a mock SMTP server; the two
// test companies are created by a migration import and removed again with Undo.
//   BASE_URL=... ORG_EMAIL/ORG_PASSWORD USER_EMAIL/USER_PASSWORD node scripts/tests/company-email.test.mjs
import { writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import pg from 'pg'
import { loadEnv, requireDatabaseUrl } from '../_env.mjs'
import { startMockSmtp } from './mock-smtp.mjs'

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

const org = await signIn(process.env.ORG_EMAIL, process.env.ORG_PASSWORD)
const user = await signIn(process.env.USER_EMAIL, process.env.USER_PASSWORD)
record('CE-01', 'Organisation administrator signs in', 200, org.status, org.status === 200)

// Two fictional companies, created through the migration import.
const nameA = `TEST MAIL ${stamp} ALPHA PRIVATE LIMITED`
const nameB = `TEST MAIL ${stamp} BETA PRIVATE LIMITED`
const wb = XLSX.utils.book_new()
XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([
  ['Company code', 'Legal name', 'Entity type', 'Accounting currency', 'Country', 'Primary email', 'Primary phone', 'Registered address · line 1', 'City / district', 'State / union territory', 'Postal code'],
  [`TMA-${stamp}`, nameA, 'Private limited company', 'INR', 'India', 'info@alpha.test', '+91 98400 00001', '1 Test Street', 'Chennai', 'Tamil Nadu', '600041'],
  [`TMB-${stamp}`, nameB, 'Private limited company', 'INR', 'India', 'info@beta.test', '+91 98400 00002', '2 Test Street', 'Chennai', 'Tamil Nadu', '600041'],
]), 'Companies')
const files = new FormData()
files.append('files', new Blob([XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' })]), 'companies.xlsx')
files.set('commit', '1')
let r = await call(org.cookie, 'POST', '/api/organization-master/import/migration', files)
const runId = r.json?.runId
record('CE-02', 'Two test companies imported', 2, r.json?.plan?.totals?.companiesNew, r.status === 200 && r.json?.plan?.totals?.companiesNew === 2)

const LIST = '/api/organization/company-email'
r = await call('', 'GET', LIST)
record('CE-03', 'Not signed in: list refused', 401, r.status, r.status === 401)
r = await call(user.cookie, 'GET', LIST)
record('CE-04', 'Company user without Manage settings: list refused', 403, r.status, r.status === 403)
r = await call(org.cookie, 'GET', LIST)
const find = (rows, name) => rows?.find((row) => row.legalName === name)
const a = find(r.json?.companies, nameA)
const b = find(r.json?.companies, nameB)
record('CE-05', 'Administrator sees every company with its sender', 'both test companies listed', `${Boolean(a)} ${Boolean(b)}`, r.status === 200 && a && b)
record('CE-06', 'A company without its own email uses the default server', 'organization/platform/none', a?.via, a && a.via !== 'company' && a.via === r.json?.fallback?.via)
const fallbackVia = r.json?.fallback?.via

const ONE = (id) => `${LIST}/${id}`
r = await call(user.cookie, 'PUT', ONE(a?.id), { mode: 'smtp', host: 'evil.test', port: 25, security: 'none', fromName: 'x', fromEmail: 'x@x.test' })
record('CE-07', 'Company user cannot change a company email', 403, r.status, r.status === 403)
r = await call(org.cookie, 'GET', ONE('00000000-0000-4000-8000-000000000000'))
record('CE-08', 'Unknown company', 404, r.status, r.status === 404)
r = await call(org.cookie, 'PUT', ONE(a?.id), { mode: 'smtp', host: 'mail.example.com', port: 587, security: 'starttls', fromName: 'Alpha' })
record('CE-09', 'SMTP without a From email is refused', 400, r.status, r.status === 400)
r = await call(org.cookie, 'PUT', ONE(a?.id), { mode: 'smtp', host: 'http://mail.example.com/x', port: 587, security: 'starttls', fromName: 'Alpha', fromEmail: 'a@alpha.test' })
record('CE-10', 'Host with a scheme or path is refused', 400, r.status, r.status === 400)
r = await call(org.cookie, 'PUT', ONE(a?.id), { mode: 'mailbox', mailboxId: '00000000-0000-4000-8000-000000000000' })
record('CE-11', 'A mailbox that is not connected is refused', 400, r.status, r.status === 400 && /not connected/i.test(r.json?.error ?? ''))

// Own SMTP server for company A.
const smtp = await startMockSmtp(2527)
const SECRET = `Alpha-Secret-${stamp}`
r = await call(org.cookie, 'PUT', ONE(a?.id), { mode: 'smtp', host: '127.0.0.1', port: 2527, security: 'none', username: 'alpha', password: SECRET, fromName: 'Alpha Accounts', fromEmail: `accounts-${stamp}@alpha.test`, replyTo: 'help@alpha.test' })
record('CE-12', 'Administrator saves company A own SMTP server', 200, r.status, r.status === 200 && r.json?.settings?.passwordSet === true)
record('CE-13', 'The password is never returned', 'no password in the response', r.text.includes(SECRET) ? 'password returned' : 'hidden', !r.text.includes(SECRET))
const db = new pg.Client({ connectionString: requireDatabaseUrl() })
await db.connect()
const { rows: [stored] } = await db.query('SELECT password_enc FROM company_email_settings WHERE company_id = $1', [a?.id])
record('CE-14', 'The password is stored encrypted', 'v1:… (not the plain text)', stored?.password_enc?.slice(0, 3), stored?.password_enc?.startsWith('v1:') && !stored.password_enc.includes(SECRET))

r = await call(org.cookie, 'POST', ONE(a?.id), { to: 'boss@alpha.test' })
record('CE-15', 'Test email through company A server', 200, r.status, r.status === 200 && r.json?.via === 'company')
const mail = smtp.messages.at(-1)
record('CE-16', 'The mail goes out from company A address', `accounts-${stamp}@alpha.test`, mail?.from, (mail?.from ?? '').includes(`accounts-${stamp}@alpha.test`))
record('CE-17', 'Reply-to and company name are on the mail', 'help@alpha.test + company name', /Reply-To: help@alpha.test/i.test(mail?.body ?? '') && (mail?.body ?? '').includes('ALPHA'), /Reply-To: help@alpha.test/i.test(mail?.body ?? '') && (mail?.body ?? '').includes('ALPHA'))

r = await call(org.cookie, 'GET', LIST)
const a2 = find(r.json?.companies, nameA)
const b2 = find(r.json?.companies, nameB)
record('CE-18', 'List: company A sends from its own address', `company · accounts-${stamp}@alpha.test`, `${a2?.via} · ${a2?.sendsFrom}`, a2?.via === 'company' && a2?.sendsFrom === `accounts-${stamp}@alpha.test` && a2?.lastTestOk === true)
record('CE-19', 'List: company B still uses the default server', fallbackVia, b2?.via, b2?.via === fallbackVia)

r = await call(org.cookie, 'GET', ONE(a?.id))
record('CE-20', 'Company A email log shows the test, sent through the company server', 'sent via company', `${r.json?.log?.[0]?.status} via ${r.json?.log?.[0]?.via}`, r.json?.log?.[0]?.status === 'sent' && r.json?.log?.[0]?.via === 'company')
r = await call(org.cookie, 'GET', ONE(b2?.id))
record('CE-21', 'Company B log does not show company A mails', 0, r.json?.log?.length, r.status === 200 && r.json?.log?.length === 0)

r = await call(org.cookie, 'PUT', ONE(a?.id), { mode: 'smtp', host: '127.0.0.1', port: 2527, security: 'none', username: 'alpha', password: '', fromName: 'Alpha Accounts', fromEmail: `accounts-${stamp}@alpha.test` })
record('CE-22', 'Saving again with an empty password keeps the saved one', true, r.json?.settings?.passwordSet, r.status === 200 && r.json?.settings?.passwordSet === true)

// Company B with a different address on the same server: each company keeps its own sender.
r = await call(org.cookie, 'PUT', ONE(b2?.id), { mode: 'smtp', host: '127.0.0.1', port: 2527, security: 'none', fromName: 'Beta', fromEmail: `info-${stamp}@beta.test` })
await call(org.cookie, 'POST', ONE(b2?.id), { to: 'boss@beta.test' })
record('CE-23', 'Company B mails go out from company B address', `info-${stamp}@beta.test`, smtp.messages.at(-1)?.from, (smtp.messages.at(-1)?.from ?? '').includes(`info-${stamp}@beta.test`))

// Disabled → back to the default server.
r = await call(org.cookie, 'PUT', ONE(a?.id), { mode: 'smtp', host: '127.0.0.1', port: 2527, security: 'none', username: 'alpha', fromName: 'Alpha Accounts', fromEmail: `accounts-${stamp}@alpha.test`, enabled: false })
r = await call(org.cookie, 'GET', LIST)
record('CE-24', 'Disabled company email falls back to the default server', fallbackVia, find(r.json?.companies, nameA)?.via, find(r.json?.companies, nameA)?.via === fallbackVia)

// Failing server: the error is reported and logged.
await smtp.close()
r = await call(org.cookie, 'POST', ONE(b2?.id), { to: 'boss@beta.test' })
record('CE-25', 'Server down: the test reports the failure', 502, r.status, r.status === 502 && r.json?.ok === false)
r = await call(org.cookie, 'GET', ONE(b2?.id))
record('CE-26', 'The failure is shown on the company and in its log', 'failed', `${r.json?.settings?.lastTestOk} / ${r.json?.log?.[0]?.status}`, r.json?.settings?.lastTestOk === false && r.json?.log?.[0]?.status === 'failed')

// Connected mailbox (Email Intelligence) as the company sender.
r = await call(org.cookie, 'POST', '/api/email-intelligence/accounts', { emailAddress: `alpha-${stamp}@alpha.test`, displayName: 'Alpha Mailbox', provider: 'IMAP', imapHost: '127.0.0.1', username: `alpha-${stamp}@alpha.test`, password: `Mailbox-${stamp}`, smtpHost: '127.0.0.1', smtpPort: 2527 })
const mailboxId = r.json?.account?.id
record('CE-27', 'A mailbox is connected in Email Intelligence', 201, r.status, r.status === 201 && mailboxId)
r = await call(org.cookie, 'GET', LIST)
const box = r.json?.mailboxes?.find((m) => m.id === mailboxId)
record('CE-28', 'The mailbox is offered as a sender', true, box?.canSend, box?.canSend === true)
r = await call(org.cookie, 'PUT', ONE(a?.id), { mode: 'mailbox', mailboxId, fromName: 'Alpha via mailbox' })
record('CE-29', 'Company A sends through the connected mailbox', `mailbox · alpha-${stamp}@alpha.test`, `${r.json?.settings?.mode} · ${r.json?.settings?.fromEmail}`, r.status === 200 && r.json?.settings?.mode === 'mailbox' && r.json?.settings?.fromEmail === `alpha-${stamp}@alpha.test`)
const { rows: [boxRow] } = await db.query('SELECT password_enc FROM company_email_settings WHERE company_id = $1', [a?.id])
record('CE-30', 'Switching to a mailbox drops the old SMTP password', null, boxRow?.password_enc, boxRow && boxRow.password_enc === null)
r = await call(org.cookie, 'POST', ONE(a?.id), { to: 'boss@alpha.test' })
record('CE-31', 'Mailbox sending refuses a private / internal server address', 'refused (private address)', r.json?.error, r.status === 502 && /private|reserved/i.test(r.json?.error ?? ''))

// Back to the default.
r = await call(org.cookie, 'DELETE', ONE(a?.id))
const r2 = await call(org.cookie, 'GET', ONE(a?.id))
record('CE-32', 'Removing the company email returns it to the default server', 'no settings', r2.json?.settings, r.status === 200 && r2.json?.settings === null)

// Clean up: the mailbox, then the companies (Undo also removes their email settings).
if (mailboxId) await call(org.cookie, 'DELETE', `/api/email-intelligence/accounts/${mailboxId}`)
r = await call(org.cookie, 'POST', '/api/organization-master/import/migration/undo', { runId })
const { rows: [left] } = await db.query('SELECT count(*)::int AS n FROM company_email_settings WHERE company_id = ANY($1::uuid[])', [[a?.id, b2?.id].filter(Boolean)])
record('CE-33', 'Deleting the companies removes their email settings', 0, left?.n, r.status === 200 && left?.n === 0)
await db.end()

const failed = results.filter((x) => !x.pass).length
console.log(`\n${results.length - failed}/${results.length} passed`)
writeFileSync(process.env.RESULTS_FILE ?? '/tmp/company-email-results.json', JSON.stringify(results, null, 2))
process.exit(failed ? 1 : 0)
