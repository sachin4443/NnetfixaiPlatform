// End-to-end SaaS test against the running app: real HTTP, real PostgreSQL
// (master + organisation databases), mock Tally and mock SMTP servers.
//
//   BASE_URL=http://localhost:3000 ROOT_EMAIL=... ROOT_PASSWORD=... ROOT_TEMP_PASSWORD=... \
//   MARG_EMAIL=... MARG_PASSWORD=... node scripts/tests/saas-api.test.mjs
import { writeFileSync } from 'node:fs'
import pg from 'pg'
import { loadEnv, masterDatabaseUrl, requireDatabaseUrl } from '../_env.mjs'
import { startMockSmtp } from './mock-smtp.mjs'
import { startMockTally } from './mock-tally.mjs'

loadEnv()
const BASE = process.env.BASE_URL ?? 'http://localhost:3000'
const ORIGIN = process.env.ORIGIN ?? 'http://localhost:3000'
const results = []
const record = (id, scenario, expected, actual, pass) => {
  results.push({ id, scenario, expected: String(expected), actual: String(actual), pass })
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${id}  ${scenario}  expected=${expected} actual=${actual}`)
}
async function signIn(email, password) {
  // Production has sign-in rate limiting (429): wait and try again.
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
  if (body !== undefined) headers['content-type'] = 'application/json'
  const r = await fetch(`${BASE}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) })
  const text = await r.text()
  let json = null; try { json = JSON.parse(text) } catch {}
  const setCookie = (r.headers.getSetCookie?.() ?? []).map((c) => c.split(';')[0])
  return { status: r.status, json, text, setCookie }
}
const show = (res) => `${res.status}${res.json?.error ? ` (${res.json.error})` : ''}`
const expectStatus = (id, scenario, res, expected) => {
  const list = Array.isArray(expected) ? expected : [expected]
  record(id, scenario, list.join('|'), show(res), list.includes(res.status))
  return res
}
const check = (id, scenario, expected, actual) => record(id, scenario, expected, actual, String(expected) === String(actual))

const master = new pg.Client({ connectionString: masterDatabaseUrl() })
await master.connect()
const marg = new pg.Client({ connectionString: requireDatabaseUrl() })
await marg.connect()

const stamp = Date.now().toString().slice(-6)
const ROOT = { email: process.env.ROOT_EMAIL, password: process.env.ROOT_PASSWORD, temp: process.env.ROOT_TEMP_PASSWORD }
const MARG = { email: process.env.MARG_EMAIL, password: process.env.MARG_PASSWORD }
const ACME = { code: `ACME${stamp}`, admin: `admin.${stamp}@acme.test`, temp: 'AcmeTemp@1', password: 'AcmeOwn@123' }

// ---------------------------------------------------------------- root sign-in, first-login password
let root = await signIn(ROOT.email, ROOT.password)
if (root.status !== 200 && ROOT.temp) {
  root = await signIn(ROOT.email, ROOT.temp)
  expectStatus('SA-01', 'Root signs in with the temporary password', root, 200)
  expectStatus('SA-02', 'Root APIs refused until the temporary password is changed', await call(root.cookie, 'GET', '/api/root/overview'), 403)
  expectStatus('SA-03', 'Root changes the temporary password', await call(root.cookie, 'POST', '/api/account/password', { currentPassword: ROOT.temp, newPassword: ROOT.password }), 200)
} else {
  record('SA-01', 'Root signs in', 200, root.status, root.status === 200)
}
expectStatus('SA-04', 'Root dashboard figures', await call(root.cookie, 'GET', '/api/root/overview'), 200)
expectStatus('SA-05', 'Root without a support session cannot read organisation data', await call(root.cookie, 'GET', '/api/group-companies'), 403)
expectStatus('SA-06', 'No session: root API refused', await call('', 'GET', '/api/root/organizations'), 401)

// ---------------------------------------------------------------- MARG (existing data) still works
const margUser = await signIn(MARG.email, MARG.password)
expectStatus('SA-07', 'MARG Organisation Administrator signs in (logins moved to master DB)', margUser, 200)
let r = expectStatus('SA-08', 'MARG sees its existing group companies', await call(margUser.cookie, 'GET', '/api/group-companies'), 200)
const margGroupsBefore = JSON.stringify(r.json).length
r = await call(margUser.cookie, 'GET', '/api/organization/profile')
check('SA-09', 'MARG profile is organisation 1001', 1001, r.json?.organization?.orgNumber)
expectStatus('SA-10', 'Organisation user cannot call Root APIs', await call(margUser.cookie, 'GET', '/api/root/overview'), 403)

// ---------------------------------------------------------------- create organisation (Free, pending activation)
r = await call(root.cookie, 'POST', '/api/root/organizations', { code: ACME.code, name: `Acme Test ${stamp}`, gstin: '27ABCDE1234F1Z5', planCode: 'free', billingCycle: 'free', activateNow: false, adminName: 'Acme Admin', adminEmail: ACME.admin, adminPassword: ACME.temp })
expectStatus('SA-11', 'Root creates an organisation on the Free plan (pending activation)', r, 201)
const acmeId = r.json?.id
const { rows: [acmeRow] } = await master.query('SELECT org_number, database_name, status, provisioning_status, schema_version FROM organizations WHERE id = $1', [acmeId])
check('SA-12', 'New organisation: own database, provisioned Ready, status Pending activation', `saas_org_${acmeRow?.org_number}|Ready|Pending activation`, `${acmeRow?.database_name}|${acmeRow?.provisioning_status}|${acmeRow?.status}`)
const acmeDb = new pg.Client({ connectionString: (() => { const u = new URL(requireDatabaseUrl()); u.pathname = `/${acmeRow.database_name}`; return u.toString() })() })
await acmeDb.connect()
const { rows: [{ n: acmeTables }] } = await acmeDb.query(`SELECT count(*)::int AS n FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE'`)
const { rows: [{ n: margTables }] } = await marg.query(`SELECT count(*)::int AS n FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE'`)
check('SA-13', 'New organisation database has the full schema (same table count as MARG)', margTables, acmeTables)
const { rows: [{ n: acmeCompanies }] } = await acmeDb.query('SELECT count(*)::int AS n FROM group_company_master')
check('SA-14', 'New organisation starts empty (no MARG data copied)', 0, acmeCompanies)
r = await call(root.cookie, 'POST', '/api/root/organizations', { code: ACME.code, name: 'Duplicate', planCode: 'free', billingCycle: 'free', adminName: 'Xavier', adminEmail: `x.${stamp}@acme.test`, adminPassword: 'Whatever@1' })
expectStatus('SA-15', 'Duplicate organisation code refused', r, 409)
r = await call(root.cookie, 'POST', '/api/root/organizations', { code: `DUP${stamp}`, name: 'Duplicate admin', planCode: 'free', billingCycle: 'free', adminName: 'Xavier', adminEmail: MARG.email, adminPassword: 'Whatever@1' })
expectStatus('SA-16', 'An email that already belongs to another organisation is refused', r, 409)

// ---------------------------------------------------------------- org admin: forced password change, pending activation
let acme = await signIn(ACME.admin, ACME.temp)
expectStatus('SA-17', 'Acme administrator signs in with the temporary password', acme, 200)
expectStatus('SA-18', 'Business APIs refused until the password is changed', await call(acme.cookie, 'GET', '/api/group-companies'), 403)
expectStatus('SA-19', 'Acme administrator sets an own password', await call(acme.cookie, 'POST', '/api/account/password', { currentPassword: ACME.temp, newPassword: ACME.password }), 200)
r = expectStatus('SA-20', 'Pending activation: organisation data refused', await call(acme.cookie, 'GET', '/api/group-companies'), 403)
record('SA-21', 'Refusal says it waits for activation', 'contains "activation"', r.json?.error, /activation/i.test(r.json?.error ?? ''))
expectStatus('SA-22', 'Deactivating without a reason is refused', await call(root.cookie, 'PATCH', `/api/root/organizations/${acmeId}`, { action: 'status', status: 'Suspended' }), 400)
expectStatus('SA-23', 'Root activates the organisation', await call(root.cookie, 'PATCH', `/api/root/organizations/${acmeId}`, { action: 'status', status: 'Active' }), 200)
r = expectStatus('SA-24', 'Activated: Acme administrator reads its profile', await call(acme.cookie, 'GET', '/api/organization/profile'), 200)
check('SA-25', 'Acme profile: Free plan, limit 3 users', 'Free|3', `${r.json?.organization?.plan}|${r.json?.usage?.users?.limit}`)

// ---------------------------------------------------------------- isolation between organisations
const acmeGroup = `ACG${stamp}`
expectStatus('SA-26', 'Acme creates a group company', await call(acme.cookie, 'POST', '/api/group-companies', { companyName: `Acme Group ${stamp}`, groupCode: acmeGroup }), [200, 201])
const { rows: inAcme } = await acmeDb.query('SELECT 1 FROM group_company_master WHERE company_name = $1', [`Acme Group ${stamp}`])
const { rows: inMarg } = await marg.query('SELECT 1 FROM group_company_master WHERE company_name = $1', [`Acme Group ${stamp}`])
check('SA-27', "Acme's record is stored in Acme's database only", '1|0', `${inAcme.length}|${inMarg.length}`)
r = await call(margUser.cookie, 'GET', '/api/group-companies')
record('SA-28', "MARG cannot see Acme's record", 'not listed', JSON.stringify(r.json).includes(`Acme Group ${stamp}`) ? 'listed' : 'not listed', !JSON.stringify(r.json).includes(`Acme Group ${stamp}`))
r = await call(acme.cookie, 'GET', '/api/group-companies')
const { rows: [someMarg] } = await marg.query('SELECT company_name FROM group_company_master LIMIT 1')
record('SA-29', "Acme cannot see MARG's records", 'not listed', someMarg && JSON.stringify(r.json).includes(someMarg.company_name) ? 'listed' : 'not listed', !(someMarg && JSON.stringify(r.json).includes(someMarg.company_name)))
r = await call(margUser.cookie, 'GET', '/api/group-companies')
record('SA-30', 'MARG data unchanged by the new organisation', 'same size', JSON.stringify(r.json).length === margGroupsBefore ? 'same size' : 'changed', JSON.stringify(r.json).length === margGroupsBefore)
expectStatus('SA-31', 'Acme cannot open a MARG-only support context (root only)', await call(acme.cookie, 'POST', '/api/context', { organizationId: acmeId, reason: 'try to escalate' }), 403)

// ---------------------------------------------------------------- user limit of the plan
await call(acme.cookie, 'GET', '/api/user-rights') // seeds the default roles
for (let i = 1; i <= 3; i++) await call(acme.cookie, 'POST', '/api/user-rights', { name: `Acme User ${i}`, email: `u${i}.${stamp}@acme.test`, title: 'Staff', department: 'Finance', company: 'Acme', role: 'Finance Team' })
expectStatus('SA-32', 'Login for user 2 of 3 (Free plan)', await call(acme.cookie, 'POST', '/api/user-rights', { type: 'login', memberEmail: `u1.${stamp}@acme.test`, password: 'Member@1234' }), [200, 201])
expectStatus('SA-33', 'Login for user 3 of 3', await call(acme.cookie, 'POST', '/api/user-rights', { type: 'login', memberEmail: `u2.${stamp}@acme.test`, password: 'Member@1234' }), [200, 201])
r = expectStatus('SA-34', 'Login for a 4th user refused by the plan limit', await call(acme.cookie, 'POST', '/api/user-rights', { type: 'login', memberEmail: `u3.${stamp}@acme.test`, password: 'Member@1234' }), 402)
const member = await signIn(`u1.${stamp}@acme.test`, 'Member@1234')
expectStatus('SA-35', 'Acme member signs in', member, 200)
expectStatus('SA-36', 'Acme member works in Acme (rights from Acme User Rights)', await call(member.cookie, 'GET', '/api/group-companies'), 200)

// ---------------------------------------------------------------- root support session
r = await call(root.cookie, 'POST', '/api/context', { organizationId: acmeId, reason: 'short' })
expectStatus('SA-37', 'Support session needs a real reason', await call(root.cookie, 'POST', '/api/context', { organizationId: acmeId, reason: 'x' }), 400)
r = expectStatus('SA-38', 'Root opens Acme with a reason', await call(root.cookie, 'POST', '/api/context', { organizationId: acmeId, reason: 'Customer asked for help with setup' }), 200)
const supportCookie = `${root.cookie}; ${r.setCookie.find((c) => c.startsWith('nx_ctx=')) ?? ''}`
r = await call(supportCookie, 'GET', '/api/organization/profile')
check('SA-39', 'In the support session Root sees Acme', `Acme Test ${stamp}`, r.json?.organization?.name)
const { rows: supportAudit } = await master.query(`SELECT 1 FROM platform_audit_log WHERE action = 'support_session_started' AND organization_id = $1`, [acmeId])
check('SA-40', 'Support session recorded in the platform audit log', true, supportAudit.length > 0)
expectStatus('SA-41', 'Root returns to the console', await call(supportCookie, 'DELETE', '/api/context'), 200)
expectStatus('SA-42', 'Ended support session no longer opens Acme', await call(supportCookie, 'GET', '/api/organization/profile'), 403)

// ---------------------------------------------------------------- SMTP: platform + organisation
const smtp = await startMockSmtp(2526)
expectStatus('SA-43', 'Root saves the platform SMTP server', await call(root.cookie, 'PUT', '/api/root/smtp', { host: '127.0.0.1', port: 2526, security: 'none', username: 'platform-user', password: 'Platform-Secret-123', fromName: 'VantaCore', fromEmail: 'noreply@vantacore.test' }), 200)
r = await call(root.cookie, 'GET', '/api/root/smtp')
record('SA-44', 'SMTP password never returned by the API', 'absent', r.text.includes('Platform-Secret-123') ? 'present' : 'absent', !r.text.includes('Platform-Secret-123'))
const { rows: [stored] } = await master.query(`SELECT password_enc FROM smtp_settings WHERE scope = 'platform'`)
record('SA-45', 'SMTP password stored encrypted', 'v1:… not plain', stored?.password_enc?.slice(0, 3), stored?.password_enc?.startsWith('v1:') && !stored.password_enc.includes('Platform-Secret-123'))
r = expectStatus('SA-46', 'Platform test email is delivered', await call(root.cookie, 'POST', '/api/root/smtp', { to: 'ops@vantacore.test' }), 200)
check('SA-47', 'Mock SMTP received the test email', 1, smtp.messages.length)
r = await call(acme.cookie, 'GET', '/api/organization/smtp')
check('SA-48', 'Acme without own SMTP falls back to the platform server', true, r.json?.platformAvailable)
expectStatus('SA-49', 'Acme administrator saves its own SMTP server', await call(acme.cookie, 'PUT', '/api/organization/smtp', { host: '127.0.0.1', port: 2526, security: 'none', username: 'acme', password: 'Acme-Secret-1', fromName: 'Acme Accounts', fromEmail: 'accounts@acme.test' }), 200)
expectStatus('SA-50', 'Acme test email through its own server', await call(acme.cookie, 'POST', '/api/organization/smtp', { to: 'boss@acme.test' }), 200)
record('SA-51', 'Email used Acme sender', 'accounts@acme.test', smtp.messages.at(-1)?.from, (smtp.messages.at(-1)?.from ?? '').includes('accounts@acme.test'))
r = await call(root.cookie, 'GET', `/api/root/smtp?organizationId=${acmeId}`)
check('SA-52', 'Root can see / fill the SMTP of an organisation', '127.0.0.1', r.json?.settings?.host)
expectStatus('SA-53', 'Acme member (no Manage settings) cannot change SMTP', await call(member.cookie, 'PUT', '/api/organization/smtp', { host: 'evil.test', port: 25, security: 'none', fromName: 'x', fromEmail: 'x@x.test' }), 403)
await smtp.close()
r = await call(root.cookie, 'POST', '/api/root/smtp', { to: 'ops@vantacore.test' })
expectStatus('SA-54', 'Test with the SMTP server down reports the failure (no fake success)', r, 502)
const { rows: failedMail } = await master.query(`SELECT 1 FROM email_log WHERE status = 'failed' AND to_address = 'ops@vantacore.test'`)
check('SA-55', 'Failed email recorded in the email log', true, failedMail.length > 0)

// ---------------------------------------------------------------- Tally: TallyPrime and Tally.ERP 9 auto-detect
const prime = await startMockTally('prime', 9101)
const erp9 = await startMockTally('erp9', 9102)
r = expectStatus('SA-56', 'Acme adds a Tally connection (TallyPrime mock)', await call(acme.cookie, 'POST', '/api/integrations/tally', { name: 'Prime', host: '127.0.0.1', port: 9101, tallyCompany: 'Mock Traders Pvt Ltd' }), 201)
const primeId = r.json?.id
r = await call(acme.cookie, 'POST', `/api/integrations/tally/${primeId}`, { action: 'test' })
check('SA-57', 'Detected TallyPrime with collection requests', 'TallyPrime|collection', `${r.json?.product}|${r.json?.style}`)
r = await call(acme.cookie, 'POST', `/api/integrations/tally/${primeId}`, { action: 'sync', kind: 'all', from: '2025-04-01', to: '2026-03-31' })
check('SA-58', 'TallyPrime sync: 3 ledgers, 2 vouchers', '3|2', `${r.json?.ledgers}|${r.json?.vouchers}`)
r = await call(acme.cookie, 'POST', `/api/integrations/tally/${primeId}`, { action: 'sync', kind: 'all', from: '2025-04-01', to: '2026-03-31' })
const { rows: [primeCounts] } = await acmeDb.query('SELECT (SELECT count(*) FROM tally_ledgers WHERE connection_id = $1)::int AS l, (SELECT count(*) FROM tally_vouchers WHERE connection_id = $1)::int AS v', [primeId])
check('SA-59', 'Second sync updates, no duplicates', '3|2', `${primeCounts.l}|${primeCounts.v}`)
const { rows: [gst] } = await acmeDb.query(`SELECT gstin FROM tally_ledgers WHERE connection_id = $1 AND name = 'ABC Traders'`, [primeId])
check('SA-60', 'GSTIN read from TallyPrime GST details', '27ABCDE1234F1Z5', gst?.gstin)
r = expectStatus('SA-61', 'Acme adds a Tally.ERP 9 connection', await call(acme.cookie, 'POST', '/api/integrations/tally', { name: 'ERP9', host: '127.0.0.1', port: 9102 }), 201)
const erpId = r.json?.id
r = await call(acme.cookie, 'POST', `/api/integrations/tally/${erpId}`, { action: 'test' })
check('SA-62', 'Detected Tally.ERP 9, fell back to legacy requests (UTF-16 reply)', 'Tally.ERP 9|legacy', `${r.json?.product}|${r.json?.style}`)
r = await call(acme.cookie, 'POST', `/api/integrations/tally/${erpId}`, { action: 'sync', kind: 'all', from: '2025-04-01', to: '2026-03-31' })
check('SA-63', 'Tally.ERP 9 sync: 3 ledgers, 2 vouchers', '3|2', `${r.json?.ledgers}|${r.json?.vouchers}`)
const { rows: [entries] } = await acmeDb.query(`SELECT jsonb_array_length(entries) AS n, amount::float AS amount FROM tally_vouchers WHERE connection_id = $1 AND voucher_number = 'S-1'`, [erpId])
check('SA-64', 'ERP 9 voucher lines and amount parsed', '3|-25000', `${entries?.n}|${entries?.amount}`)
await prime.close(); await erp9.close()
r = await call(acme.cookie, 'POST', `/api/integrations/tally/${primeId}`, { action: 'sync', kind: 'ledgers' })
expectStatus('SA-65', 'Tally not running: sync reports failure honestly', r, 502)
const { rows: [failedRun] } = await acmeDb.query(`SELECT status, error FROM tally_sync_runs WHERE connection_id = $1 ORDER BY started_at DESC LIMIT 1`, [primeId])
check('SA-66', 'Failed sync recorded in history', 'failed', failedRun?.status)
const { rows: margTally } = await marg.query(`SELECT 1 FROM tally_connections WHERE name IN ('Prime', 'ERP9') AND host = '127.0.0.1' AND port IN (9101, 9102)`)
check('SA-67', "Acme's Tally data is not in MARG's database", 0, margTally.length)
r = await call(margUser.cookie, 'GET', `/api/integrations/tally/${primeId}?view=ledgers`)
expectStatus('SA-68', "MARG cannot read Acme's Tally connection by id", r, 404)

// ---------------------------------------------------------------- plan change and billing
expectStatus('SA-69', 'Free plan cannot be invoiced', await call(root.cookie, 'POST', '/api/root/invoices', { organizationId: acmeId }), 409)
expectStatus('SA-70', 'Root moves Acme to Starter (yearly)', await call(root.cookie, 'PATCH', `/api/root/organizations/${acmeId}`, { action: 'subscription', planCode: 'starter', billingCycle: 'yearly', subscriptionStart: '2026-01-01', subscriptionExpiry: '2026-12-31' }), 200)
r = expectStatus('SA-71', 'Invoice created for the next period', await call(root.cookie, 'POST', '/api/root/invoices', { organizationId: acmeId }), 201)
const invoiceId = r.json?.id
check('SA-72', 'Invoice total = Starter yearly + 18% GST', 49990 * 1.18, r.json?.total)
r = await call(root.cookie, 'POST', `/api/root/invoices/${invoiceId}`, { action: 'payment', amount: 58988.2, method: 'UPI', reference: 'PENDING-1', status: 'Pending' })
check('SA-73', 'A Pending payment does not mark the invoice paid', 'Pending', r.json?.invoiceStatus)
r = await call(root.cookie, 'POST', `/api/root/invoices/${invoiceId}`, { action: 'payment', amount: 58988.2, method: 'Bank transfer', reference: 'UTR123', status: 'Confirmed' })
check('SA-74', 'A Confirmed payment marks it Paid', 'Paid', r.json?.invoiceStatus)
const { rows: [renewed] } = await master.query(`SELECT to_char(subscription_expiry, 'YYYY-MM-DD') AS e FROM organizations WHERE id = $1`, [acmeId])
check('SA-75', 'Paid invoice extends the subscription to the end of the period', '2027-12-31', renewed?.e)

// ---------------------------------------------------------------- suspension, expiry, audit, login history
expectStatus('SA-76', 'Root suspends Acme with a reason', await call(root.cookie, 'PATCH', `/api/root/organizations/${acmeId}`, { action: 'status', status: 'Suspended', reason: 'Test suspension' }), 200)
expectStatus('SA-77', 'Suspended: Acme sessions are signed out', await call(acme.cookie, 'GET', '/api/organization/profile'), 401)
acme = await signIn(ACME.admin, ACME.password)
r = expectStatus('SA-78', 'Suspended: signing in again does not give access', await call(acme.cookie, 'GET', '/api/group-companies'), 403)
await call(root.cookie, 'PATCH', `/api/root/organizations/${acmeId}`, { action: 'status', status: 'Active' })
await master.query(`UPDATE organizations SET subscription_expiry = current_date - 1 WHERE id = $1`, [acmeId])
r = await call(acme.cookie, 'GET', '/api/group-companies')
record('SA-79', 'Expired paid subscription blocks access', '403 + expired', show(r), r.status === 403 && /expired/i.test(r.json?.error ?? ''))
await master.query(`UPDATE organizations SET subscription_expiry = '2027-12-31' WHERE id = $1`, [acmeId])
await signIn(ACME.admin, 'wrong-password')
const { rows: failures } = await master.query(`SELECT 1 FROM login_events WHERE email = $1 AND NOT success`, [ACME.admin])
check('SA-80', 'Failed login recorded for monitoring', true, failures.length > 0)
r = await call(root.cookie, 'GET', '/api/root/audit?q=' + encodeURIComponent(stamp))
record('SA-81', 'Platform audit has the organisation creation', 'organization_created', (r.json?.rows ?? []).map((x) => x.action).join(','), (r.json?.rows ?? []).some((x) => x.action === 'organization_created'))
const { rows: logs } = await master.query(`SELECT detail::text AS d FROM platform_audit_log`)
record('SA-82', 'No password in the audit log', 'none', logs.some((x) => /AcmeTemp@1|AcmeOwn@123|Member@1234|Secret/.test(x.d ?? '')) ? 'found' : 'none', !logs.some((x) => /AcmeTemp@1|AcmeOwn@123|Member@1234|Secret/.test(x.d ?? '')))
r = await call(root.cookie, 'GET', `/api/root/organizations?q=${ACME.code}`)
check('SA-83', 'Organisation list search finds Acme', 1, r.json?.total)

await acmeDb.end(); await marg.end(); await master.end()
const passed = results.filter((x) => x.pass).length
console.log(`\n${passed}/${results.length} passed`)
writeFileSync(process.env.RESULTS_FILE ?? '/tmp/saas-results.json', JSON.stringify({ when: new Date().toISOString(), base: BASE, results }, null, 2))
process.exit(passed === results.length ? 0 : 1)
