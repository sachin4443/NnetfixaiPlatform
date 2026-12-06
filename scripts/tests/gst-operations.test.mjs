// GST engine operations (the 7 follow-up points): official law text, Ask Netfix clause quotes,
// judgment upload and expert verification, source monitor, notifications (incl. publish = step 20),
// filing evidence register, Root system health and the cron guard. Synthetic SAMPLE data only.
//   BASE_URL=... ORG_EMAIL=... ORG_PASSWORD=... ROOT_EMAIL=... ROOT_PASSWORD=... node scripts/tests/gst-operations.test.mjs
import { writeFileSync } from 'node:fs'
import { loadEnv } from '../_env.mjs'

loadEnv()
const BASE = process.env.BASE_URL ?? 'http://localhost:3000'
const ORIGIN = process.env.ORIGIN ?? 'http://localhost:3000'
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
  return { status: r.status, json, text }
}
const form = (fields) => {
  const data = new FormData()
  for (const [key, value] of Object.entries(fields)) {
    if (value && typeof value === 'object' && 'bytes' in value) data.set(key, new Blob([value.bytes]), value.name)
    else if (value !== undefined && value !== null) data.set(key, String(value))
  }
  return data
}
/** A one-page PDF with the given text (no dependencies). */
function pdf(text) {
  const content = `BT /F1 11 Tf 40 760 Td (${text.replace(/[()\\]/g, '')}) Tj ET`
  const objects = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>']
  let out = '%PDF-1.4\n'
  const offsets = []
  objects.forEach((object, index) => { offsets.push(out.length); out += `${index + 1} 0 obj\n${object}\nendobj\n` })
  const xref = out.length
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`
  out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`
  return Buffer.from(out, 'latin1')
}

const org = await signIn(process.env.ORG_EMAIL, process.env.ORG_PASSWORD)
record('OPS-01', 'Organisation administrator signs in', 200, org.status, org.status === 200)

// 1. Official law text.
let r = await call(org.cookie, 'GET', `${API}/law-texts`)
const texts = r.json?.texts ?? []
const cgst = texts.find((t) => t.key === 'cgst-act-enacted')
record('OPS-02', 'Official text catalogue lists the Acts', '>=10 entries', texts.length, texts.length >= 10)
if (!cgst?.loaded) r = await call(org.cookie, 'POST', `${API}/law-texts`, { action: 'load_all', mode: 'bundled' })
r = await call(org.cookie, 'GET', `${API}/law-texts`)
const loaded = (r.json?.texts ?? []).filter((t) => t.loaded)
const cgstSections = (r.json?.texts ?? []).find((t) => t.key === 'cgst-act-enacted')?.loaded?.sections ?? 0
record('OPS-03', 'CGST Act as enacted is loaded section by section', '>=160 sections', cgstSections, cgstSections >= 160)
record('OPS-04', 'IGST, UTGST, Cess and Constitution texts are loaded', '>=6 texts', loaded.length, loaded.length >= 6)
r = await call(org.cookie, 'POST', `${API}/law-texts`, { action: 'load', key: 'cgst-act-enacted', mode: 'bundled' })
record('OPS-05', 'Loading the same text again changes nothing', 'alreadyLoaded', r.json?.alreadyLoaded, r.json?.alreadyLoaded === true)
r = await call(org.cookie, 'POST', `${API}/law-texts`, form({ title: 'SAMPLE Act', family: 'SGST_ACT', jurisdictionCode: 'IN-MH', versionLabel: 'x', effectiveFrom: '2020-01-01', url: 'https://example.com/act.pdf' }))
record('OPS-06', 'Only official government hosts can be fetched', 400, r.status, r.status === 400)

// 2. Ask Netfix quotes the clause in force.
r = await call(org.cookie, 'POST', '/api/ask', { question: 'What does Section 16(2)(c) say?' })
const answer = r.json?.answer ?? ''
record('OPS-07', 'Ask Netfix quotes the official text of Section 16(2)(c)', 'actually paid', /actually paid/i.test(answer) ? 'quoted' : answer.slice(0, 120), /actually paid/i.test(answer))
record('OPS-08', 'The quote stops before the amendment footnote', 'no footnote', /Substituted for/i.test(answer) ? 'footnote included' : 'no footnote', !/Substituted for/i.test(answer))
r = await call(org.cookie, 'POST', '/api/ask', { question: 'What does Section 16(2)(aa) say?' })
record('OPS-09', 'A clause missing from the loaded consolidation is reported, not invented', 'not in the loaded official text', /not in the loaded official text/i.test(r.json?.answer ?? '') ? 'reported' : (r.json?.answer ?? '').slice(0, 120), /not in the loaded official text/i.test(r.json?.answer ?? ''))

// 3. Judgment upload → expert verification.
const judgment = `SAMPLE High Court of Judicature (synthetic test ${RUN})\nSAMPLE Traders ${RUN} v. Union of India\n` +
  'The petitioner challenges denial of input tax credit under Section 16(2)(c) of the CGST Act, 2017 because the supplier did not deposit the tax.\n'.repeat(3) +
  'Held: credit is not to be denied to a bona fide purchaser without first proceeding against the defaulting supplier. Petition allowed.'
r = await call(org.cookie, 'POST', `${API}/law-texts`, form({ kind: 'judgment', caseName: `SAMPLE Traders ${RUN} v. Union of India`, citation: `W.P. ${RUN} of 2026 (SAMPLE)`, court: 'HIGH_COURT', judgmentDate: '2026-09-01', provisions: 'Section 16(2)(c)', file: { name: 'judgment.txt', bytes: Buffer.from(judgment) } }))
const judgmentCase = r.json?.reviewCaseId
record('OPS-10', 'A judgment is stored unverified with a review case', '201 · review case', `${r.status} · ${judgmentCase ? 'review case' : 'none'}`, r.status === 201 && Boolean(judgmentCase))
r = await call(org.cookie, 'POST', `${API}/records`, { entity: 'expert_profile', data: { displayName: `SAMPLE Reviewer ${RUN}`, category: 'TAX_ADVOCATE', verificationStatus: 'VERIFIED', active: true } })
const expertId = r.json?.record?.id
const checklist = Object.fromEntries(((await call(org.cookie, 'GET', `${API}/reviews/decision`)).json?.checklist ?? []).map((item) => [item, true]))
r = await call(org.cookie, 'POST', `${API}/reviews/decision`, { reviewCaseId: judgmentCase, expertId, decision: 'APPROVE', comments: 'Checked against the court copy', checklist })
record('OPS-11', 'A verified expert approves the judgment', 'APPROVED', r.json?.status, r.json?.status === 'APPROVED')
r = await call(org.cookie, 'GET', `${API}/search?q=${encodeURIComponent(`bona fide purchaser defaulting supplier ${RUN}`)}`)
const hits = r.json?.hits ?? r.json?.results ?? []
record('OPS-12', 'The approved judgment is found by search', 'judgment', hits.some((h) => h.kind === 'judgment') ? 'judgment' : 'none', hits.some((h) => h.kind === 'judgment'))

// 4. Source monitor.
r = await call(org.cookie, 'GET', `${API}/sources`)
const sources = r.json?.sources ?? []
record('OPS-13', 'Official sources have monitoring settings', '>=10 monitored', sources.filter((s) => s.monitor_enabled).length, sources.filter((s) => s.monitor_enabled).length >= 10)
record('OPS-14', 'The scheduler is running in the server', true, r.json?.scheduler?.running, r.json?.scheduler?.running === true)
const cbic = sources.find((s) => s.source_code === 'CBIC-GST')
r = await call(org.cookie, 'POST', `${API}/sources`, { action: 'configure', sourceId: cbic?.id, listingUrl: 'https://evil.example.com/list' })
record('OPS-15', 'A non-government listing page is refused', 400, r.status, r.status === 400)
r = await call(org.cookie, 'POST', `${API}/sources`, { action: 'configure', sourceId: cbic?.id, pollMinutes: 5 })
record('OPS-16', 'Checks more often than every 15 minutes are refused', 400, r.status, r.status === 400)
if (process.env.LIVE_SOURCES !== 'off') {
  r = await call(org.cookie, 'POST', `${API}/sources`, { action: 'scan', sourceId: cbic?.id })
  record('OPS-17', 'Scanning CBIC reads the official listing (live)', 'OK · links', `${r.json?.status} · ${r.json?.linksFound}`, r.json?.status === 'OK' && r.json?.linksFound > 100)
}

// 5. Notifications.
r = await call(org.cookie, 'GET', '/api/notifications')
const notes = r.json?.notifications ?? []
record('OPS-18', 'Notifications list (judgment review case among them)', 'REVIEW_CASE', notes.some((n) => n.category === 'REVIEW_CASE') ? 'REVIEW_CASE' : notes.map((n) => n.category).join(','), notes.some((n) => n.category === 'REVIEW_CASE'))
r = await call(org.cookie, 'POST', '/api/notifications', { all: true })
r = await call(org.cookie, 'GET', '/api/notifications')
record('OPS-19', 'Mark all read clears the unread count', 0, r.json?.unread, r.json?.unread === 0)
r = await call('', 'GET', '/api/notifications')
record('OPS-20', 'Notifications need a sign-in', 401, r.status, r.status === 401)
// Publish → step 20.
const instrument = `Notification No. ${RUN}/2026-Central Tax (SAMPLE)\nIn exercise of the powers conferred by section 148 of the Central Goods and Services Tax Act, 2017, the Government notifies that the return in FORM GSTR-3B for October 2026 may be furnished by 25 November 2026. This notification shall come into force on 1 November 2026.`
r = await call(org.cookie, 'POST', `${API}/updates`, form({ file: { name: `sample-${RUN}.txt`, bytes: Buffer.from(instrument) }, jurisdictionCode: 'IN-CENTRAL' }))
const queueId = r.json?.queueId
await call(org.cookie, 'POST', `${API}/reviews/decision`, { reviewCaseId: r.json?.reviewCaseId, expertId, decision: 'APPROVE', comments: 'ok', checklist })
await call(org.cookie, 'POST', `${API}/updates/action`, { queueId, action: 'verify_source' })
r = await call(org.cookie, 'POST', `${API}/updates/publish`, { queueId })
r = await call(org.cookie, 'GET', '/api/notifications')
const published = (r.json?.notifications ?? []).find((n) => n.category === 'LEGAL_UPDATE_PUBLISHED' && n.title.includes(RUN))
record('OPS-21', 'Publishing notifies users with source, status and affected modules (step 20)', 'Modules: …', published ? 'notified' : 'none', Boolean(published && /Modules:/.test(published.body) && /Source:/.test(published.body)))
record('OPS-22', 'The publish notification opens the update queue', 'Automatic Legal Updates|Update queue', published?.link, published?.link === 'Automatic Legal Updates|Update queue')

// 6. Filing evidence (no GSTN filing).
r = await call(org.cookie, 'GET', `${API}/bootstrap`)
const companyId = r.json?.companies?.[0]?.id
const month = String(1 + (parseInt(RUN.slice(-2), 36) % 12)).padStart(2, '0')
const arn = `AA27${month}26${RUN.slice(-7).padStart(7, '0')}`.slice(0, 15)
r = await call(org.cookie, 'POST', `${API}/filings`, form({ companyId, evidenceType: 'RETURN_ACKNOWLEDGEMENT', form: 'GSTR-3B', taxPeriod: `2019-${month}`, arn: 'AA12', file: null }))
record('OPS-23', 'A malformed ARN is refused', 400, r.status, r.status === 400)
r = await call(org.cookie, 'POST', `${API}/filings`, form({ companyId, evidenceType: 'RETURN_ACKNOWLEDGEMENT', form: 'GSTR-3B', taxPeriod: `2019-${month}`, arn, filedOn: '2019-12-01', filedBy: 'SAMPLE Accountant', file: { name: 'ack.pdf', bytes: pdf(`SAMPLE acknowledgement GSTR-3B ARN ${arn} ${RUN}`) } }))
record('OPS-24', 'Acknowledgement recorded; the ARN in the PDF matches', '201 · match', `${r.status} · ${r.json?.arnMatches}`, r.status === 201 && r.json?.arnMatches === true)
const evidenceId = r.json?.id
r = await call(org.cookie, 'POST', `${API}/filings`, form({ companyId, evidenceType: 'RETURN_ACKNOWLEDGEMENT', form: 'GSTR-1', taxPeriod: `2019-${month}`, arn, file: { name: 'other.pdf', bytes: pdf(`SAMPLE acknowledgement ARN AA0701190000001 ${RUN}`) } }))
record('OPS-25', 'A different ARN in the file is flagged', false, r.json?.arnMatches, r.json?.arnMatches === false)
r = await call(org.cookie, 'POST', `${API}/filings`, form({ companyId, evidenceType: 'PAYMENT_CHALLAN', cpin: '123', amount: '100' }))
record('OPS-26', 'A malformed CPIN is refused', 400, r.status, r.status === 400)
r = await fetch(`${BASE}${API}/filings?file=${evidenceId}`, { headers: { cookie: org.cookie } })
record('OPS-27', 'The stored acknowledgement downloads as PDF', 'application/pdf', r.headers.get('content-type'), r.status === 200 && r.headers.get('content-type') === 'application/pdf')
r = await call(org.cookie, 'POST', `${API}/mcp`, { jsonrpc: '2.0', id: 9, method: 'tools/call', params: { name: 'gst.file_return', arguments: {} } })
record('OPS-28', 'Filing through MCP stays blocked', 'isError', r.json?.result?.isError, r.json?.result?.isError === true)

// 7. Root system health and cron guard.
if (process.env.ROOT_EMAIL) {
  const root = await signIn(process.env.ROOT_EMAIL, process.env.ROOT_PASSWORD)
  r = await call(root.cookie, 'GET', '/api/root/health')
  const keys = (r.json?.checks ?? []).map((c) => c.key)
  record('OPS-29', 'Root system health covers database, backup, drill, monitor, reviews, MCP, AI', 'all checks', keys.join(','), ['database', 'backup', 'drill', 'monitor', 'reviews', 'mcp', 'ai'].every((k) => keys.includes(k)))
  // Variable names in setup hints are fine; connection strings, password fields or key values are not.
  const leak = /postgres(?:ql)?:\/\/|"password"\s*:|sk-[A-Za-z0-9]{12}|vck_[A-Za-z0-9]{8}/i.test(r.text)
  record('OPS-30', 'Health output has no secrets', 'clean', leak ? 'leak' : 'clean', !leak)
}
r = await call(org.cookie, 'GET', '/api/root/health')
record('OPS-31', 'An organisation administrator cannot read platform health', 403, r.status, r.status === 403)
r = await call('', 'POST', '/api/cron/source-monitor')
record('OPS-32', 'The cron endpoint is closed without CRON_SECRET', '401/404', r.status, r.status === 401 || r.status === 404)

// Clean up the expert.
if (expertId) await call(org.cookie, 'DELETE', `${API}/records/expert_profile/${expertId}`)
const failed = results.filter((item) => !item.pass).length
console.log(`\n${results.length - failed}/${results.length} passed`)
writeFileSync(process.env.RESULTS_FILE ?? '/tmp/gst-ops-results.json', JSON.stringify(results, null, 2))
process.exit(failed ? 1 : 0)
