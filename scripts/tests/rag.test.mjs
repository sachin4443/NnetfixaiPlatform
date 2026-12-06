// RAG knowledge base without an AI service: upload (text, text PDF, scanned PDF via OCR),
// keyword search, rights to own documents only, delete. Fictional sample files only.
//   BASE_URL=... ORG_EMAIL/ORG_PASSWORD FILES_DIR=<finance-samples output> node scripts/tests/rag.test.mjs
import { readFileSync, writeFileSync } from 'node:fs'
import { loadEnv } from '../_env.mjs'

loadEnv()
const BASE = process.env.BASE_URL ?? 'http://localhost:3000'
const ORIGIN = process.env.ORIGIN ?? 'http://localhost:3000'
const DIR = process.env.FILES_DIR ?? '/tmp/finance-samples'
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
  return { status: r.status, json }
}
const upload = (cookie, title, name, data) => {
  const form = new FormData()
  form.set('title', title)
  form.set('file', new Blob([data]), name)
  return call(cookie, 'POST', '/api/rag/documents', form)
}
const search = (cookie, query) => call(cookie, 'POST', '/api/rag/search', { query })

const org = await signIn(process.env.ORG_EMAIL, process.env.ORG_PASSWORD)
record('RAG-01', 'Organisation administrator signs in', 200, org.status, org.status === 200)
let r = await call('', 'GET', '/api/rag/documents')
record('RAG-02', 'Knowledge base needs a sign-in', 401, r.status, r.status === 401)
r = await search('', 'appeal')
record('RAG-03', 'Search needs a sign-in', 401, r.status, r.status === 401)

const ids = []
r = await upload(org.cookie, 'SAMPLE assessment order', 'sample-order.txt', 'Sample assessment order for FY 2024-25. Demand of Rs 1,20,000 under section 143(3). The appeal must be filed within 30 days of this order.')
ids.push(r.json?.id)
record('RAG-04', 'A text file is indexed without an AI service', '201 · keyword', `${r.status} · ${r.json?.search}`, r.status === 201 && r.json?.chunk_count >= 1)
r = await upload(org.cookie, 'SAMPLE statement (text PDF)', 'sample-statement.pdf', readFileSync(`${DIR}/sample-statement-apr-2026.pdf`))
ids.push(r.json?.id)
record('RAG-05', 'A text PDF is indexed', 201, r.status, r.status === 201 && r.json?.chunk_count >= 1 && !r.json?.note)
r = await upload(org.cookie, 'SAMPLE statement (scanned)', 'sample-scanned.pdf', readFileSync(`${DIR}/sample-statement-apr-2026-scanned.pdf`))
ids.push(r.json?.id)
record('RAG-06', 'A scanned PDF is read with OCR and indexed', 'scanned PDF read with OCR', r.json?.note, r.status === 201 && /OCR/.test(r.json?.note ?? ''))
r = await upload(org.cookie, 'Bad', 'tool.exe', 'MZ')
record('RAG-07', 'An unsupported file type is refused', 422, r.status, r.status === 422)

r = await call(org.cookie, 'GET', '/api/rag/documents')
const mine = (r.json?.documents ?? []).filter((d) => ids.includes(d.id))
record('RAG-08', 'The three documents are listed with their passages', 3, mine.length, mine.length === 3 && mine.every((d) => d.chunk_count > 0) && r.json?.chunk_count >= 3)

r = await search(org.cookie, 'When must the appeal be filed?')
record('RAG-09', 'A question finds the passage of the order', 'SAMPLE assessment order', r.json?.results?.[0]?.title, r.status === 200 && r.json?.results?.[0]?.title === 'SAMPLE assessment order' && r.json?.results?.[0]?.similarity > 0)
r = await search(org.cookie, 'electricity bill TNEB')
const titles = (r.json?.results ?? []).map((x) => x.title)
record('RAG-10', 'Words read by OCR from the scan are searchable', 'scanned statement among results', titles.join(' | '), titles.includes('SAMPLE statement (scanned)') && titles.includes('SAMPLE statement (text PDF)'))
r = await search(org.cookie, 'appeals filing')
record('RAG-11', 'Word forms match (appeals → appeal, filing → filed)', 'SAMPLE assessment order', r.json?.results?.[0]?.title, r.json?.results?.[0]?.title === 'SAMPLE assessment order')
r = await search(org.cookie, 'zzqx nonexistentword')
record('RAG-12', 'A question with no matching words returns nothing', 0, r.json?.results?.length, r.status === 200 && r.json?.results?.length === 0)
r = await search(org.cookie, "'); drop table rag_documents; --")
record('RAG-13', 'Search text is never run as SQL', 200, r.status, r.status === 200)
r = await call(org.cookie, 'POST', '/api/rag/search', { query: '' })
record('RAG-14', 'An empty question is refused', 400, r.status, r.status === 400)

r = await call(org.cookie, 'DELETE', `/api/rag/documents?id=00000000-0000-4000-8000-000000000000`)
record('RAG-15', 'Deleting an unknown document', 404, r.status, r.status === 404)
for (const id of ids) if (id) await call(org.cookie, 'DELETE', `/api/rag/documents?id=${id}`)
r = await call(org.cookie, 'GET', '/api/rag/documents')
const left = (r.json?.documents ?? []).filter((d) => ids.includes(d.id)).length
const found = await search(org.cookie, 'appeal filed order')
record('RAG-16', 'Deleted documents and their passages are gone', '0 · 0', `${left} · ${found.json?.results?.filter((x) => x.title.startsWith('SAMPLE')).length}`, left === 0 && !found.json?.results?.some((x) => x.title.startsWith('SAMPLE')))

const failed = results.filter((x) => !x.pass).length
console.log(`\n${results.length - failed}/${results.length} passed`)
writeFileSync(process.env.RESULTS_FILE ?? '/tmp/rag-results.json', JSON.stringify(results, null, 2))
process.exit(failed ? 1 : 0)
