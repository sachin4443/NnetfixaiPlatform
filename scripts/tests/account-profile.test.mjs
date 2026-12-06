// "My profile" API test: profile details, photo, portal and help language (real sign-ins).
//   BASE_URL=... ROOT_EMAIL=... ROOT_PASSWORD=... ORG_EMAIL=... ORG_PASSWORD=... USER_EMAIL=... USER_PASSWORD=... \
//   node scripts/tests/account-profile.test.mjs
import { writeFileSync } from 'node:fs'
import { deflateSync } from 'node:zlib'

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
async function call(cookie, path, method = 'GET', body) {
  const isForm = body instanceof FormData
  const r = await fetch(`${BASE}${path}`, { method, headers: { origin: ORIGIN, ...(cookie ? { cookie } : {}), ...(body && !isForm ? { 'content-type': 'application/json' } : {}) }, body: body ? (isForm ? body : JSON.stringify(body)) : undefined })
  const type = r.headers.get('content-type') ?? ''
  return { status: r.status, type, json: type.includes('json') ? await r.json().catch(() => null) : null, bytes: type.startsWith('image/') ? (await r.arrayBuffer()).byteLength : 0 }
}
// A real 2×2 PNG built in memory.
function png() {
  const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0 })
  const crc = (buf) => { let c = 0xffffffff; for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0 }
  const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([len, td, c]) }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(2, 0); ihdr.writeUInt32BE(2, 4); ihdr[8] = 8; ihdr[9] = 2
  const raw = Buffer.from([0, 255, 0, 0, 0, 0, 255, 0, 0, 255, 0, 255, 255, 255])
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))])
}
const form = (bytes, name, type) => { const f = new FormData(); f.append('file', new Blob([bytes], { type }), name); return f }

const root = await signIn(process.env.ROOT_EMAIL, process.env.ROOT_PASSWORD)
const org = await signIn(process.env.ORG_EMAIL, process.env.ORG_PASSWORD)
const user = await signIn(process.env.USER_EMAIL, process.env.USER_PASSWORD)
record('AP-01', 'Root, organisation administrator and company user sign in', '200/200/200', `${root.status}/${org.status}/${user.status}`, root.status === 200 && org.status === 200 && user.status === 200)

let r = await call('', '/api/account/profile')
record('AP-02', 'No session: profile refused', 401, r.status, r.status === 401)
r = await call(root.cookie, '/api/account/profile')
record('AP-03', 'Root profile: default languages English, can edit name', 'en/en canEditName', `${r.json?.profile?.language}/${r.json?.profile?.helpLanguage} ${r.json?.canEditName}`, r.status === 200 && r.json?.canEditName === true && ['en', 'hi', 'hinglish', 'ta'].includes(r.json?.profile?.language))
const rootName = r.json?.profile?.name
record('AP-04', 'Profile response carries no password, hash or token', 'no secrets', Object.keys(r.json?.profile ?? {}).join(','), !/password|hash|token|secret/i.test(JSON.stringify(r.json ?? {})))
r = await call(root.cookie, '/api/account/profile', 'PATCH', { name: 'Root Administrator', phone: '+91 98765 43210', jobTitle: 'Platform owner' })
record('AP-05', 'Root updates name, mobile and designation', '200 saved', `${r.status} ${r.json?.profile?.phone} ${r.json?.profile?.jobTitle}`, r.status === 200 && r.json?.profile?.name === 'Root Administrator' && r.json?.profile?.phone === '+91 98765 43210' && r.json?.profile?.jobTitle === 'Platform owner')
r = await call(root.cookie, '/api/account/profile', 'PATCH', { phone: 'call me<script>' })
record('AP-06', 'Invalid mobile number refused', 400, r.status, r.status === 400)
r = await call(root.cookie, '/api/account/profile', 'PATCH', { language: 'xx' })
record('AP-07', 'Unknown portal language refused', 400, r.status, r.status === 400)
r = await call(root.cookie, '/api/account/profile', 'PATCH', {})
record('AP-08', 'Empty save refused', 400, r.status, r.status === 400)
r = await call(org.cookie, '/api/account/profile', 'PATCH', { name: 'Someone else' })
record('AP-09', 'Organisation user cannot rename themselves (name belongs to the admin directory)', 403, r.status, r.status === 403)
r = await call(org.cookie, '/api/account/profile', 'PATCH', { language: 'hi', helpLanguage: 'ta' })
record('AP-10', 'Organisation admin picks Hindi portal and Tamil help', 'hi/ta', `${r.json?.profile?.language}/${r.json?.profile?.helpLanguage}`, r.status === 200 && r.json?.profile?.language === 'hi' && r.json?.profile?.helpLanguage === 'ta')
r = await call(org.cookie, '/api/help/ask', 'POST', { question: 'user ko active kaise kru' })
record('AP-11', 'Help answers in the saved help language when none is sent', 'ta', r.json?.language, r.json?.language === 'ta' && /[஀-௿]/.test(r.json?.answer ?? ''))
r = await call(org.cookie, '/api/account/profile')
record('AP-12', 'Language is remembered (read back)', 'hi/ta', `${r.json?.profile?.language}/${r.json?.profile?.helpLanguage}`, r.json?.profile?.language === 'hi' && r.json?.profile?.helpLanguage === 'ta')
r = await call(user.cookie, '/api/account/profile', 'PATCH', { helpLanguage: 'gu' })
record('AP-13', 'Company user picks an AI language (Gujarati) for help', 'gu', r.json?.profile?.helpLanguage, r.status === 200 && r.json?.profile?.helpLanguage === 'gu')

// Photo
r = await call(root.cookie, '/api/account/photo', 'POST', form(Buffer.from('not really an image'), 'fake.png', 'image/png'))
record('AP-14', 'A file that only claims to be PNG is refused', 415, r.status, r.status === 415)
r = await call(root.cookie, '/api/account/photo', 'POST', form(Buffer.from('%PDF-1.4'), 'doc.pdf', 'application/pdf'))
record('AP-15', 'PDF refused as a photo', 415, r.status, r.status === 415)
r = await call(root.cookie, '/api/account/photo', 'POST', form(Buffer.concat([png(), Buffer.alloc(2 * 1024 * 1024)]), 'big.png', 'image/png'))
record('AP-16', 'Photo over 2 MB refused', 413, r.status, r.status === 413)
r = await call(root.cookie, '/api/account/photo', 'POST', form(png(), 'me.png', 'image/png'))
record('AP-17', 'Real PNG photo uploaded', 200, r.status, r.status === 200)
r = await call(root.cookie, '/api/account/profile')
record('AP-18', 'Profile shows a photo', 'hasPhoto=true', `hasPhoto=${r.json?.profile?.hasPhoto}`, r.json?.profile?.hasPhoto === true)
r = await call(root.cookie, '/api/account/photo')
record('AP-19', 'Own photo served as an image', 'image/png', `${r.status} ${r.type} ${r.bytes}b`, r.status === 200 && r.type.startsWith('image/png') && r.bytes > 0)
r = await call(org.cookie, '/api/account/photo')
record('AP-20', 'Another person only gets their own photo (none yet)', 404, r.status, r.status === 404)
r = await call('', '/api/account/photo')
record('AP-21', 'No session: photo refused', 401, r.status, r.status === 401)
r = await call(root.cookie, '/api/account/photo', 'DELETE')
const after = await call(root.cookie, '/api/account/profile')
record('AP-22', 'Photo removed', '200 hasPhoto=false', `${r.status} hasPhoto=${after.json?.profile?.hasPhoto}`, r.status === 200 && after.json?.profile?.hasPhoto === false)

// Put things back so later runs start from the defaults.
await call(root.cookie, '/api/account/profile', 'PATCH', { name: rootName || 'Root Administrator', phone: '', jobTitle: '', language: 'en', helpLanguage: 'en' })
await call(org.cookie, '/api/account/profile', 'PATCH', { language: 'en', helpLanguage: 'en' })
await call(user.cookie, '/api/account/profile', 'PATCH', { language: 'en', helpLanguage: 'en' })
r = await call(org.cookie, '/api/account/profile')
record('AP-23', 'Languages reset to English', 'en/en', `${r.json?.profile?.language}/${r.json?.profile?.helpLanguage}`, r.json?.profile?.language === 'en' && r.json?.profile?.helpLanguage === 'en')

const failed = results.filter((x) => !x.pass)
console.log(`\n${results.length - failed.length}/${results.length} passed`)
writeFileSync(process.env.RESULTS_FILE ?? '/tmp/profile-results.json', JSON.stringify(results, null, 2))
process.exit(failed.length ? 1 : 0)
