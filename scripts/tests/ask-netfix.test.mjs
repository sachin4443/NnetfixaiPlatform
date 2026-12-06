// Ask Netfix: answers from live records, documents, the GST library and the guide.
// Run (after importing test-files/employees/*): ORG_EMAIL=... ORG_PASSWORD=... node scripts/tests/ask-netfix.test.mjs
const BASE = process.env.BASE_URL ?? 'http://localhost:3000'
const ORIGIN = BASE
let passed = 0, failed = 0
const check = (id, what, ok, expected, actual) => { ok ? passed++ : failed++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${id}  ${what}  expected=${expected} actual=${actual}`) }

async function signIn(email, password) {
  const r = await fetch(`${BASE}/api/auth/sign-in/email`, { method: 'POST', headers: { 'content-type': 'application/json', origin: ORIGIN }, body: JSON.stringify({ email, password }) })
  return { status: r.status, cookie: (r.headers.getSetCookie?.() ?? []).map((c) => c.split(';')[0]).join('; ') }
}
async function ask(cookie, question) {
  const r = await fetch(`${BASE}/api/ask`, { method: 'POST', headers: { 'content-type': 'application/json', origin: ORIGIN, ...(cookie ? { cookie } : {}) }, body: JSON.stringify({ question }) })
  return { status: r.status, json: await r.json().catch(() => null) }
}

let r = await ask('', 'Kitne employees hai?')
check('ASK-01', 'Ask Netfix needs a sign-in', r.status === 401, 401, r.status)
const org = await signIn(process.env.ORG_EMAIL, process.env.ORG_PASSWORD)
check('ASK-02', 'Organisation administrator signs in', org.status === 200, 200, org.status)

r = await ask(org.cookie, 'Kitne employees hai?')
const employees = r.json?.facts?.find((f) => f.key === 'employees')
check('ASK-03', 'Employee count comes from live records', Number(employees?.value) >= 20, '>=20', employees?.value)
check('ASK-04', 'Hinglish question gets a Hinglish answer', r.json?.language === 'hinglish', 'hinglish', r.json?.language)

r = await ask(org.cookie, 'Who is SMP005?')
const record = r.json?.sources?.find((s) => s.kind === 'record')
check('ASK-05', 'An employee code finds the employee record', /SMP005/.test(record?.title ?? ''), 'SMP005', record?.title)
check('ASK-06', 'A record question shows no unrelated figures', (r.json?.facts ?? []).length === 0, 0, r.json?.facts?.length)

r = await ask(org.cookie, 'Kitne departments hai?')
check('ASK-07', 'Departments are listed with employee counts', /Employees by department/.test(r.json?.answer ?? ''), 'breakdown', (r.json?.answer ?? '').slice(0, 60))

r = await ask(org.cookie, 'What does Section 16(2)(aa) say about ITC?')
const law = (r.json?.sources ?? []).filter((s) => s.kind === 'gst-law')
check('ASK-08', 'A section question is answered from the GST library', law.length > 0 && law.every((s) => /Section 16/.test(s.title)), 'Section 16 only', law.map((s) => s.title.slice(0, 30)).join(';'))

r = await ask(org.cookie, 'Employee kaise add kare?')
check('ASK-09', 'A how-to question uses the guide', (r.json?.sources ?? []).some((s) => s.kind === 'help') && /Group/.test(r.json?.answer ?? ''), 'help with Group step', r.json?.sources?.[0]?.kind)

r = await ask(org.cookie, 'x')
check('ASK-10', 'An empty question is refused', r.status === 400, 400, r.status)

console.log(`\n${passed}/${passed + failed} passed`)
process.exit(failed ? 1 : 0)
