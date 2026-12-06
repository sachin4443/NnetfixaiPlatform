// GST Intelligence end to end: engines, notice OCR and register, draft reply,
// GSTR-2B import, legal update pipeline (review → verify → publish → search),
// research draft, MCP tools and guards, audit run. Synthetic SAMPLE data only.
//   BASE_URL=... ORG_EMAIL/ORG_PASSWORD node scripts/tests/gst-intelligence.test.mjs
import { readFileSync, writeFileSync } from 'node:fs'
import { loadEnv } from '../_env.mjs'

loadEnv()
const BASE = process.env.BASE_URL ?? 'http://localhost:3000'
const ORIGIN = process.env.ORIGIN ?? 'http://localhost:3000'
const DIR = process.env.GST_FILES ?? new URL('../../test-files/gst/', import.meta.url).pathname
const API = '/api/gst-intelligence'
const RUN = Date.now().toString(36).toUpperCase()
const results = []
const record = (id, scenario, expected, actual, pass) => {
  results.push({ id, scenario, expected: String(expected), actual: String(actual), pass: Boolean(pass) })
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${id}  ${scenario}  expected=${expected} actual=${actual}`)
}
async function signIn(email, password) {
  const r = await fetch(`${BASE}/api/auth/sign-in/email`, { method: 'POST', headers: { 'content-type': 'application/json', origin: ORIGIN }, body: JSON.stringify({ email, password }) })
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
const form = (fields) => {
  const data = new FormData()
  for (const [key, value] of Object.entries(fields)) {
    if (value && typeof value === 'object' && 'bytes' in value) data.set(key, new Blob([value.bytes]), value.name)
    else if (value !== undefined && value !== null) data.set(key, String(value))
  }
  return data
}

const org = await signIn(process.env.ORG_EMAIL, process.env.ORG_PASSWORD)
record('GST-01', 'Organisation administrator signs in', 200, org.status, org.status === 200)
let r = await call('', 'GET', `${API}/bootstrap`)
record('GST-02', 'GST workspace needs a sign-in', 401, r.status, r.status === 401)

r = await call(org.cookie, 'GET', `${API}/bootstrap`)
const company = r.json?.companies?.[0]
const counts = r.json?.counts ?? {}
record('GST-03', 'Reference library is seeded (documents, provisions, versions, jurisdictions)', '>=31 · >=131 · versions · 37',
  `${counts.legal_document} · ${counts.legal_provision} · ${counts.provision_version} · ${counts.jurisdiction}`,
  counts.legal_document >= 31 && counts.legal_provision >= 131 && counts.provision_version >= 131 && counts.jurisdiction >= 37)
record('GST-04', 'A company is available', 'company', company?.name, Boolean(company?.id))

const surfaces = ['command', 'engine-health', 'authority-hierarchy', 'jurisdiction-coverage', 'state-comparison', 'historical-timeline', 'law-as-of', 'return-calendar', 'reconciliation', 'itc', 'notice', 'remedy', 'audit', 'multi-agent', 'mcp', 'knowledge-graph', 'update-queue', 'certification', 'traceability']
const failedSurfaces = []
for (const surface of surfaces) {
  const s = await call(org.cookie, 'GET', `${API}/engines?surface=${surface}&problem=demand&companyId=${company?.id}`)
  if (s.status !== 200) failedSurfaces.push(`${surface}:${s.status}`)
}
record('GST-05', 'All 19 engine surfaces answer', 'none failed', failedSurfaces.join(', ') || 'none failed', failedSurfaces.length === 0)

const before = await call(org.cookie, 'GET', `${API}/engines?surface=law-as-of&asOfDate=2024-06-30`)
const after = await call(org.cookie, 'GET', `${API}/engines?surface=law-as-of&asOfDate=2025-01-01`)
const has74A = (x) => (x.json?.result?.provisions ?? []).some((p) => p.reference.endsWith('Section 74A'))
record('GST-06', 'Law as of a date: Section 74A only from 1 Nov 2024', 'absent · present', `${has74A(before) ? 'present' : 'absent'} · ${has74A(after) ? 'present' : 'absent'}`, !has74A(before) && has74A(after))

// Notice: text PDF preview, scanned PDF via OCR, then a unique text notice saved.
r = await call(org.cookie, 'POST', `${API}/notices`, form({ file: { bytes: readFileSync(`${DIR}/sample-notice-drc01.pdf`), name: 'notice.pdf' }, companyId: company?.id, save: 'false' }))
const x = r.json?.extracted ?? {}
record('GST-07', 'Notice fields are read from a PDF', 'DRC-01 · DEMAND_S73 · 485600 · 2026-12-20', `${x.form} · ${x.noticeType} · ${x.demandTax} · ${x.responseDueDate}`,
  x.form === 'DRC-01' && x.noticeType === 'DEMAND_S73' && x.demandTax === 485600 && x.demandInterest === 112340 && x.responseDueDate === '2026-12-20')
r = await call(org.cookie, 'POST', `${API}/notices`, form({ file: { bytes: readFileSync(`${DIR}/sample-notice-drc01-scanned.pdf`), name: 'scan.pdf' }, companyId: company?.id, save: 'false' }))
record('GST-08', 'A scanned notice is read with OCR', 'ocr · ZD2711260012345', `${r.json?.ocr ? 'ocr' : 'text'} · ${r.json?.extracted?.reference}`, r.json?.ocr === true && r.json?.extracted?.reference === 'ZD2711260012345')

const noticeText = `FORM GST DRC-01\nReference No: SAMPLE-${RUN}\nDated: 01/12/2026\nGSTIN: 27AABCS1234K1Z5\nFinancial Year: 2024-25\nProceedings under Section 73(1) and Section 16(2)(c).\nTax: Rs. 1,00,000\nInterest: Rs. 10,000\nPenalty: Rs. 10,000\nReply on or before 31/12/2026.`
r = await call(org.cookie, 'POST', `${API}/notices`, form({ file: { bytes: Buffer.from(noticeText), name: 'notice.txt' }, companyId: company?.id, save: 'true' }))
const noticeId = r.json?.noticeId
record('GST-09', 'A notice is saved to the register', 201, r.status, r.status === 201 && Boolean(noticeId))
r = await call(org.cookie, 'POST', `${API}/notices`, form({ file: { bytes: Buffer.from(noticeText), name: 'notice.txt' }, companyId: company?.id, save: 'true' }))
record('GST-10', 'The same notice reference is refused the second time', 409, r.status, r.status === 409)
r = await call(org.cookie, 'POST', `${API}/notices/reply`, { noticeId })
record('GST-11', 'A draft reply is prepared and sent for review', 'AI DRAFT — NOT FILED · review case', `${(r.json?.draft ?? '').slice(0, 21)} · ${r.json?.reviewCaseId ? 'review case' : 'none'}`,
  r.status === 200 && r.json?.draft?.startsWith('AI DRAFT — NOT FILED') && Boolean(r.json?.reviewCaseId))

// GSTR-2B reconciliation from Excel.
r = await call(org.cookie, 'POST', `${API}/import/reconciliation`, form({ books: { bytes: readFileSync(`${DIR}/gstr2b-reconciliation-oct-2026.xlsx`), name: 'recon.xlsx' }, companyId: company?.id, period: '2026-10', tolerance: '1' }))
const c = r.json?.counts ?? {}
record('GST-12', 'GSTR-2B reconciliation classifies every line', '9/8 · 4 matched · 1 each mismatch/dup/missing', `${c.books}/${c.gstr2b} · ${c.matched} · ${c.mismatchAmount}${c.mismatchRate}${c.mismatchHsn}${c.duplicate}${c.missingIn2b}${c.missingInBooks}`,
  c.books === 9 && c.gstr2b === 8 && c.matched === 4 && c.mismatchAmount === 1 && c.mismatchRate === 1 && c.mismatchHsn === 1 && c.duplicate === 1 && c.missingIn2b === 1 && c.missingInBooks === 1)

// Legal update pipeline.
const notification = `Notification No. ${RUN}/2026-Central Tax (SAMPLE)\nDated: 01/12/2026\nIn exercise of the powers conferred by section 39 of the Central Goods and Services Tax Act, 2017, the due date of FORM GSTR-3B is extended (SAMPLE ${RUN}).\nThis notification shall come into force with effect from 01/12/2026.`
r = await call(org.cookie, 'POST', `${API}/updates`, form({ file: { bytes: Buffer.from(notification), name: `notification-${RUN}.txt` }, jurisdictionCode: 'IN-CENTRAL' }))
const queueId = r.json?.queueId
const reviewCaseId = r.json?.reviewCaseId
record('GST-13', 'An official document goes to review with its impact', 'REVIEW_PENDING · Section 39', `${r.json?.state} · ${/Section 39/.test(r.json?.impactSummary ?? '') ? 'Section 39' : 'none'}`,
  r.json?.state === 'REVIEW_PENDING' && /Section 39/.test(r.json?.impactSummary ?? ''))
r = await call(org.cookie, 'POST', `${API}/updates/publish`, { queueId })
record('GST-14', 'Publishing before an expert approves is refused', 409, r.status, r.status === 409)
r = await call(org.cookie, 'POST', `${API}/records`, { entity: 'expert_profile', data: { displayName: `SAMPLE Reviewer ${RUN}`, category: 'CHARTERED_ACCOUNTANT', verificationStatus: 'PENDING', active: true } })
const expertId = r.json?.record?.id
r = await call(org.cookie, 'POST', `${API}/reviews/decision`, { reviewCaseId, expertId, decision: 'APPROVE' })
record('GST-15', 'An unverified expert cannot decide', 403, r.status, r.status === 403)
await call(org.cookie, 'PATCH', `${API}/records/expert_profile/${expertId}`, { verificationStatus: 'VERIFIED' })
const checklist = Object.fromEntries(((await call(org.cookie, 'GET', `${API}/reviews/decision`)).json?.checklist ?? []).map((item) => [item, true]))
r = await call(org.cookie, 'POST', `${API}/reviews/decision`, { reviewCaseId, expertId, decision: 'APPROVE', checklist: {} })
record('GST-16', 'Approval needs the full checklist', 400, r.status, r.status === 400)
r = await call(org.cookie, 'POST', `${API}/reviews/decision`, { reviewCaseId, expertId, decision: 'APPROVE', comments: 'Checked', checklist })
record('GST-17', 'A verified expert approves', 'APPROVED', r.json?.status, r.json?.status === 'APPROVED')
r = await call(org.cookie, 'POST', `${API}/updates/publish`, { queueId })
record('GST-18', 'Publishing an unverified source is refused', 409, r.status, r.status === 409)
await call(org.cookie, 'POST', `${API}/updates/action`, { queueId, action: 'verify_source' })
r = await call(org.cookie, 'POST', `${API}/updates/publish`, { queueId })
record('GST-19', 'Approved and verified update is published to the library and knowledge base', 'PUBLISHED · passages', `${r.json?.state} · ${r.json?.chunks}`, r.json?.state === 'PUBLISHED' && r.json?.chunks >= 1)
r = await call(org.cookie, 'GET', `${API}/search?q=${encodeURIComponent(`SAMPLE ${RUN} GSTR-3B`)}`)
const hits = r.json?.hits ?? r.json?.results ?? []
record('GST-20', 'The published passage is found by search', 'passage', hits.some((h) => h.kind === 'passage') ? 'passage' : 'none', hits.some((h) => h.kind === 'passage'))

// Research, MCP, audit.
r = await call(org.cookie, 'POST', `${API}/research?companyId=${company?.id}`, { question: 'Can ITC be denied under Section 16(2)(aa) when the invoice is missing in GSTR-2B?', disputedAmount: 3200000 })
const draft = r.json?.draft ?? r.json
record('GST-21', 'Research gives a cited draft marked for review', 'AI DRAFT — NOT APPROVED · citations', `${draft?.label} · ${draft?.citations?.length}`, draft?.label === 'AI DRAFT — NOT APPROVED' && draft?.citations?.length > 0)
r = await call(org.cookie, 'POST', `${API}/mcp`, { jsonrpc: '2.0', id: 1, method: 'tools/list' })
record('GST-22', 'MCP lists its tools', '>=20', r.json?.result?.tools?.length, r.json?.result?.tools?.length >= 20)
r = await call(org.cookie, 'POST', `${API}/mcp`, { jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'gst.file_return', arguments: {} } })
record('GST-23', 'A guarded MCP tool is never executed', 'isError', r.json?.result?.isError, r.json?.result?.isError === true)
r = await call(org.cookie, 'POST', `${API}/mcp`, { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'gst.calculate_tax', arguments: { code: '7214', taxable_value: 100000 } } })
record('GST-24', 'An MCP calculation runs', 'result', r.json?.result?.isError === false ? 'result' : r.json?.result?.content?.[0]?.text, r.json?.result?.isError === false)
r = await call(org.cookie, 'POST', `${API}/audits`, { companyId: company?.id, profile: 'FULL_SCOPE' })
record('GST-25', 'An audit run is saved with findings', 201, r.status, r.status === 201 && r.json?.findings > 0)

// Clean up the run's notice and expert (the published SAMPLE document stays as library history).
if (noticeId) await call(org.cookie, 'DELETE', `${API}/records/notice/${noticeId}`)

const failed = results.filter((item) => !item.pass).length
console.log(`\n${results.length - failed}/${results.length} passed`)
writeFileSync(process.env.RESULTS_FILE ?? '/tmp/gst-results.json', JSON.stringify(results, null, 2))
process.exit(failed ? 1 : 0)
