// PDF user guides: who may list and download which guide (real sign-ins for the three audiences).
//   BASE_URL=... ROOT_EMAIL=... ROOT_PASSWORD=... ORG_EMAIL=... ORG_PASSWORD=... USER_EMAIL=... USER_PASSWORD=... \
//   node scripts/tests/help-guides.test.mjs
import { writeFileSync } from 'node:fs'

const BASE = process.env.BASE_URL ?? 'http://localhost:3000'
const ORIGIN = process.env.ORIGIN ?? 'http://localhost:3000'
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
const list = async (cookie) => {
  const r = await fetch(`${BASE}/api/help/guides`, { headers: cookie ? { cookie } : {} })
  const json = await r.json().catch(() => null)
  return { status: r.status, keys: (json?.guides ?? []).map((g) => g.key).join(','), guides: json?.guides ?? [] }
}
const download = async (cookie, key) => {
  const r = await fetch(`${BASE}/api/help/guides?key=${key}`, { headers: cookie ? { cookie } : {} })
  const bytes = Buffer.from(await r.arrayBuffer())
  return { status: r.status, type: r.headers.get('content-type'), disposition: r.headers.get('content-disposition') ?? '', pdf: bytes.subarray(0, 5).toString() === '%PDF-', size: bytes.length }
}
const ask = async (cookie, question) => {
  const r = await fetch(`${BASE}/api/help/ask`, { method: 'POST', headers: { origin: ORIGIN, 'content-type': 'application/json', cookie }, body: JSON.stringify({ question }) })
  return (await r.json().catch(() => null))?.articles?.[0]?.id ?? '-'
}

const root = await signIn(process.env.ROOT_EMAIL, process.env.ROOT_PASSWORD)
const org = await signIn(process.env.ORG_EMAIL, process.env.ORG_PASSWORD)
const user = await signIn(process.env.USER_EMAIL, process.env.USER_PASSWORD)
record('HG-01', 'Root, organisation administrator and company user sign in', '200/200/200', `${root.status}/${org.status}/${user.status}`, root.status === 200 && org.status === 200 && user.status === 200)

let r = await list('')
record('HG-02', 'No session: list refused', 401, r.status, r.status === 401)
let d = await download('', 'company-user')
record('HG-03', 'No session: download refused', 401, d.status, d.status === 401)

r = await list(root.cookie)
record('HG-04', 'Root sees all four PDFs', 'root-admin,organisation-admin,company-user,test-report', r.keys, r.keys === 'root-admin,organisation-admin,company-user,test-report')
record('HG-05', 'Every listed PDF is published on the server (size shown)', 'all sizes', r.guides.map((g) => g.sizeKb).join(','), r.guides.length === 4 && r.guides.every((g) => g.sizeKb > 50))
r = await list(org.cookie)
record('HG-06', 'Organisation administrator sees their guide and the company user guide', 'organisation-admin,company-user', r.keys, r.keys === 'organisation-admin,company-user')
r = await list(user.cookie)
record('HG-07', 'Company user sees only the company user guide', 'company-user', r.keys, r.keys === 'company-user')

for (const [id, who, key] of [['HG-08', root, 'root-admin'], ['HG-09', root, 'test-report'], ['HG-10', org, 'organisation-admin'], ['HG-11', org, 'company-user'], ['HG-12', user, 'company-user']]) {
  d = await download(who.cookie, key)
  record(id, `Download ${key} (${who === root ? 'Root' : who === org ? 'organisation admin' : 'company user'}) → real PDF as attachment`, '200 application/pdf %PDF', `${d.status} ${d.type} ${d.pdf ? '%PDF' : 'not a PDF'} ${Math.round(d.size / 1024)} KB`, d.status === 200 && d.type === 'application/pdf' && d.pdf && /attachment; filename="NetfixAI-/.test(d.disposition))
}
d = await download(user.cookie, 'root-admin')
record('HG-13', 'Company user cannot download the Root guide', 403, d.status, d.status === 403)
d = await download(user.cookie, 'organisation-admin')
record('HG-14', 'Company user cannot download the organisation administrator guide', 403, d.status, d.status === 403)
d = await download(org.cookie, 'test-report')
record('HG-15', 'Organisation administrator cannot download the test report', 403, d.status, d.status === 403)
d = await download(org.cookie, '../../.env')
record('HG-16', 'A file name instead of a guide key is refused (no path access)', 403, d.status, d.status === 403)

record('HG-17', 'Help assistant: "user guide pdf kahan hai" (organisation admin)', 'org-guides', await ask(org.cookie, 'user guide pdf kahan hai'), (await ask(org.cookie, 'user guide pdf kahan hai')) === 'org-guides')
record('HG-18', 'Help assistant: "test report download" (Root)', 'root-guides', await ask(root.cookie, 'test report download'), (await ask(root.cookie, 'test report download')) === 'root-guides')

const failed = results.filter((x) => !x.pass)
console.log(`\n${results.length - failed.length}/${results.length} passed`)
writeFileSync(process.env.RESULTS_FILE ?? '/tmp/help-guides-results.json', JSON.stringify(results, null, 2))
process.exit(failed.length ? 1 : 0)
