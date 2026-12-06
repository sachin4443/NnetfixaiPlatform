// End-to-end rights test against the running app (real HTTP, real database).
const BASE = process.env.BASE_URL ?? 'http://localhost:3055'
const ORIGIN = process.env.ORIGIN ?? 'http://localhost:3000'
const results = []
let n = 0
function record(id, scenario, expected, actual, pass) {
  results.push({ id, scenario, expected, actual, pass })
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
  const cookie = (r.headers.getSetCookie?.() ?? []).map((c) => c.split(';')[0]).join('; ')
  return { status: r.status, cookie }
}
async function call(cookie, method, path, body, extra = {}) {
  const headers = { origin: ORIGIN, ...(cookie ? { cookie } : {}), ...extra }
  let payload
  if (body instanceof FormData) payload = body
  else if (body !== undefined) { headers['content-type'] = 'application/json'; payload = JSON.stringify(body) }
  const r = await fetch(`${BASE}${path}`, { method, headers, body: payload })
  const text = await r.text()
  let json = null; try { json = JSON.parse(text) } catch {}
  return { status: r.status, json, text }
}
function expectStatus(id, scenario, res, expected) {
  const ok = Array.isArray(expected) ? expected.includes(res.status) : res.status === expected
  record(id, scenario, Array.isArray(expected) ? expected.join('|') : expected, `${res.status}${res.json?.error ? ` (${res.json.error})` : ''}`, ok)
}
function expectNot(id, scenario, res, notStatus) {
  record(id, scenario, `not ${notStatus}`, `${res.status}${res.json?.error ? ` (${res.json.error})` : ''}`, res.status !== notStatus)
}

const OWNER = { email: process.env.OWNER_EMAIL, password: process.env.OWNER_PASSWORD }
const MEMBER = { email: 'rights.tester@example.com', password: 'Tester@12345' }

const owner = await signIn(OWNER.email, OWNER.password)
record('RT-01', 'Owner signs in', 200, owner.status, owner.status === 200)

// Unauthenticated
expectStatus('RT-02', 'No session: organisation records', await call('', 'GET', '/api/organization-master'), 401)

// Owner creates the member (Finance Team) and a login for them
let r = await call(owner.cookie, 'POST', '/api/user-rights', { name: 'Rights Tester', email: MEMBER.email, title: 'Accountant', department: 'Finance', company: 'MARG Group', role: 'Finance Team' })
expectStatus('RT-03', 'Owner adds a Finance Team user', r, [201, 409])
r = await call(owner.cookie, 'POST', '/api/user-rights', { type: 'login', memberEmail: MEMBER.email, password: MEMBER.password })
expectStatus('RT-04', 'Owner creates login (user becomes Active)', r, [200, 201])
// Clean slate for overrides
r = await call(owner.cookie, 'GET', '/api/user-rights')
const existing = (r.json?.memberGrants ?? []).filter((g) => g.memberEmail === MEMBER.email)
if (existing.length) await call(owner.cookie, 'PATCH', '/api/user-rights', { memberEmail: MEMBER.email, overrides: existing.map((g) => ({ accessSurface: g.accessSurface, permission: g.permission, decision: 'Inherit' })) })

const member = await signIn(MEMBER.email, MEMBER.password)
record('RT-05', 'Member signs in with the password set by owner', 200, member.status, member.status === 200)

// Shared workspace: owner creates a group company, member sees it
const code = `RT${Date.now().toString().slice(-6)}`
r = await call(owner.cookie, 'POST', '/api/group-companies', { companyName: `Rights Test Group ${code}`, groupCode: code })
const created = r.json
expectStatus('RT-06', 'Owner creates a group company', r, [200, 201])
r = await call(member.cookie, 'GET', '/api/group-companies')
const seen = JSON.stringify(r.json ?? '').includes(code)
record('RT-07', 'Member sees the owner\'s group company (same workspace data)', 'listed', seen ? 'listed' : `not listed (${r.status})`, r.status === 200 && seen)

// Role defaults for Finance Team: view yes, delete/export/import no, print yes
expectStatus('RT-08', 'Member: view Organisation records (role allows)', await call(member.cookie, 'GET', '/api/organization-master'), 200)
const groupId = created?.group?.id ?? created?.company?.id ?? created?.id ?? (JSON.stringify(created ?? {}).match(/"id":"([0-9a-f-]{36})"/) ?? [])[1]
expectStatus('RT-09', 'Member: delete group company (role denies)', await call(member.cookie, 'DELETE', `/api/group-companies?id=${groupId}`), 403)
expectStatus('RT-10', 'Member: GST export (role denies)', await call(member.cookie, 'GET', '/api/gst-intelligence/export?entity=notices&format=csv'), 403)
expectStatus('RT-11', 'Member: Organisation import (role denies)', await call(member.cookie, 'POST', '/api/organization-master/import', {}), 403)
expectNot('RT-12', 'Member: finance PDF print (role allows print)', await call(member.cookie, 'POST', '/api/finance/pdf', {}), 403)
expectStatus('RT-13', 'Member: change role rights (owner only)', await call(member.cookie, 'PATCH', '/api/user-rights', { grants: [{ roleId: 'x', accessSurface: 'Legal cases', surfaceType: 'Module', permission: 'view', decision: 'Allow' }] }), 403)
expectStatus('RT-14', 'Member: set own per-user rights (owner only)', await call(member.cookie, 'PATCH', '/api/user-rights', { memberEmail: MEMBER.email, overrides: [{ accessSurface: 'Organisation records', permission: 'delete', decision: 'Allow' }] }), 403)

// Owner gives THIS user Delete + Export, takes away Print
r = await call(owner.cookie, 'PATCH', '/api/user-rights', { memberEmail: MEMBER.email, overrides: [
  { accessSurface: 'Organisation records', permission: 'delete', decision: 'Allow' },
  { accessSurface: 'GST notices & filings', permission: 'export', decision: 'Allow' },
  { accessSurface: 'Financial records', permission: 'print', decision: 'Deny' },
] })
expectStatus('RT-15', 'Owner sets per-user Allow delete, Allow export, Deny print', r, 200)
r = await call(member.cookie, 'GET', '/api/user-rights?scope=me')
const perms = r.json?.me?.permissions ?? {}
const meOk = perms['Organisation records']?.includes('delete') && perms['GST notices & filings']?.includes('export') && !perms['Financial records']?.includes('print')
record('RT-16', 'Member\'s own rights (scope=me) reflect the overrides', 'delete+export, no print', JSON.stringify({ org: perms['Organisation records'], gst: perms['GST notices & filings'], fin: perms['Financial records'] }), Boolean(meOk))
expectNot('RT-17', 'Member: delete group company now allowed', await call(member.cookie, 'DELETE', `/api/group-companies?id=${groupId}`), 403)
expectNot('RT-18', 'Member: GST export now allowed', await call(member.cookie, 'GET', '/api/gst-intelligence/export?entity=notices&format=csv'), 403)
expectStatus('RT-19', 'Member: finance PDF print now denied', await call(member.cookie, 'POST', '/api/finance/pdf', {}), 403)
expectStatus('RT-20', 'Member: still cannot import (no override)', await call(member.cookie, 'POST', '/api/organization-master/import', {}), 403)

// Suspend -> signed out, no access
r = await call(owner.cookie, 'PATCH', '/api/user-rights', { memberEmail: MEMBER.email, status: 'Suspended' })
expectStatus('RT-21', 'Owner suspends the user', r, 200)
expectStatus('RT-22', 'Suspended user\'s old session is refused', await call(member.cookie, 'GET', '/api/organization-master'), 401)
const again = await signIn(MEMBER.email, MEMBER.password)
const afterLogin = await call(again.cookie, 'GET', '/api/organization-master')
record('RT-23', 'Suspended user signs in again but every API is refused', 403, afterLogin.status, afterLogin.status === 403)

// Audit trail
r = await call(owner.cookie, 'GET', '/api/user-rights')
const actions = (r.json?.audit ?? []).filter((e) => e.target === MEMBER.email).map((e) => e.action)
const auditOk = ['login_created', 'user_rights_changed', 'user_status_changed'].every((a) => actions.includes(a) || (a === 'login_created' && actions.includes('password_reset')))
record('RT-24', 'Audit log has login, rights and status events (no passwords)', 'present', actions.join(','), auditOk && !JSON.stringify(r.json?.audit ?? '').includes(MEMBER.password))

console.log(`\n${results.filter((x) => x.pass).length}/${results.length} passed`)
await import('node:fs').then((fs) => fs.writeFileSync(process.env.OUT ?? 'rights-results.json', JSON.stringify(results, null, 2)))
