import 'server-only'
import { generateText } from 'ai'
import { chatAvailable, chatModel } from '@/lib/ai/provider'
import { pool } from '@/lib/db/index'
import { keywordSearch, type Passage } from '@/lib/rag'
import { searchArticles, searchMenus, detectLanguage } from '@/lib/help/search'
import type { Audience } from '@/lib/help/content'
import { searchGstKnowledge } from '@/lib/gst-intelligence/workflows'
import { ensureGstReferenceData } from '@/lib/gst-intelligence/seed'

/**
 * Ask Netfix: one question, answered from what this organisation actually has —
 *  1. live project figures (companies, groups, employees, masters, users, GST
 *     notices, reconciliations, review cases, documents), each only when the
 *     person holds the view right on that module;
 *  2. the organisation's knowledge base (RAG passages of uploaded documents);
 *  3. the GST statutory library (provisions, notifications, published passages);
 *  4. the portal help guide (how to do something, where a menu is).
 * With an AI service configured the answer is written from that evidence only;
 * without one it is composed from the same evidence, so it works on any server.
 */

export type AskViewer = { ownerId: string; audience: Audience; can: (surface: string, action: string) => boolean }
export type AskFact = { key: string; label: string; value: string; detail?: string; menu: string }
export type AskSource = { kind: 'record' | 'document' | 'gst-law' | 'help'; title: string; excerpt: string; menu?: string | null; score?: number; quote?: string; note?: string }
export type AskAnswer = { answer: string; source: 'ai' | 'composed'; language: 'hi' | 'hinglish' | 'en'; facts: AskFact[]; sources: AskSource[] }

const MODEL = process.env.ASK_NETFIX_MODEL || process.env.HELP_ASSISTANT_MODEL || 'openai/gpt-6.1-sol-fast'
const aiEnabled = () => chatAvailable('ASK_NETFIX_AI')

const inr = (value: unknown) => `₹${Number(value ?? 0).toLocaleString('en-IN', { maximumFractionDigits: 0 })}`
const date = (value: unknown) => (value ? new Date(String(value)).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '—')

async function one<T extends Record<string, unknown>>(text: string, values: unknown[]): Promise<T | null> {
  try {
    const { rows } = await pool.query(text, values)
    return (rows[0] as T) ?? null
  } catch (error) {
    // A module not set up yet in this organisation (table missing) simply contributes nothing.
    console.error('Ask Netfix query skipped:', (error as Error).message.slice(0, 200))
    return null
  }
}
async function many<T extends Record<string, unknown>>(text: string, values: unknown[]): Promise<T[]> {
  try {
    return (await pool.query(text, values)).rows as T[]
  } catch (error) {
    console.error('Ask Netfix query skipped:', (error as Error).message.slice(0, 200))
    return []
  }
}

/** Live figures for the modules this person may view. */
async function projectFacts(viewer: AskViewer): Promise<AskFact[]> {
  const owner = viewer.ownerId
  const facts: AskFact[] = []
  const jobs: Promise<void>[] = []
  if (viewer.can('Organisation records', 'view')) {
    jobs.push(one<{ companies: number; active: number; groups: number; ungrouped: number }>(
      `SELECT (SELECT count(*)::int FROM organization_master_companies WHERE owner_user_id = $1) AS companies,
              (SELECT count(*)::int FROM organization_master_companies WHERE owner_user_id = $1 AND status = 'Active') AS active,
              (SELECT count(*)::int FROM business_groups WHERE owner_user_id = $1) AS groups,
              (SELECT count(*)::int FROM organization_master_companies WHERE owner_user_id = $1 AND business_group_id IS NULL) AS ungrouped`, [owner])
      .then((row) => {
        if (!row) return
        facts.push({ key: 'companies', label: 'Companies', value: String(row.companies), detail: `${row.active} active`, menu: 'Organisation master' })
        facts.push({ key: 'groups', label: 'Business groups', value: String(row.groups), detail: `${row.ungrouped} companies in no group`, menu: 'Organisation master' })
      }))
  }
  if (viewer.can('Employee records', 'view')) {
    jobs.push(one<{ employees: number; active: number; departments: number; designations: number; joined: number }>(
      `SELECT (SELECT count(*)::int FROM hr_employees WHERE owner_user_id = $1) AS employees,
              (SELECT count(*)::int FROM hr_employees WHERE owner_user_id = $1 AND leaving_date IS NULL) AS active,
              (SELECT count(*)::int FROM hr_departments WHERE owner_user_id = $1) AS departments,
              (SELECT count(*)::int FROM hr_designations WHERE owner_user_id = $1) AS designations,
              (SELECT count(*)::int FROM hr_employees WHERE owner_user_id = $1 AND joining_date >= date_trunc('month', current_date)) AS joined`, [owner])
      .then((row) => {
        if (!row) return
        facts.push({ key: 'employees', label: 'Employees', value: String(row.employees), detail: `${row.active} currently working · ${row.joined} joined this month`, menu: 'Employees' })
        facts.push({ key: 'departments', label: 'Departments', value: String(row.departments), menu: 'Employees' })
        facts.push({ key: 'designations', label: 'Designations', value: String(row.designations), menu: 'Employees' })
      }))
  }
  if (viewer.can('User directory', 'view') || viewer.audience === 'org-admin') {
    jobs.push(one<{ users: number; pending: number }>(
      `SELECT count(*)::int AS users, count(*) FILTER (WHERE status = 'Pending')::int AS pending FROM user_rights_directory_users WHERE "userId" = $1`, [owner])
      .then((row) => { if (row) facts.push({ key: 'users', label: 'Portal users', value: String(row.users), detail: `${row.pending} invitations pending`, menu: 'User rights' }) }))
  }
  if (viewer.can('GST notices & filings', 'view')) {
    jobs.push(one<{ notices: number; open: number; exposure: string; next_due: string | null; next_ref: string | null }>(
      `SELECT count(*)::int AS notices,
              count(*) FILTER (WHERE status NOT IN ('REPLIED','ADJUDICATED','CLOSED'))::int AS open,
              coalesce(sum(total_exposure) FILTER (WHERE status NOT IN ('REPLIED','ADJUDICATED','CLOSED')), 0) AS exposure,
              (SELECT response_due_date FROM gst.notices WHERE owner_user_id = $1 AND status NOT IN ('REPLIED','ADJUDICATED','CLOSED') AND response_due_date >= current_date ORDER BY response_due_date LIMIT 1) AS next_due,
              (SELECT notice_reference FROM gst.notices WHERE owner_user_id = $1 AND status NOT IN ('REPLIED','ADJUDICATED','CLOSED') AND response_due_date >= current_date ORDER BY response_due_date LIMIT 1) AS next_ref
       FROM gst.notices WHERE owner_user_id = $1`, [owner])
      .then((row) => {
        if (!row) return
        facts.push({ key: 'gst-notices', label: 'Open GST notices', value: String(row.open), detail: `${row.notices} in register · exposure ${inr(row.exposure)}${row.next_due ? ` · next reply due ${date(row.next_due)} (${row.next_ref})` : ''}`, menu: 'GST intelligence' })
      }))
    jobs.push(one<{ runs: number; tax_period: string | null; mismatch: number | null; itc_difference: string | null }>(
      `SELECT (SELECT count(*)::int FROM gst.reconciliation_runs WHERE owner_user_id = $1) AS runs, r.tax_period, (r.mismatch_count + r.missing_in_2b_count + r.missing_in_books_count) AS mismatch, r.itc_difference
       FROM (SELECT 1) x LEFT JOIN LATERAL (SELECT * FROM gst.reconciliation_runs WHERE owner_user_id = $1 ORDER BY run_at DESC NULLS LAST, created_at DESC LIMIT 1) r ON true`, [owner])
      .then((row) => { if (row) facts.push({ key: 'gst-recon', label: 'GSTR-2B reconciliations', value: String(row.runs), detail: row.tax_period ? `latest ${row.tax_period}: ${row.mismatch} exceptions · ITC difference ${inr(row.itc_difference)}` : 'none run yet', menu: 'GST intelligence' }) }))
    jobs.push(one<{ open: number; overdue: number }>(
      `SELECT count(*) FILTER (WHERE status NOT IN ('APPROVED','REJECTED','RETURNED'))::int AS open,
              count(*) FILTER (WHERE status NOT IN ('APPROVED','REJECTED','RETURNED') AND due_at < now())::int AS overdue
       FROM gst.review_cases WHERE owner_user_id = $1`, [owner])
      .then((row) => { if (row) facts.push({ key: 'gst-reviews', label: 'GST review cases open', value: String(row.open), detail: `${row.overdue} overdue`, menu: 'GST intelligence' }) }))
  }
  if (viewer.can('Matter documents', 'view')) {
    jobs.push(one<{ documents: number; ready: number }>(
      `SELECT count(*)::int AS documents, count(*) FILTER (WHERE processing_status IN ('ready','completed','indexed'))::int AS ready FROM rag_documents WHERE user_id = $1`, [owner])
      .then((row) => { if (row) facts.push({ key: 'documents', label: 'Knowledge-base documents', value: String(row.documents), detail: `${row.ready} indexed`, menu: 'RAG knowledge base' }) }))
  }
  await Promise.all(jobs)
  const order = ['companies', 'groups', 'employees', 'departments', 'designations', 'users', 'gst-notices', 'gst-recon', 'gst-reviews', 'documents']
  return facts.sort((a, b) => order.indexOf(a.key) - order.indexOf(b.key))
}

const STOP = new Set(['the', 'and', 'for', 'with', 'what', 'which', 'who', 'how', 'many', 'much', 'show', 'list', 'give', 'tell', 'about', 'are', 'is', 'of', 'in', 'me', 'my', 'our', 'kya', 'hai', 'hain', 'ka', 'ki', 'ke', 'ko', 'kitne', 'kitna', 'kaun', 'batao', 'dikhao', 'mere', 'humare', 'employee', 'employees', 'company', 'companies', 'details', 'detail'])
const words = (question: string) => [...new Set((question.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).filter((w) => w.length > 2 && !STOP.has(w)))].slice(0, 8)

/** Named records the question points at: an employee, a company or a GST notice. */
async function recordMatches(viewer: AskViewer, question: string): Promise<AskSource[]> {
  const terms = words(question)
  const codes = (question.match(/\b[A-Z]{2,}[-/]?[A-Z0-9]*\d+[A-Z0-9-]*\b/g) ?? []).slice(0, 5)
  if (!terms.length && !codes.length) return []
  const patterns = terms.map((t) => `%${t}%`)
  const out: AskSource[] = []
  const jobs: Promise<void>[] = []
  if (viewer.can('Employee records', 'view') && (patterns.length || codes.length)) {
    jobs.push(many<{ employee_code: string; full_name: string; email: string | null; department: string | null; designation: string | null; company: string | null; joining_date: string | null; manager: string | null; status: string | null }>(
      `SELECT e.employee_code, e.full_name, e.email, d.name AS department, g.name AS designation, c.legal_name AS company, e.joining_date, m.full_name AS manager,
              CASE WHEN e.leaving_date IS NULL THEN 'Working' ELSE 'Left' END AS status
       FROM hr_employees e
       LEFT JOIN hr_departments d ON d.id = e.department_id
       LEFT JOIN hr_designations g ON g.id = e.designation_id
       LEFT JOIN organization_master_companies c ON c.id = e.company_id
       LEFT JOIN hr_employees m ON m.id = e.reporting_manager_id
       WHERE e.owner_user_id = $1 AND (e.employee_code = ANY($2::text[]) OR lower(e.full_name) LIKE ANY($3::text[]) OR lower(e.employee_code) = ANY($4::text[]))
       ORDER BY e.full_name LIMIT 5`, [viewer.ownerId, codes, patterns, terms])
      .then((rows) => { for (const r of rows) out.push({ kind: 'record', title: `Employee ${r.employee_code} — ${r.full_name}`, excerpt: [r.designation, r.department, r.company, r.joining_date ? `joined ${date(r.joining_date)}` : null, r.manager ? `reports to ${r.manager}` : null, r.status].filter(Boolean).join(' · '), menu: 'Employees' }) }))
  }
  if (viewer.can('Organisation records', 'view') && patterns.length) {
    jobs.push(many<{ company_code: string; legal_name: string; status: string | null; gstin: string | null; pan: string | null; group_name: string | null; employees: number }>(
      `SELECT c.company_code, c.legal_name, c.status, c.gstin, c.pan, b.name AS group_name,
              (SELECT count(*)::int FROM hr_employees e WHERE e.company_id = c.id) AS employees
       FROM organization_master_companies c LEFT JOIN business_groups b ON b.id = c.business_group_id
       WHERE c.owner_user_id = $1 AND (lower(c.legal_name) LIKE ANY($2::text[]) OR lower(c.company_code) = ANY($3::text[]))
       ORDER BY c.legal_name LIMIT 5`, [viewer.ownerId, patterns, terms])
      .then((rows) => { for (const r of rows) out.push({ kind: 'record', title: `Company ${r.legal_name} (${r.company_code})`, excerpt: [r.group_name ? `group ${r.group_name}` : 'no group', r.status, r.gstin ? `GSTIN ${r.gstin}` : null, `${r.employees} employees`].filter(Boolean).join(' · '), menu: 'Organisation master' }) }))
  }
  if (viewer.can('GST notices & filings', 'view') && (codes.length || /notice|demand|drc|scn/i.test(question))) {
    jobs.push(many<{ notice_reference: string; notice_type: string | null; status: string; total_exposure: string | null; response_due_date: string | null; primary_provision: string | null }>(
      `SELECT notice_reference, notice_type, status, total_exposure, response_due_date, primary_provision FROM gst.notices
       WHERE owner_user_id = $1 AND (notice_reference = ANY($2::text[]) OR cardinality($2::text[]) = 0)
       ORDER BY (status IN ('REPLIED','ADJUDICATED','CLOSED')), response_due_date NULLS LAST LIMIT 5`, [viewer.ownerId, codes])
      .then((rows) => { for (const r of rows) out.push({ kind: 'record', title: `GST notice ${r.notice_reference}`, excerpt: [r.notice_type, r.primary_provision, r.status.replaceAll('_', ' '), `exposure ${inr(r.total_exposure)}`, r.response_due_date ? `reply due ${date(r.response_due_date)}` : null].filter(Boolean).join(' · '), menu: 'GST intelligence' }) }))
  }
  await Promise.all(jobs)
  return out
}

/** "Which departments / designations / companies" — names with their employee counts. */
async function breakdowns(viewer: AskViewer, question: string): Promise<AskSource[]> {
  const q = question.toLowerCase()
  const out: AskSource[] = []
  if (viewer.can('Employee records', 'view') && /department|vibhag/.test(q)) {
    const rows = await many<{ name: string; employees: number }>(`SELECT d.name, count(e.id)::int AS employees FROM hr_departments d LEFT JOIN hr_employees e ON e.department_id = d.id WHERE d.owner_user_id = $1 GROUP BY d.name ORDER BY employees DESC, d.name LIMIT 20`, [viewer.ownerId])
    if (rows.length) out.push({ kind: 'record', title: 'Employees by department', excerpt: rows.map((r) => `${r.name} ${r.employees}`).join(' · '), menu: 'Employees' })
  }
  if (viewer.can('Employee records', 'view') && /designation|post\b|pad\b/.test(q)) {
    const rows = await many<{ name: string; employees: number }>(`SELECT g.name, count(e.id)::int AS employees FROM hr_designations g LEFT JOIN hr_employees e ON e.designation_id = g.id WHERE g.owner_user_id = $1 GROUP BY g.name, g.level ORDER BY g.level NULLS LAST, g.name LIMIT 20`, [viewer.ownerId])
    if (rows.length) out.push({ kind: 'record', title: 'Employees by designation', excerpt: rows.map((r) => `${r.name} ${r.employees}`).join(' · '), menu: 'Employees' })
  }
  if (viewer.can('Organisation records', 'view') && /compan|group/.test(q) && /which|list|kaun|names?|sab|all|show|dikhao|kitne|how many/.test(q)) {
    const rows = await many<{ legal_name: string; group_name: string | null; employees: number }>(`SELECT c.legal_name, b.name AS group_name, (SELECT count(*)::int FROM hr_employees e WHERE e.company_id = c.id) AS employees FROM organization_master_companies c LEFT JOIN business_groups b ON b.id = c.business_group_id WHERE c.owner_user_id = $1 ORDER BY b.name NULLS LAST, c.legal_name LIMIT 20`, [viewer.ownerId])
    if (rows.length) out.push({ kind: 'record', title: 'Companies', excerpt: rows.map((r) => `${r.legal_name} (${r.group_name ?? 'no group'}, ${r.employees} employees)`).join(' · '), menu: 'Organisation master' })
  }
  return out
}

async function documentPassages(viewer: AskViewer, question: string): Promise<AskSource[]> {
  if (!viewer.can('Matter documents', 'view')) return []
  let passages: Passage[] = []
  try { passages = await keywordSearch(viewer.ownerId, question, 4) } catch (error) { console.error('Ask Netfix document search skipped:', (error as Error).message.slice(0, 200)) }
  return passages.filter((p) => p.similarity >= 0.3).map((p) => ({ kind: 'document', title: `${p.title}${p.section_title ? ` — ${p.section_title}` : ''}`, excerpt: p.chunk_text.replace(/\s+/g, ' ').slice(0, 320), menu: 'RAG knowledge base', score: p.similarity }))
}

const GST_HINT = /\b(gst|itc|input tax|gstr|section\s*\d+|sec\.?\s*\d+|u\/s|cgst|sgst|igst|notice|demand|appeal|refund|e-?invoice|e-?way|hsn|sac|reverse charge|rcm|drc|scn|notification|circular)\b/i

async function gstLaw(viewer: AskViewer, question: string): Promise<AskSource[]> {
  if (!viewer.can('GST notices & filings', 'view') || !GST_HINT.test(question)) return []
  try {
    await ensureGstReferenceData(viewer.ownerId)
    const hits = await searchGstKnowledge(viewer.ownerId, question, { limit: 5, fullText: true })
    // A question naming a section is answered by that section, not by loose word matches.
    const exact = hits.filter((hit) => hit.kind === 'provision' && hit.score === 1)
    return (exact.length ? exact : hits).map((hit) => {
      const official = hit.status === 'OFFICIAL_TEXT'
      const text = official ? focusClause(hit.excerpt, question) : { text: hit.excerpt.slice(0, 260), note: null }
      const quoted = text.text && text.text !== hit.title ? ` — ${official ? `“${text.text}”` : text.text}` : ''
      return { kind: 'gst-law', title: hit.title, excerpt: `${hit.locator}${quoted}${text.note ? ` [${text.note}]` : ''} (authority level ${hit.authorityLevel}, ${hit.legalEffect.replaceAll('_', ' ').toLowerCase()})`, menu: 'GST intelligence', score: hit.score, quote: official ? text.text : undefined, note: text.note ?? undefined }
    })
  } catch (error) {
    console.error('Ask Netfix GST search skipped:', (error as Error).message.slice(0, 200))
    return []
  }
}

/**
 * The clause a question names ("Section 16(2)(aa)") out of the official wording of the
 * section, so the answer quotes it instead of the whole section. Says so when the loaded
 * text has no such clause (e.g. a clause inserted after that consolidation).
 */
export function focusClause(wording: string, question: string): { text: string; note: string | null } {
  const labels = [...(question.match(/(?:section|sec\.?|u\/s)\s*\d{1,3}[A-Z]?\s*((?:\(\s*[0-9a-zA-Z]{1,5}\s*\)\s*)+)/i)?.[1] ?? '').matchAll(/\(\s*([0-9a-zA-Z]{1,5})\s*\)/g)].map((m) => m[1]!)
  const clip = (value: string, max = 700) => (value.length > max ? `${value.slice(0, max).replace(/\s+\S*$/, '')} …` : value)
  if (!labels.length) return { text: clip(wording, 600), note: null }
  let at = 0
  for (const label of labels) {
    const pattern = new RegExp(`(^|\\n|\\[)\\(${label}\\)`, 'g')
    pattern.lastIndex = at
    const found = pattern.exec(wording)
    if (!found) return { text: clip(wording, 400), note: `clause (${labels.join(')(')}) is not in the loaded official text — it may have been inserted after this consolidation; load the latest consolidated text` }
    at = found.index + found[1]!.length
  }
  // Stop at the next clause of the same level, or at an amendment footnote of the consolidated text.
  const rest = wording.slice(at)
  const last = labels[labels.length - 1]!
  const sibling = /^\d+$/.test(last) ? /\n\(\d+[A-Z]?\)/ : /^[ivxl]+$/.test(last) ? /\n\([ivxl]+\)/ : /\n\([a-z]{1,3}\)/
  const footnote = /\n?\s*\d{1,3}\s+(?:Substituted|Inserted|Omitted|Added|Renumbered|Re-numbered|Words?)\b/
  const ends = [rest.slice(1).search(sibling), rest.slice(1).search(footnote)].filter((index) => index >= 0).map((index) => index + 1)
  return { text: clip(ends.length ? rest.slice(0, Math.min(...ends)).trim() : rest), note: null }
}

function helpSources(viewer: AskViewer, question: string): AskSource[] {
  const { matches } = searchArticles(question, viewer.audience)
  const menus = searchMenus(question, viewer.audience)
  return [
    ...matches.slice(0, 2).map((m) => ({ kind: 'help' as const, title: m.item.title, excerpt: `${m.item.summary} Steps: ${m.item.steps.map((s, i) => `${i + 1}. ${s}`).join(' ')}`, menu: m.item.where?.nav ?? null, score: m.score })),
    ...menus.slice(0, 2).map((m) => ({ kind: 'help' as const, title: `Menu: ${m.item.label}`, excerpt: `In "${m.item.group}". ${m.item.description}`, menu: m.item.label, score: m.score })),
  ]
}

/** Which live figures a question is about ("kitne employees", "GST deadline", "what needs attention"). */
function relevantFacts(question: string, facts: AskFact[], hasOtherEvidence = false): AskFact[] {
  const q = question.toLowerCase()
  const want = new Set<string>()
  if (/employee|staff|karmchari|team|joined|headcount/.test(q)) want.add('employees')
  if (/department|vibhag/.test(q)) want.add('departments')
  if (/designation|post|pad/.test(q)) want.add('designations')
  if (/compan|firm|entity/.test(q)) want.add('companies')
  if (/group/.test(q)) want.add('groups')
  if (/user|login|invit|access/.test(q)) want.add('users')
  if (/notice|demand|deadline|due|reply|exposure|gst|attention|urgent|today/.test(q)) want.add('gst-notices')
  if (/recon|2b|itc|mismatch|gst/.test(q)) want.add('gst-recon')
  if (/review|approv|pending|attention|gst/.test(q)) want.add('gst-reviews')
  if (/document|file|knowledge|rag|upload/.test(q)) want.add('documents')
  if (/summary|overview|status|sab|everything|attention|dashboard|project/.test(q)) return facts
  // A question about one record or a point of law gets no unrelated figures.
  if (!want.size) return hasOtherEvidence ? [] : facts
  return facts.filter((fact) => want.has(fact.key))
}

const HOW = /\b(how (?:to|do|does|can|should|is)|kaise|kaisa|where|kahan|kahaan|kaha|steps?|process|tarika)\b/i

function composed(language: AskAnswer['language'], question: string, facts: AskFact[], sources: AskSource[]): string {
  const hi = language !== 'en'
  const lines: string[] = []
  const shown = relevantFacts(question, facts, sources.some((s) => s.kind !== 'help'))
  if (shown.length) {
    lines.push(hi ? 'Aapke organisation ka abhi ka data:' : 'Current figures from your organisation:')
    for (const fact of shown) lines.push(`• ${fact.label}: ${fact.value}${fact.detail ? ` (${fact.detail})` : ''}`)
  }
  const records = sources.filter((s) => s.kind === 'record')
  if (records.length) {
    lines.push('', hi ? 'Matching records:' : 'Matching records:')
    for (const r of records) lines.push(`• ${r.title}: ${r.excerpt}`)
  }
  const law = sources.filter((s) => s.kind === 'gst-law')
  if (law.length) {
    lines.push('', hi ? 'GST library me mila (verify karke hi use karein):' : 'From the GST statutory library (verify before relying on it):')
    for (const l of law.slice(0, 4)) lines.push(`• ${l.title}${l.quote ? `\n  “${l.quote}”` : ''}${l.note ? `\n  (${l.note})` : ''}`)
  }
  const docs = sources.filter((s) => s.kind === 'document')
  if (docs.length) {
    lines.push('', hi ? 'Aapke documents me:' : 'In your documents:')
    for (const d of docs.slice(0, 2)) lines.push(`• ${d.title}: “${d.excerpt.slice(0, 200)}…”`)
  }
  const help = sources.filter((s) => s.kind === 'help')
  if (help.length && (HOW.test(question) || !lines.length)) {
    lines.push('', hi ? 'Kaise karein:' : 'How to do it:', help[0]!.excerpt)
  }
  if (!lines.length) {
    return hi
      ? 'Is sawaal ka jawab aapke data, documents, GST library ya guide me nahi mila. Employee ka naam/code, company ka naam, notice reference ya menu ka naam likh kar poochiye.'
      : 'I could not find this in your records, documents, the GST library or the guide. Try an employee name or code, a company name, a notice reference or a menu name.'
  }
  return lines.join('\n').trim()
}

export async function askNetfix(viewer: AskViewer, question: string): Promise<AskAnswer> {
  const language = detectLanguage(question)
  const [facts, found, summary, documents, law] = await Promise.all([
    projectFacts(viewer), recordMatches(viewer, question), breakdowns(viewer, question), documentPassages(viewer, question), gstLaw(viewer, question),
  ])
  const records = [...summary, ...found]
  const help = helpSources(viewer, question)
  const sources = [...records, ...law, ...documents, ...help]
  let answer = composed(language, question, facts, sources)
  let source: AskAnswer['source'] = 'composed'

  if (aiEnabled()) {
    const evidence = [
      'PROJECT FIGURES', ...facts.map((f) => `- ${f.label}: ${f.value}${f.detail ? ` (${f.detail})` : ''} [menu: ${f.menu}]`),
      '', 'SOURCES', ...sources.map((s, i) => `[${i + 1}] (${s.kind}) ${s.title}: ${s.excerpt}`),
    ].join('\n')
    try {
      const { text } = await generateText({
        model: chatModel(MODEL),
        instructions: `You are "Ask Netfix", the assistant of an AI Legal & Financial ERP portal. Answer ONLY from the PROJECT FIGURES and SOURCES given; they are this organisation's live data, its own documents, its GST statutory library and the portal guide.
Never invent numbers, names, sections, notifications, dates or menus. If the evidence does not answer the question, say what is missing and which menu to look in.
Cite sources as [n]. Legal content is an AI preliminary view that needs professional review; say so when you quote law. At most 180 words.
Reply in ${language === 'hinglish' ? 'Hinglish (Hindi in Roman script)' : language === 'hi' ? 'Hindi' : 'English'}.`,
        prompt: `${evidence}\n\nQUESTION\n${question}`,
        abortSignal: AbortSignal.timeout(20_000),
      })
      if (text.trim()) { answer = text.trim(); source = 'ai' }
    } catch (error) {
      console.error('Ask Netfix AI unavailable, composed answer used:', (error as Error).message.slice(0, 200))
    }
  }
  return { answer, source, language, facts: relevantFacts(question, facts, sources.some((s) => s.kind !== 'help')), sources: sources.slice(0, 10) }
}
