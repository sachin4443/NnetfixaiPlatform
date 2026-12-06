// Help assistant API test against the running app (real sign-ins for the three audiences).
//   BASE_URL=... ROOT_EMAIL=... ROOT_PASSWORD=... ORG_EMAIL=... ORG_PASSWORD=... USER_EMAIL=... USER_PASSWORD=... \
//   node scripts/tests/help-assistant.test.mjs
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
async function ask(cookie, question, language) {
  const r = await fetch(`${BASE}/api/help/ask`, { method: 'POST', headers: { origin: ORIGIN, 'content-type': 'application/json', ...(cookie ? { cookie } : {}) }, body: JSON.stringify({ question, ...(language ? { language } : {}) }) })
  const json = await r.json().catch(() => null)
  return { status: r.status, json }
}
const top = (r) => r.json?.articles?.[0]?.id ?? '-'

const root = await signIn(process.env.ROOT_EMAIL, process.env.ROOT_PASSWORD)
const org = await signIn(process.env.ORG_EMAIL, process.env.ORG_PASSWORD)
const user = await signIn(process.env.USER_EMAIL, process.env.USER_PASSWORD)
record('HA-01', 'Root, organisation administrator and company user sign in', '200/200/200', `${root.status}/${org.status}/${user.status}`, root.status === 200 && org.status === 200 && user.status === 200)

let r = await ask('', 'user ko active kaise kare')
record('HA-02', 'No session: refused', 401, r.status, r.status === 401)
r = await ask(org.cookie, ' ')
record('HA-03', 'Empty question refused', 400, r.status, r.status === 400)

// Root Administrator
const rootCases = [
  ['HA-04', 'Nayi organisation kaise banaye?', 'root-create-organisation'],
  ['HA-05', 'organisation ko active kaise kare', 'root-activate-organisation'],
  ['HA-06', 'plan ya expiry kaise badle', 'root-plans|root-subscription'],
  ['HA-07', 'admin ka password bhool gaya', 'root-reset-admin'],
  ['HA-08', 'where do I record a payment for an invoice', 'root-billing'],
  ['HA-09', 'SMTP kahan set kare?', 'root-smtp'],
]
for (const [id, q, expected] of rootCases) {
  r = await ask(root.cookie, q)
  record(id, `Root: "${q}"`, expected, `${r.status} ${top(r)}`, r.status === 200 && expected.split('|').includes(top(r)) && r.json?.audience === 'root')
}
r = await ask(root.cookie, 'user ko active kaise kare')
record('HA-10', 'Root: activating an organisation\'s user → support session explained', 'Open organisation (support)', r.json?.answer?.slice(0, 80), /Open organisation \(support\)/.test(r.json?.answer ?? '') || (r.json?.articles ?? []).some((a) => a.id === 'root-users'))

// Organisation administrator
const orgCases = [
  ['HA-11', 'user ko active kaise kru', 'org-activate-user'],
  ['HA-12', 'rights kaise dete hai', 'org-user-rights'],
  ['HA-13', 'mujhe kisi user ko delete ka right dena hai', 'org-user-rights'],
  ['HA-14', 'portal ki setting kha hai', 'org-settings'],
  ['HA-15', 'naya user kaise add kare', 'org-add-user'],
  ['HA-16', 'Tally kaise connect kare', 'org-tally'],
  ['HA-17', 'excel se employees import karna hai', 'org-import'],
  ['HA-18', 'how do I create a custom role', 'org-roles'],
]
for (const [id, q, expected] of orgCases) {
  r = await ask(org.cookie, q)
  record(id, `Organisation admin: "${q}"`, expected, `${r.status} ${top(r)}`, r.status === 200 && top(r) === expected && r.json?.audience === 'org-admin')
}
r = await ask(org.cookie, 'user ko active kaise kru')
record('HA-19', 'Answer carries steps and the screen to open (User rights → Users)', 'nav=User rights click=Users', JSON.stringify(r.json?.articles?.[0]?.where), r.json?.articles?.[0]?.where?.nav === 'User rights' && r.json?.articles?.[0]?.where?.click === 'Users' && r.json?.articles?.[0]?.steps?.length >= 2)
r = await ask(org.cookie, 'user ko active kaise kru', 'hinglish')
record('HA-20', 'Hinglish chosen → Hinglish answer', 'hinglish + "dabaiye"', `${r.json?.language} ${r.json?.answer?.slice(0, 60)}`, r.json?.language === 'hinglish' && /dabaiye|kholiye/.test(r.json?.answer ?? ''))
r = await ask(org.cookie, 'How do I activate a user?')
record('HA-21', 'English question → English answer', 'en', `${r.json?.language} ${r.json?.answer?.slice(0, 60)}`, r.json?.language === 'en' && /^User rights/.test(r.json?.answer ?? ''))
r = await ask(org.cookie, 'GST notice kahan dekhu')
record('HA-22', '"Where is …" answered with the menu', 'GST intelligence', r.json?.menus?.[0]?.label, r.json?.menus?.[0]?.label === 'GST intelligence' && /GST intelligence/.test(r.json?.answer ?? ''))
r = await ask(org.cookie, 'kaunsa menu employees ka kaam karta hai')
record('HA-23', 'Which menu does what: Employees', 'Employees', r.json?.menus?.[0]?.label, r.json?.menus?.[0]?.label === 'Employees')
r = await ask(org.cookie, 'new organisation kaise banaye')
record('HA-24', 'Organisation admin asking a Root-only task → told who does it', 'Root Administrator', r.json?.answer?.slice(0, 90), /Root Administrator|platform/.test(r.json?.answer ?? '') || top(r) === 'org-companies')

// Answer languages (default English; Hindi and Tamil are built in; others need the AI service)
r = await ask(org.cookie, 'user ko active kaise kru', 'en')
record('HL-01', 'English chosen → English answer even for a Hinglish question', 'en', `${r.json?.language} ${r.json?.answer?.slice(0, 50)}`, r.json?.language === 'en' && !/dabaiye|kholiye/.test(r.json?.answer ?? '') && top(r) === 'org-activate-user')
r = await ask(org.cookie, 'user ko active kaise kru', 'hi')
record('HL-02', 'Hindi chosen → answer in Devanagari', 'hi + Devanagari', `${r.json?.language} ${r.json?.answer?.slice(0, 40)}`, r.json?.language === 'hi' && /[\u0900-\u097F]/.test(r.json?.answer ?? '') && top(r) === 'org-activate-user')
r = await ask(org.cookie, 'यूज़र को सक्रिय कैसे करें', 'hi')
record('HL-03', 'Question typed in Hindi finds the right article', 'org-activate-user', top(r), top(r) === 'org-activate-user')
r = await ask(org.cookie, 'பயனரை செயல்படுத்துவது எப்படி', 'ta')
record('HL-04', 'Question typed in Tamil → Tamil answer, right article', 'ta + Tamil + org-activate-user', `${r.json?.language} ${top(r)} ${r.json?.answer?.slice(0, 30)}`, r.json?.language === 'ta' && /[\u0B80-\u0BFF]/.test(r.json?.answer ?? '') && top(r) === 'org-activate-user')
r = await ask(org.cookie, 'portal ki setting kha hai', 'hi')
record('HL-05', 'Menu names in a Hindi answer match the Hindi sidebar', 'name = सेटिंग्स', `${r.json?.menus?.[0]?.label}/${r.json?.menus?.[0]?.name}`, r.json?.menus?.[0]?.label === 'Settings' && /सेटिंग/.test(r.json?.menus?.[0]?.name ?? ''))
r = await ask(org.cookie, 'how do I activate a user', 'te')
record('HL-06', 'Telugu (AI language) without an AI key → English guide answer with a notice', 'answerLanguage=en + notice', `${r.json?.language}/${r.json?.answerLanguage} ${r.json?.notice?.slice(0, 40)}`, process.env.EXPECT_SOURCE === 'ai' ? r.json?.source === 'ai' : (r.json?.language === 'te' && r.json?.answerLanguage === 'en' && /Telugu/.test(r.json?.notice ?? '') && top(r) === 'org-activate-user'))
r = await ask(org.cookie, 'user ko active kaise kru', 'klingon')
record('HL-07', 'Unknown language code falls back to the profile language (English)', 'en', r.json?.language, r.status === 200 && r.json?.language === 'en')

// Company user (limited rights)
r = await ask(user.cookie, 'naya user kaise add kare')
record('HA-25', 'Company user asking an administrator task → "your administrator does this"', 'administrator', r.json?.answer?.slice(0, 90), r.status === 200 && r.json?.audience === 'user' && /administrator/i.test(r.json?.answer ?? '') && r.json?.articles?.length === 0)
r = await ask(user.cookie, 'excel export kaise kare')
record('HA-26', 'Company user without Export right → told which right is missing', 'rightNote', r.json?.articles?.[0]?.rightNote, /Export|export/.test(r.json?.articles?.[0]?.rightNote ?? '') && /ask your organisation administrator/i.test(r.json?.answer ?? ''))
r = await ask(user.cookie, 'apna password kaise badlu')
record('HA-27', 'Company user: own password', 'org-own-password', top(r), top(r) === 'org-own-password')
r = await ask(user.cookie, 'export button nahi dikh raha')
record('HA-28', 'Company user: missing button explained', 'org-no-access', top(r), top(r) === 'org-no-access')
r = await ask(user.cookie, 'qwerty zxcv')
record('HA-29', 'Unknown question: honest "not found" with a hint (no invented answer)', 'not found', r.json?.answer?.slice(0, 60), r.status === 200 && r.json?.articles?.length === 0 && /could not find|nahi mila/i.test(r.json?.answer ?? ''))
record('HA-30', 'Without an AI key the answer comes from the guide', 'guide', r.json?.source, r.json?.source === (process.env.EXPECT_SOURCE ?? 'guide'))

// Rate limit
let limitedStatus = 0
for (let i = 0; i < 32 && limitedStatus !== 429; i++) limitedStatus = (await ask(user.cookie, 'settings kahan hai')).status
record('HA-31', 'More than 30 questions a minute → 429', 429, limitedStatus, limitedStatus === 429)

const failed = results.filter((x) => !x.pass)
console.log(`\n${results.length - failed.length}/${results.length} passed`)
writeFileSync(process.env.RESULTS_FILE ?? '/tmp/help-results.json', JSON.stringify(results, null, 2))
process.exit(failed.length ? 1 : 0)
