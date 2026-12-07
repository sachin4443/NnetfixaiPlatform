import 'server-only'
import { notify, type Severity } from '@/lib/notifications'
import { createHash } from 'node:crypto'
import * as XLSX from 'xlsx'
import { sql, type SQL } from 'drizzle-orm'
import { db } from '@/lib/db/index'
import { extractDocumentText } from '@/lib/documents/extract-text'
import { keywordSearch } from '@/lib/rag'
import { REMEDY_CATALOGUE, RESEARCH_ANSWER_PARTS } from './constants'
import {
  analyseLimitation,
  analyseNotice,
  computeLawAsOf,
  loadEngineConfig,
  reconcileGstr2b,
  researchRemedy,
  runAuditDimensions,
  sqlArray,
} from './engines'
import { GstRecordError, newCorrelationId } from './crud'

/**
 * GST workflows that span several tables: notice intake with OCR, GSTR-2B
 * reconciliation import, the legal-update pipeline (spec §10.3–10.4), the
 * expert review decision (§14.4), hybrid knowledge search (§9.6) and the
 * stored research draft (§7.6). Every write is scoped to the workspace owner
 * and every company is checked against the organisation master before use.
 */

export type WorkflowActor = { userId: string; userName: string }

type Row = Record<string, unknown>

async function rows(statement: SQL): Promise<Row[]> {
  const result = await db.execute(statement)
  return result.rows as Row[]
}

const str = (value: unknown, fallback = '') => (value === null || value === undefined ? fallback : String(value))
const num = (value: unknown) => {
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : 0
}
const today = () => new Date().toISOString().slice(0, 10)

export function sha256(value: Buffer | string): string {
  return createHash('sha256').update(value).digest('hex')
}

async function assertCompany(ownerUserId: string, companyId: string | null | undefined): Promise<string> {
  if (!companyId) throw new GstRecordError('Select a company first')
  const found = await rows(sql`select id from organization_master_companies where id = ${companyId} and owner_user_id = ${ownerUserId} limit 1`)
  if (!found[0]) throw new GstRecordError('The selected company does not belong to your organisation', 403)
  return companyId
}

async function jurisdictionExists(ownerUserId: string, code: string | null | undefined): Promise<string> {
  const wanted = code || 'IN-CENTRAL'
  const found = await rows(sql`select jurisdiction_code from gst.jurisdictions where owner_user_id = ${ownerUserId} and jurisdiction_code = ${wanted} limit 1`)
  if (!found[0]) throw new GstRecordError(`Unknown jurisdiction "${wanted}"`)
  return wanted
}

/** The jurisdiction of a GSTIN from its two-digit state code. */
async function jurisdictionForGstin(ownerUserId: string, gstin: string | null): Promise<string> {
  if (gstin && /^\d{2}/.test(gstin)) {
    const found = await rows(sql`select jurisdiction_code from gst.jurisdictions where owner_user_id = ${ownerUserId} and gst_state_code = ${gstin.slice(0, 2)} and jurisdiction_type <> 'CENTRAL' limit 1`)
    if (found[0]) return str(found[0].jurisdiction_code)
  }
  return 'IN-CENTRAL'
}

/** The registered source used for documents an authorised user uploads by hand (spec §10.2, method 5). */
export async function manualUploadSource(ownerUserId: string): Promise<string> {
  const existing = await rows(sql`select id from gst.legal_sources where owner_user_id = ${ownerUserId} and source_code = 'MANUAL_UPLOAD' limit 1`)
  if (existing[0]) return str(existing[0].id)
  const created = await rows(sql`
    insert into gst.legal_sources (owner_user_id, source_code, name, authority, jurisdiction_code, source_type, base_url, access_method, monitoring_cadence, reliability, terms_reviewed, health, notes)
    values (${ownerUserId}, 'MANUAL_UPLOAD', 'Manual upload by an authorised researcher', 'Uploaded by the organisation', 'IN-CENTRAL', 'MANUAL_UPLOAD', 'about:blank', 'MANUAL_UPLOAD', 'On demand', 'SECONDARY', true, 'HEALTHY',
            'Documents uploaded by hand. Each one stays a draft until its source is verified and a reviewer approves it.')
    on conflict (owner_user_id, source_code) do update set updated_at = now()
    returning id`)
  return str(created[0]?.id)
}

export async function auditEvent(actor: WorkflowActor, action: string, entityType: string, entityId: string, detail: Record<string, unknown>, companyId: string | null = null, jurisdictionCode: string | null = null) {
  await db.execute(sql`
    insert into gst.audit_events (owner_user_id, actor, action, entity_type, entity_id, company_id, jurisdiction_code, correlation_id, arguments_hash, result_status, detail)
    values (${actor.userId}, ${actor.userName}, ${action}, ${entityType}, ${entityId}, ${companyId}, ${jurisdictionCode}, ${newCorrelationId()},
            ${sha256(JSON.stringify(detail)).slice(0, 16)}, 'SUCCESS', ${JSON.stringify(detail)}::jsonb)`)
}

// ===================================================================== notices

const DATE = String.raw`(\d{1,2})[\-\/.](\d{1,2}|[A-Za-z]{3,9})[\-\/.](\d{4})`
const MONTHS: Record<string, number> = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 }

function toIsoDate(day: string, month: string, year: string): string | null {
  const m = /^\d+$/.test(month) ? Number(month) : MONTHS[month.slice(0, 3).toLowerCase()]
  const d = Number(day)
  if (!m || m > 12 || d < 1 || d > 31) return null
  return `${year}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`
}

/** First date written after one of the labels (within the same few lines). */
function dateAfter(text: string, labels: RegExp): string | null {
  const pattern = new RegExp(`(?:${labels.source})[^\\n]{0,80}?${DATE}`, 'i')
  const match = pattern.exec(text)
  return match ? toIsoDate(match[1]!, match[2]!, match[3]!) : null
}

function amountAfter(text: string, labels: RegExp): number | null {
  const amount = '([\\d,]+(?:\\.\\d{1,2})?)'
  // Most reliable first: a line that starts with the label ("Tax: Rs. 4,85,600"),
  // then the label followed by a currency marker, never a bare number — a bare
  // number after "interest" is usually a section ("under Section 50").
  const patterns = [
    new RegExp(`^\\s*(?:${labels.source})[^\\n\\d:]{0,30}[:\\-]\\s*(?:rs\\.?|inr|₹)?\\s*${amount}`, 'im'),
    new RegExp(`(?:${labels.source})[^\\n\\d]{0,60}?(?:rs\\.?|inr|₹)\\s*${amount}`, 'i'),
  ]
  for (const pattern of patterns) {
    const match = pattern.exec(text)
    if (!match) continue
    const value = Number(match[1]!.replace(/,/g, ''))
    if (Number.isFinite(value) && value > 0) return value
  }
  return null
}

export type NoticeExtraction = {
  gstin: string | null
  legalName: string | null
  reference: string | null
  din: string | null
  form: string | null
  noticeType: string
  sections: string[]
  noticeDate: string | null
  responseDueDate: string | null
  hearingDate: string | null
  taxPeriodFrom: string | null
  taxPeriodTo: string | null
  financialYear: string | null
  issuingAuthority: string | null
  demandTax: number | null
  demandInterest: number | null
  demandPenalty: number | null
  totalExposure: number | null
  /** high = read with a clear label; low = inferred; missing = not found (a person must enter it). */
  confidence: Record<string, 'high' | 'low' | 'missing'>
}

/** Reads the fields of a GST notice from its text (spec §13.2 step 4). */
export function extractNoticeFields(raw: string): NoticeExtraction {
  const text = raw.replace(/\r/g, '').replace(/[ \t]+/g, ' ')
  const confidence: Record<string, 'high' | 'low' | 'missing'> = {}
  const mark = <T>(key: string, value: T | null, level: 'high' | 'low' = 'high'): T | null => {
    confidence[key] = value === null || value === undefined || (Array.isArray(value) && value.length === 0) ? 'missing' : level
    return value
  }

  const gstinMatch = /\b(\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z])\b/.exec(text.toUpperCase())
  const gstin = mark('gstin', gstinMatch?.[1] ?? null)

  const nameMatch = /(?:legal name|name of (?:the )?(?:taxpayer|registered person|assessee)|trade name)\s*[:\-]\s*([^\n]{3,120})/i.exec(text)
  const legalName = mark('legalName', nameMatch?.[1]?.trim() ?? null)

  const dinMatch = /\bDIN\s*[:\-]?\s*([A-Z0-9]{10,})/i.exec(text)
  const din = mark('din', dinMatch?.[1] ?? null)

  const refMatch = /(?:reference|ref\.?|notice|scn|order|case)\s*(?:no\.?|number|id)\s*[:\-]?\s*([A-Z0-9][A-Z0-9\/\-_.]{4,})/i.exec(text)
  const reference = mark('reference', refMatch?.[1] ?? din ?? null, refMatch ? 'high' : 'low')

  const formMatch = /\b(?:FORM\s+)?(?:GST\s+)?(DRC|ASMT|REG|ADT|RFD|MOV|APL|PMT|INS)[\s\-]*0?(\d{1,2}[A-Z]?)\b/i.exec(text)
  const form = mark('form', formMatch ? `${formMatch[1]!.toUpperCase()}-${formMatch[2]!.padStart(2, '0')}` : null)

  const sectionSet = new Set<string>()
  for (const match of text.matchAll(/(?:section|sec\.?|u\/s)\s*(\d{1,3}[A-Z]?)(\s*\(\s*\d+[A-Za-z]?\s*\))?(\s*\(\s*[a-z]{1,4}\s*\))?/gi)) {
    const number = Number(match[1]!.replace(/[A-Z]$/i, ''))
    if (number < 1 || number > 174) continue
    sectionSet.add(`Section ${match[1]!.toUpperCase()}${(match[2] ?? '').replace(/\s/g, '')}${(match[3] ?? '').replace(/\s/g, '')}`)
  }
  const sections = mark('sections', [...sectionSet].slice(0, 20)) ?? []
  const has = (n: string) => sections.some((s) => s === `Section ${n}` || s.startsWith(`Section ${n}(`))

  let noticeType = 'SHOW_CAUSE'
  if (form === 'ASMT-10' || has('61')) noticeType = 'SCRUTINY_S61'
  if (form === 'ADT-01' || has('65')) noticeType = 'AUDIT_S65'
  if (has('66')) noticeType = 'SPECIAL_AUDIT_S66'
  if (form === 'REG-17' || form === 'REG-31' || has('29')) noticeType = 'CANCELLATION_S29'
  if (form === 'RFD-08' || has('54')) noticeType = 'REFUND_DEFICIENCY'
  if (form === 'MOV-07' || form === 'MOV-09' || has('129')) noticeType = 'SEIZURE_S129'
  if (has('70')) noticeType = 'SUMMONS_S70'
  if (has('83')) noticeType = 'PROVISIONAL_ATTACHMENT_S83'
  if (has('62')) noticeType = 'ASSESSMENT_S62'
  if (has('63')) noticeType = 'ASSESSMENT_S63'
  if (has('73')) noticeType = 'DEMAND_S73'
  if (has('74')) noticeType = 'DEMAND_S74'
  if (has('74A')) noticeType = 'DEMAND_S74A'
  confidence.noticeType = sections.length || form ? 'low' : 'missing'

  const noticeDate = mark('noticeDate', dateAfter(text, /\bdated?\b|date of (?:issue|notice)|issue date/), 'high')
  const responseDueDate = mark('responseDueDate', dateAfter(text, /on or before|reply (?:by|within|due)|last date|due date|furnish (?:a |your )?reply/))
  const hearingDate = mark('hearingDate', dateAfter(text, /personal hearing|hearing (?:on|date)|appear (?:before|on)/))

  let taxPeriodFrom: string | null = null
  let taxPeriodTo: string | null = null
  const periodMatch = new RegExp(`(?:tax )?period[^\\n]{0,30}?${DATE}[^\\n]{0,10}?(?:to|-|till)\\s*${DATE}`, 'i').exec(text)
  if (periodMatch) {
    taxPeriodFrom = toIsoDate(periodMatch[1]!, periodMatch[2]!, periodMatch[3]!)
    taxPeriodTo = toIsoDate(periodMatch[4]!, periodMatch[5]!, periodMatch[6]!)
  }
  const fyMatch = /\b(?:F\.?Y\.?|financial year)\s*[:\-]?\s*(20\d{2})\s*[\-–\/]\s*(\d{2,4})/i.exec(text)
  const financialYear = mark('financialYear', fyMatch ? `${fyMatch[1]}-${fyMatch[2]!.slice(-2)}` : null)
  if (!taxPeriodFrom && fyMatch) {
    taxPeriodFrom = `${fyMatch[1]}-04-01`
    taxPeriodTo = `${Number(fyMatch[1]) + 1}-03-31`
  }
  mark('taxPeriodFrom', taxPeriodFrom, periodMatch ? 'high' : 'low')
  mark('taxPeriodTo', taxPeriodTo, periodMatch ? 'high' : 'low')

  const authorityMatch = /((?:Joint |Additional |Deputy |Assistant )?Commissioner[^\n]{0,60}|Superintendent[^\n]{0,60}|(?:Assistant )?State Tax Officer[^\n]{0,60}|Proper Officer[^\n]{0,60})/i.exec(text)
  const issuingAuthority = mark('issuingAuthority', authorityMatch?.[1]?.trim() ?? null, 'low')

  const demandTax = mark('demandTax', amountAfter(text, /\btax\b(?! period)(?: amount| demand| payable| short paid| liability)?/))
  const demandInterest = mark('demandInterest', amountAfter(text, /\binterest\b/))
  const demandPenalty = mark('demandPenalty', amountAfter(text, /\bpenalty\b/))
  const totalMatch = amountAfter(text, /\btotal\b(?: amount| demand| payable)?/)
  const computedTotal = (demandTax ?? 0) + (demandInterest ?? 0) + (demandPenalty ?? 0)
  const totalExposure = mark('totalExposure', totalMatch ?? (computedTotal > 0 ? computedTotal : null), totalMatch ? 'high' : 'low')

  return { gstin, legalName, reference, din, form, noticeType, sections, noticeDate, responseDueDate, hearingDate, taxPeriodFrom, taxPeriodTo, financialYear, issuingAuthority, demandTax, demandInterest, demandPenalty, totalExposure, confidence }
}

const ALLOWED_UPLOAD = /\.(pdf|docx|txt|md|html?)$/i
const MAX_UPLOAD = 10 * 1024 * 1024

function checkUpload(fileName: string, buffer: Buffer) {
  if (!ALLOWED_UPLOAD.test(fileName)) throw new GstRecordError('Upload a PDF (text or scanned), Word (.docx), HTML or text file.')
  if (buffer.length === 0) throw new GstRecordError('The file is empty.')
  if (buffer.length > MAX_UPLOAD) throw new GstRecordError('The file is larger than 10 MB.')
  // The file must be what its name says (spec §10.3: validate MIME and file signature).
  if (/\.pdf$/i.test(fileName) && buffer.subarray(0, 5).toString('latin1') !== '%PDF-') throw new GstRecordError('This is not a valid PDF file.')
  if (/\.docx$/i.test(fileName) && buffer.subarray(0, 2).toString('latin1') !== 'PK') throw new GstRecordError('This is not a valid Word (.docx) file.')
}

/**
 * Notice intake (spec §13.2): read the file (OCR for a scan), extract the
 * fields, and — when `save` is set — create the notice, its allegations and
 * the computed limitation for the selected company. Extracted values are a
 * draft; a person checks the low-confidence ones before relying on them.
 */
export async function ingestNotice(actor: WorkflowActor, input: { companyId: string | null; fileName: string; buffer: Buffer; save: boolean; overrides?: Partial<NoticeExtraction> }) {
  checkUpload(input.fileName, input.buffer)
  const read = await extractDocumentText(input.fileName, input.buffer)
  if (read.text.replace(/\s/g, '').length < 20) throw new GstRecordError('No text could be read from this file, even with OCR. Check that the scan is clear and upright.')
  const extracted = { ...extractNoticeFields(read.text), ...(input.overrides ?? {}) }
  const hash = sha256(input.buffer)
  const warnings: string[] = []
  const lowFields = Object.entries(extracted.confidence).filter(([, level]) => level !== 'high').map(([field]) => field)
  if (lowFields.length) warnings.push(`Check these fields before relying on them: ${lowFields.join(', ')}.`)
  if (read.ocr) warnings.push(`The notice is a scan and was read with OCR (confidence ${read.ocrConfidence ?? 0}%). Compare the amounts and dates with the original.`)

  if (!input.save) return { extracted, text: read.text.slice(0, 6000), ocr: read.ocr, ocrConfidence: read.ocrConfidence, fileHash: hash, warnings, noticeId: null as string | null }

  const companyId = await assertCompany(actor.userId, input.companyId)
  const jurisdictionCode = await jurisdictionForGstin(actor.userId, extracted.gstin)
  const reference = extracted.reference || `UPLOAD-${hash.slice(0, 10).toUpperCase()}`

  const duplicate = await rows(sql`select id from gst.notices where owner_user_id = ${actor.userId} and company_id = ${companyId} and notice_reference = ${reference} limit 1`)
  if (duplicate[0]) throw new GstRecordError(`Notice ${reference} is already in the register for this company.`, 409)

  const registration = extracted.gstin
    ? await rows(sql`select id from gst.gst_registrations where owner_user_id = ${actor.userId} and company_id = ${companyId} and gstin = ${extracted.gstin} limit 1`)
    : []

  const sourceId = await manualUploadSource(actor.userId)
  const sourceDocument = await rows(sql`
    insert into gst.source_documents (owner_user_id, source_id, jurisdiction_code, external_url, document_hash, content_hash, retrieval_method, raw_text, verification_status, notes)
    values (${actor.userId}, ${sourceId}, ${jurisdictionCode}, ${`upload://${input.fileName}`}, ${hash}, ${sha256(read.text)}, ${read.ocr ? 'UPLOAD_OCR' : 'UPLOAD'},
            ${read.text.slice(0, 200000)}, 'UNVERIFIED', ${`Notice uploaded by ${actor.userName}`})
    returning id`)

  const ruleKey = extracted.noticeType === 'DEMAND_S74' || extracted.noticeType === 'DEMAND_S74A' ? 'S74_FRAUD_DEMAND'
    : extracted.noticeType === 'DEMAND_S73' ? 'S73_NORMAL_DEMAND' : undefined
  const limitationTrigger = extracted.taxPeriodTo ?? extracted.noticeDate
  const limitation = ruleKey && limitationTrigger ? analyseLimitation({ ruleKey, triggerDate: limitationTrigger })[0] : undefined
  if (ruleKey && !limitation) warnings.push('The limitation date was not computed: the tax period or notice date is missing.')

  const notice = await rows(sql`
    insert into gst.notices (owner_user_id, company_id, registration_id, jurisdiction_code, notice_reference, notice_type, issuing_authority, notice_date,
      tax_period_from, tax_period_to, primary_provision, response_due_date, hearing_date, status, demand_tax, demand_interest, demand_penalty, total_exposure,
      limitation_rule, limitation_expiry, limitation_computed, source_document_id, extracted_text, ocr_confidence, review_status, notes)
    values (${actor.userId}, ${companyId}, ${str(registration[0]?.id) || null}, ${jurisdictionCode}, ${reference}, ${extracted.noticeType}, ${extracted.issuingAuthority},
      ${extracted.noticeDate}, ${extracted.taxPeriodFrom}, ${extracted.taxPeriodTo}, ${extracted.sections[0] ?? null}, ${extracted.responseDueDate}, ${extracted.hearingDate},
      'RECEIVED', ${extracted.demandTax ?? 0}, ${extracted.demandInterest ?? 0}, ${extracted.demandPenalty ?? 0}, ${extracted.totalExposure ?? 0},
      ${limitation?.provision ?? null}, ${limitation?.deadline ?? null}, ${Boolean(limitation)}, ${str(sourceDocument[0]?.id)}, ${read.text.slice(0, 100000)},
      ${read.ocr ? Math.min(1, (read.ocrConfidence ?? 0) / 100) : 1}, 'PENDING',
      ${`Uploaded from ${input.fileName} (SHA-256 ${hash.slice(0, 16)}…). Form ${extracted.form ?? 'not read'}${extracted.din ? `, DIN ${extracted.din}` : ''}.`})
    returning id`)
  const noticeId = str(notice[0]?.id)

  let ordinal = 0
  for (const section of extracted.sections) {
    ordinal += 1
    await db.execute(sql`
      insert into gst.notice_allegations (owner_user_id, notice_id, allegation_number, provision, allegation_summary, disputed_tax, tax_period, evidence_required, defence_strength)
      values (${actor.userId}, ${noticeId}, ${ordinal}, ${section}, ${`Issue raised under ${section} (extracted from the notice; describe the allegation in your own words).`},
              ${ordinal === 1 ? extracted.demandTax ?? 0 : 0}, ${extracted.financialYear}, ${JSON.stringify(['Returns for the period', 'Books of account', 'Invoices and supporting documents'])}::jsonb, 'REQUIRES_REVIEW')`)
  }
  await auditEvent(actor, 'create', 'notice', noticeId, { source: 'upload', fileHash: hash, ocr: read.ocr, fields: extracted }, companyId, jurisdictionCode)
  return { extracted, text: read.text.slice(0, 6000), ocr: read.ocr, ocrConfidence: read.ocrConfidence, fileHash: hash, warnings, noticeId }
}

/**
 * Issue-wise draft reply with the evidence checklist (spec §13.2 step 12).
 * The draft is labelled AI DRAFT — NOT FILED and is routed to professional
 * review; the module never files it.
 */
export async function draftNoticeReply(actor: WorkflowActor, noticeId: string) {
  const [notice] = await rows(sql`
    select n.*, c.legal_name from gst.notices n join organization_master_companies c on c.id = n.company_id
    where n.id = ${noticeId} and n.owner_user_id = ${actor.userId} limit 1`)
  if (!notice) throw new GstRecordError('Notice not found', 404)
  const allegations = await rows(sql`select * from gst.notice_allegations where notice_id = ${noticeId} and owner_user_id = ${actor.userId} order by allegation_number`)
  const analysis = await analyseNotice({
    ownerUserId: actor.userId,
    companyId: str(notice.company_id),
    noticeType: str(notice.notice_type),
    sectionsCited: allegations.map((item) => str(item.provision)).filter(Boolean),
    taxAmount: num(notice.demand_tax),
    penaltyAmount: num(notice.demand_penalty),
    interestAmount: num(notice.demand_interest),
    noticeDate: notice.notice_date ? new Date(String(notice.notice_date)).toISOString().slice(0, 10) : undefined,
    relevantDate: notice.tax_period_to ? new Date(String(notice.tax_period_to)).toISOString().slice(0, 10) : undefined,
  })
  const fmt = (value: unknown) => `Rs ${num(value).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`
  const dateText = (value: unknown) => (value ? new Date(String(value)).toISOString().slice(0, 10) : 'not recorded')
  const lines = [
    'AI DRAFT — NOT FILED. This draft must be reviewed and signed by an authorised professional before it is sent.',
    '',
    `To: ${str(notice.issuing_authority, 'The Proper Officer')}`,
    `Subject: Reply to notice ${str(notice.notice_reference)} dated ${dateText(notice.notice_date)}`,
    `Taxpayer: ${str(notice.legal_name)}`,
    `Tax period: ${dateText(notice.tax_period_from)} to ${dateText(notice.tax_period_to)}`,
    '',
    '1. Preliminary submissions',
    '   The taxpayer acknowledges receipt of the notice and submits this reply without prejudice to its rights, including the right to a personal hearing.',
    '',
    '2. Issue-wise reply',
    ...(allegations.length
      ? allegations.flatMap((item) => [
        `   Issue ${num(item.allegation_number)} — ${str(item.provision)}: ${str(item.allegation_summary)}`,
        `   Department's position: ${str(item.department_position, 'to be summarised from the notice')}`,
        `   Taxpayer's reply: ${str(item.assessee_position, '[to be written by the professional from the facts and evidence]')}`,
        `   Evidence to attach: ${Array.isArray(item.evidence_required) ? (item.evidence_required as string[]).join('; ') : 'returns, books, invoices'}`,
      ])
      : ['   No allegation has been recorded. Add each issue in the Allegation matrix before finalising the reply.']),
    '',
    '3. Limitation',
    ...analysis.limitation.map((item) => `   ${item.provision} (${item.label}): deadline ${item.deadline}, ${item.status.replaceAll('_', ' ').toLowerCase()} — ${item.basis}.`),
    '',
    '4. Amounts in the notice',
    `   Tax ${fmt(notice.demand_tax)}, interest ${fmt(notice.demand_interest)}, penalty ${fmt(notice.demand_penalty)}. Exposure computed by the engine: ${fmt(analysis.exposure.total)} (${analysis.exposure.formula}).`,
    '',
    '5. Prayer',
    '   The taxpayer requests that the proceedings be dropped, or in the alternative that a personal hearing be granted before any order is passed.',
    '',
    'Evidence checklist',
    ...analysis.workflow.filter((step) => step.status !== 'COMPLETE').map((step) => `   [ ] ${step.description}`),
    '',
    'Possible remedies (for the professional to confirm)',
    ...analysis.remedies.map((remedy) => `   - ${remedy.problem}: ${remedy.response} (${remedy.provisions.join(', ')})`),
  ]
  const draft = lines.join('\n')
  await db.execute(sql`update gst.notices set reply_draft = ${draft}, status = 'DRAFT_REPLY', review_status = 'IN_REVIEW', updated_at = now()
                       where id = ${noticeId} and owner_user_id = ${actor.userId}`)
  const reviewCaseId = await openReviewCase(actor, {
    reviewType: 'NOTICE_REPLY',
    title: `Reply to notice ${str(notice.notice_reference)}`,
    subjectTable: 'gst.notices',
    subjectId: noticeId,
    jurisdictionCode: str(notice.jurisdiction_code),
    companyId: str(notice.company_id),
    priority: num(notice.total_exposure) >= 10000000 ? 'CRITICAL' : 'HIGH',
    dueAt: notice.response_due_date ? String(notice.response_due_date) : null,
  })
  await auditEvent(actor, 'draft_reply', 'notice', noticeId, { reviewCaseId }, str(notice.company_id), str(notice.jurisdiction_code))
  return { noticeId, draft, reviewCaseId, analysis }
}

// ============================================================ review workflow

export async function openReviewCase(actor: WorkflowActor, input: { reviewType: string; title: string; subjectTable: string; subjectId: string; jurisdictionCode?: string | null; companyId?: string | null; priority: string; dueAt?: string | null }): Promise<string> {
  const open = await rows(sql`select id from gst.review_cases where owner_user_id = ${actor.userId} and subject_table = ${input.subjectTable} and subject_id = ${input.subjectId}
                              and status in ('PENDING', 'ASSIGNED', 'IN_REVIEW', 'RETURNED', 'ESCALATED') limit 1`)
  if (open[0]) return str(open[0].id)
  const created = await rows(sql`
    insert into gst.review_cases (owner_user_id, review_type, title, subject_id, subject_table, jurisdiction_code, company_id, priority, status, requested_by, requested_at, due_at)
    values (${actor.userId}, ${input.reviewType}, ${input.title}, ${input.subjectId}, ${input.subjectTable}, ${input.jurisdictionCode ?? null}, ${input.companyId || null},
            ${input.priority}, 'PENDING', ${actor.userName}, now(), ${input.dueAt ?? null})
    returning id`)
  const reviewCaseId = str(created[0]?.id)
  if (input.subjectTable !== 'gst.update_queue') {
    await notify({ ownerUserId: actor.userId, surface: 'GST notices & filings', severity: SEVERITY_OF[input.priority] ?? 'MEDIUM', category: 'REVIEW_CASE',
      title: `Expert review needed: ${input.title}`.slice(0, 300),
      body: `A ${input.reviewType.replaceAll('_', ' ').toLowerCase()} review case was opened by ${actor.userName} (${input.jurisdictionCode ?? 'national'}, priority ${input.priority}). Status: PENDING. Assign a verified expert in Auditor & Expert Panel → Review cases.`,
      link: 'Auditor & Expert Panel|Review cases', sourceRef: `gst.review_cases:${reviewCaseId}`, detail: { reviewType: input.reviewType, subjectTable: input.subjectTable } })
  }
  return reviewCaseId
}

const SEVERITY_OF: Record<string, Severity> = { CRITICAL: 'CRITICAL', HIGH: 'HIGH', MEDIUM: 'MEDIUM', LOW: 'INFO' }

/** GST modules a legal change touches (spec §10.8: a notification names the affected modules). */
export function affectedModules(kind: string, rateChange: boolean, provisions: string[]): string[] {
  const out = new Set<string>(['Legal Knowledge Library'])
  if (rateChange || /RATE/.test(kind)) { out.add('GST Calculation Engine'); out.add('Returns & Reconciliation') }
  if (provisions.length) { out.add('Legal Research & Remedies'); out.add('Notice Intelligence') }
  if (provisions.some((p) => /Section (73|74|74A|75|107|112|129|130)\b/.test(p))) out.add('Litigation & Appeals')
  if (provisions.some((p) => /Section (16|17|18|39|49)\b/.test(p))) out.add('Returns & Reconciliation')
  if (/JUDGMENT|ORDER/.test(kind)) out.add('Litigation & Appeals')
  return [...out]
}

export const REVIEW_CHECKLIST = [
  'Source is official and authentic',
  'Document version is correct',
  'Effective date is correct',
  'Jurisdiction is correct',
  'Legal authority is correctly described',
  'Related rules and notifications are included',
  'Superseded provisions are excluded from current advice',
  'Case-law citations are accurate and current',
  'Facts and assumptions are separated',
  'Calculations are independently reproducible',
  'Limitations and risks are stated',
  'Counterarguments are included',
  'Conclusion is proportionate to the evidence',
  'Advice is appropriately qualified',
] as const

/**
 * A reviewer's decision on a review case (spec §14.4). The reviewer must be a
 * verified, active expert without a declared conflict. CRITICAL cases need two
 * different approving experts before they count as approved. The decision is
 * carried to the subject: an update becomes APPROVED (ready to publish), a
 * research draft or notice reply records its review status.
 */
export async function decideReview(actor: WorkflowActor, reviewCaseId: string, input: { expertId: string; decision: string; comments?: string; conflictDeclared?: boolean; conflictDetail?: string; checklist?: Record<string, boolean> }) {
  const decisions = ['APPROVE', 'APPROVE_WITH_COMMENTS', 'RETURN_FOR_REVISION', 'REJECT', 'ESCALATE']
  if (!decisions.includes(input.decision)) throw new GstRecordError(`Decision must be one of ${decisions.join(', ')}`)
  const [reviewCase] = await rows(sql`select * from gst.review_cases where id = ${reviewCaseId} and owner_user_id = ${actor.userId} limit 1`)
  if (!reviewCase) throw new GstRecordError('Review case not found', 404)
  if (['APPROVED', 'REJECTED'].includes(str(reviewCase.status))) throw new GstRecordError(`This review case is already ${str(reviewCase.status).toLowerCase()}.`, 409)
  const [expert] = await rows(sql`select * from gst.expert_profiles where id = ${input.expertId} and owner_user_id = ${actor.userId} limit 1`)
  if (!expert) throw new GstRecordError('Choose a reviewer from the expert panel', 404)
  if (str(expert.verification_status) !== 'VERIFIED' || expert.active === false) throw new GstRecordError('Only a verified, active expert can decide a review. Verify the expert profile first.', 403)
  if (input.conflictDeclared) throw new GstRecordError('The reviewer declared a conflict of interest. Assign another expert.', 409)
  const approving = input.decision === 'APPROVE' || input.decision === 'APPROVE_WITH_COMMENTS'
  if (approving && input.checklist) {
    const missing = REVIEW_CHECKLIST.filter((item) => input.checklist?.[item] !== true)
    if (missing.length) throw new GstRecordError(`Complete the review checklist before approving: ${missing.slice(0, 3).join('; ')}${missing.length > 3 ? '…' : ''}`)
  }
  if (approving && !str(input.comments).trim() && input.decision === 'APPROVE_WITH_COMMENTS') throw new GstRecordError('Write the qualification when approving with comments.')

  await db.execute(sql`
    insert into gst.expert_reviews (owner_user_id, review_case_id, expert_id, decision, comments, conditions, conflict_declared, conflict_detail, reviewed_at)
    values (${actor.userId}, ${reviewCaseId}, ${input.expertId}, ${input.decision}, ${input.comments ?? null},
            ${JSON.stringify({ checklist: input.checklist ?? null, recordedBy: actor.userName })}::jsonb, false, null, now())`)

  let status = input.decision === 'REJECT' ? 'REJECTED' : input.decision === 'RETURN_FOR_REVISION' ? 'RETURNED' : input.decision === 'ESCALATE' ? 'ESCALATED' : 'APPROVED'
  let note = ''
  if (status === 'APPROVED' && str(reviewCase.priority) === 'CRITICAL') {
    const approvers = await rows(sql`select distinct expert_id from gst.expert_reviews where review_case_id = ${reviewCaseId} and decision in ('APPROVE', 'APPROVE_WITH_COMMENTS')`)
    if (approvers.length < 2) {
      status = 'IN_REVIEW'
      note = 'Critical matter: a second, independent expert must also approve.'
    }
  }
  await db.execute(sql`
    update gst.review_cases set status = ${status}, assigned_expert_id = ${input.expertId},
      decision = ${status === 'IN_REVIEW' ? null : input.decision}, decision_notes = ${[input.comments, note].filter(Boolean).join(' ') || null},
      decided_at = ${status === 'IN_REVIEW' ? null : new Date().toISOString()}, updated_at = now()
    where id = ${reviewCaseId}`)

  // Carry the outcome to the reviewed record.
  const subjectId = str(reviewCase.subject_id)
  const subject = str(reviewCase.subject_table)
  if (subject === 'gst.update_queue' && status !== 'IN_REVIEW') {
    const next = status === 'APPROVED' ? 'APPROVED' : status === 'REJECTED' ? 'REJECTED' : 'REVIEW_PENDING'
    await setUpdateState(actor, subjectId, next, `Review ${input.decision.replaceAll('_', ' ').toLowerCase()} by ${str(expert.display_name)}`)
  }
  if (subject === 'gst.research_runs') {
    await db.execute(sql`update gst.research_runs set review_status = ${status}, updated_at = now() where id = ${subjectId} and owner_user_id = ${actor.userId}`)
  }
  if (subject === 'gst.case_law' && ['APPROVED', 'REJECTED'].includes(status)) {
    // A verified judgment becomes searchable; a rejected one never is.
    const approved = status === 'APPROVED'
    await db.execute(sql`update gst.case_law set verification_status = ${approved ? 'LEGAL_REVIEWED' : 'REJECTED'}, treatment = case when ${approved} and treatment = 'PENDING' then 'GOOD_LAW' else treatment end, updated_at = now()
                         where id = ${subjectId} and owner_user_id = ${actor.userId}`)
    await db.execute(sql`update gst.rag_documents set publication_status = ${approved ? 'PUBLISHED' : 'REJECTED'}, verification_status = ${approved ? 'LEGAL_REVIEWED' : 'REJECTED'}, updated_at = now()
                         where case_law_id = ${subjectId} and owner_user_id = ${actor.userId}`)
    await db.execute(sql`update gst.source_documents set verification_status = ${approved ? 'LEGAL_REVIEWED' : 'REJECTED'} where id = (select source_document_id from gst.case_law where id = ${subjectId})`)
  }
  if (subject === 'gst.legal_document_versions' && status === 'APPROVED') {
    await db.execute(sql`update gst.legal_document_versions set verification_status = 'LEGAL_REVIEWED', updated_at = now() where id = ${subjectId} and owner_user_id = ${actor.userId}`)
    await db.execute(sql`update gst.legal_provisions p set source_text_status = 'LEGAL_REVIEWED', updated_at = now()
                         where p.owner_user_id = ${actor.userId} and exists (select 1 from gst.provision_versions pv where pv.provision_id = p.id and pv.source_document_version_id = ${subjectId})`)
  }
  if (subject === 'gst.notices') {
    await db.execute(sql`update gst.notices set review_status = ${status}, updated_at = now() where id = ${subjectId} and owner_user_id = ${actor.userId}`)
  }
  await auditEvent(actor, 'review_decision', 'review_case', reviewCaseId, { decision: input.decision, status, expert: str(expert.display_name) }, str(reviewCase.company_id) || null, str(reviewCase.jurisdiction_code) || null)
  return { reviewCaseId, status, note }
}

// ========================================================= legal update pipeline

async function setUpdateState(actor: WorkflowActor, queueId: string, to: string, detail: string, extra: SQL = sql``) {
  const [current] = await rows(sql`select state from gst.update_queue where id = ${queueId} and owner_user_id = ${actor.userId} limit 1`)
  if (!current) throw new GstRecordError('Update not found', 404)
  await db.execute(sql`update gst.update_queue set state = ${to}, updated_at = now() ${extra} where id = ${queueId} and owner_user_id = ${actor.userId}`)
  await db.execute(sql`insert into gst.update_events (owner_user_id, queue_id, from_state, to_state, event_type, actor, detail)
                       values (${actor.userId}, ${queueId}, ${str(current.state)}, ${to}, 'STATE_CHANGE', ${actor.userName}, ${detail})`)
}

function classifyDocument(text: string, fileName: string): { kind: string; legalEffect: string; authorityLevel: number } {
  const head = `${fileName}\n${text.slice(0, 4000)}`
  if (/press release/i.test(head)) return { kind: 'PRESS_RELEASE', legalEffect: 'NOT_OPERATIVE_UNTIL_IMPLEMENTED', authorityLevel: 7 }
  if (/gst council/i.test(head) && /recommend/i.test(head) && !/notification no/i.test(head)) return { kind: 'COUNCIL_RECOMMENDATION', legalEffect: 'NOT_OPERATIVE_UNTIL_IMPLEMENTED', authorityLevel: 7 }
  if (/advisory|gstn|portal/i.test(head) && !/notification no/i.test(head)) return { kind: 'PORTAL_ADVISORY', legalEffect: 'TECHNICAL_GUIDANCE', authorityLevel: 8 }
  if (/circular no/i.test(head)) return { kind: 'CIRCULAR', legalEffect: 'PERSUASIVE_ADMINISTRATIVE', authorityLevel: 6 }
  if (/instruction no/i.test(head)) return { kind: 'INSTRUCTION', legalEffect: 'PERSUASIVE_ADMINISTRATIVE', authorityLevel: 6 }
  if (/notification no/i.test(head)) return { kind: 'NOTIFICATION', legalEffect: 'BINDING', authorityLevel: 4 }
  if (/order no/i.test(head) && !/judg/i.test(head)) return { kind: 'ORDER', legalEffect: 'BINDING', authorityLevel: 4 }
  if (/high court|supreme court|tribunal|writ petition|versus|\bvs?\.\s/i.test(head)) return { kind: 'JUDGMENT', legalEffect: 'BINDING_SUBJECT_TO_HIERARCHY', authorityLevel: 5 }
  if (/\(amendment\) act|amendment act/i.test(head)) return { kind: 'AMENDMENT_ACT', legalEffect: 'BINDING', authorityLevel: 2 }
  if (/rules,? 20\d\d|amendment\) rules/i.test(head)) return { kind: 'RULE_AMENDMENT', legalEffect: 'BINDING', authorityLevel: 3 }
  return { kind: 'COMMENTARY', legalEffect: 'PERSUASIVE_ONLY', authorityLevel: 9 }
}

function extractInstrument(text: string) {
  const number = /(?:notification|circular|order|instruction)\s+no\.?\s*[:\-]?\s*([0-9A-Z][0-9A-Z\/\-.]*(?:\s*[-–]\s*(?:central|state|integrated|union territory)\s+tax(?:\s*\(rate\))?)?)/i.exec(text)
  const dated = new RegExp(`dated\\s*[:\\-]?\\s*${DATE}`, 'i').exec(text)
  const effective = new RegExp(`(?:come into force|shall be effective|with effect from|w\\.e\\.f\\.?)[^\\n]{0,40}?${DATE}`, 'i').exec(text)
  const title = text.split('\n').map((line) => line.trim()).find((line) => line.length > 12 && line.length < 200) ?? null
  const sections = [...new Set([...text.matchAll(/section\s+(\d{1,3}[A-Z]?)/gi)].map((match) => `Section ${match[1]!.toUpperCase()}`))].slice(0, 25)
  const rateChange = /\brate|schedule|per cent|exempt/i.test(text) && /notification/i.test(text)
  return {
    referenceNumber: number?.[1]?.replace(/\s+/g, ' ').trim() ?? null,
    originalDate: dated ? toIsoDate(dated[1]!, dated[2]!, dated[3]!) : null,
    effectiveFrom: effective ? toIsoDate(effective[1]!, effective[2]!, effective[3]!) : null,
    title,
    sections,
    rateChange,
  }
}

function priorityFor(kind: string, rateChange: boolean, sections: string[]): string {
  // Spec §10.8: rate or effective-date change is critical; ITC/compliance amendments high; judgments and circulars medium.
  if (rateChange) return 'CRITICAL'
  if (['AMENDMENT_ACT', 'RULE_AMENDMENT', 'NOTIFICATION', 'ORDER'].includes(kind) && sections.some((s) => /Section (16|17|18|39|50|73|74)\b/.test(s))) return 'HIGH'
  if (['AMENDMENT_ACT', 'RULE_AMENDMENT', 'NOTIFICATION', 'ORDER', 'JUDGMENT', 'CIRCULAR', 'INSTRUCTION'].includes(kind)) return 'MEDIUM'
  return 'INFORMATIONAL'
}

/**
 * Manual ingestion of an official document (spec §10.3). The file is checked,
 * hashed, read (OCR for scans), classified, compared with what the library
 * already holds, its impact listed, and a review case opened. It ends at
 * REVIEW_PENDING; nothing is published until a verified expert approves.
 */
/**
 * "Section 16(2)(aa)" as both the cited form and the library's reference
 * ("CGST Act, 2017 — Section 16"), so a citation finds its provision.
 */
function provisionRefs(sections: string[]): string[] {
  const out = new Set<string>()
  for (const section of sections) {
    const base = section.replace(/\s*\(.*$/, '').trim()
    out.add(section)
    out.add(base)
    out.add(`CGST Act, 2017 — ${base}`)
  }
  return [...out]
}

export async function ingestLegalUpdate(actor: WorkflowActor, input: { fileName: string; buffer: Buffer; jurisdictionCode?: string | null; externalUrl?: string | null; sourceCode?: string | null }) {
  checkUpload(input.fileName, input.buffer)
  const jurisdictionCode = await jurisdictionExists(actor.userId, input.jurisdictionCode)
  const contentHash = sha256(input.buffer)
  const sourceId = input.sourceCode
    ? str((await rows(sql`select id from gst.legal_sources where owner_user_id = ${actor.userId} and source_code = ${input.sourceCode} limit 1`))[0]?.id) || await manualUploadSource(actor.userId)
    : await manualUploadSource(actor.userId)
  const externalUrl = input.externalUrl?.trim() || `upload://${input.fileName}`

  // A file that failed, was rejected or withdrawn may be sent again.
  const duplicate = await rows(sql`select id, state, title from gst.update_queue where owner_user_id = ${actor.userId} and content_hash = ${contentHash}
                                  and state not in ('PARSER_FAILED', 'REJECTED', 'WITHDRAWN', 'SOURCE_UNAVAILABLE') limit 1`)
  if (duplicate[0]) {
    return { queueId: str(duplicate[0].id), state: 'DUPLICATE', duplicateOf: str(duplicate[0].id), message: `This exact file is already in the update queue (${str(duplicate[0].title)}, ${str(duplicate[0].state)}).` }
  }

  // The same file sent again after a failure, rejection or withdrawal reuses
  // its row (one row per source, URL and content); its events keep the history.
  const created = await rows(sql`
    insert into gst.update_queue (owner_user_id, source_id, jurisdiction_code, external_url, content_hash, state, event_type, priority, parser_status, title)
    values (${actor.userId}, ${sourceId}, ${jurisdictionCode}, ${externalUrl}, ${contentHash}, 'DISCOVERED', 'DISCOVERED', 'MEDIUM', 'PENDING', ${input.fileName})
    on conflict (owner_user_id, source_id, external_url, content_hash) do update
      set state = 'DISCOVERED', parser_status = 'PENDING', parser_error = null, review_case_id = null, jurisdiction_code = excluded.jurisdiction_code, updated_at = now()
    returning id`)
  const queueId = str(created[0]?.id)
  await db.execute(sql`insert into gst.update_events (owner_user_id, queue_id, from_state, to_state, event_type, actor, detail)
                       values (${actor.userId}, ${queueId}, null, 'DISCOVERED', 'DISCOVERED', ${actor.userName}, ${`Uploaded ${input.fileName}`})`)
  try {
    return await processLegalUpdate(actor, input, { queueId, contentHash, sourceId, externalUrl, jurisdictionCode })
  } catch (error) {
    // Never leave a half-processed row behind: mark it failed so the file can be sent again.
    const message = error instanceof Error ? error.message.slice(0, 300) : 'processing failed'
    await setUpdateState(actor, queueId, 'PARSER_FAILED', 'Processing stopped; the file can be uploaded again.', sql`, parser_status = 'FAILED', parser_error = ${message}`).catch(() => undefined)
    throw error
  }
}

async function processLegalUpdate(actor: WorkflowActor, input: { fileName: string; buffer: Buffer }, ctx: { queueId: string; contentHash: string; sourceId: string; externalUrl: string; jurisdictionCode: string }) {
  const { queueId, contentHash, sourceId, externalUrl, jurisdictionCode } = ctx
  await setUpdateState(actor, queueId, 'QUARANTINED', `File signature and size checked; SHA-256 ${contentHash.slice(0, 16)}…`)

  let read
  try {
    read = await extractDocumentText(input.fileName, input.buffer)
    if (read.text.replace(/\s/g, '').length < 20) throw new Error('no readable text')
  } catch (error) {
    await setUpdateState(actor, queueId, 'PARSER_FAILED', `Text could not be read: ${(error as Error).message}`, sql`, parser_status = 'FAILED', parser_error = ${(error as Error).message}`)
    return { queueId, state: 'PARSER_FAILED', message: 'No text could be read from this file, even with OCR.' }
  }

  const sourceDocument = await rows(sql`
    insert into gst.source_documents (owner_user_id, source_id, jurisdiction_code, external_url, document_hash, content_hash, retrieval_method, raw_text, verification_status, notes)
    values (${actor.userId}, ${sourceId}, ${jurisdictionCode}, ${externalUrl}, ${contentHash}, ${sha256(read.text)}, ${read.ocr ? 'UPLOAD_OCR' : 'UPLOAD'}, ${read.text.slice(0, 400000)}, 'UNVERIFIED', ${`Uploaded by ${actor.userName}`})
    returning id`)
  const instrument = extractInstrument(read.text)
  await setUpdateState(actor, queueId, 'PARSED', `${read.ocr ? 'Read with OCR' : 'Text layer read'}: ${read.text.length} characters${instrument.referenceNumber ? `, instrument ${instrument.referenceNumber}` : ''}`,
    sql`, parser_status = 'PARSED', reference_number = ${instrument.referenceNumber}, original_date = ${instrument.originalDate}, effective_from = ${instrument.effectiveFrom}, title = ${instrument.title ?? input.fileName}`)

  const classification = classifyDocument(read.text, input.fileName)
  const priority = priorityFor(classification.kind, instrument.rateChange, instrument.sections)
  await setUpdateState(actor, queueId, 'CLASSIFIED', `${classification.kind.replaceAll('_', ' ').toLowerCase()} · legal effect ${classification.legalEffect.replaceAll('_', ' ').toLowerCase()}${classification.kind === 'COUNCIL_RECOMMENDATION' || classification.kind === 'PRESS_RELEASE' ? ' — not law until implemented by a notification or Act' : ''}`,
    sql`, document_kind = ${classification.kind}, priority = ${priority}`)

  // Compare with the library: same instrument number means a changed version.
  const existing = instrument.referenceNumber
    ? await rows(sql`select d.id, d.title, v.full_text, v.id as version_id from gst.legal_documents d
                     left join gst.legal_document_versions v on v.id = d.current_version_id
                     where d.owner_user_id = ${actor.userId} and d.reference_number = ${instrument.referenceNumber} limit 1`)
    : []
  let diffSummary = 'New instrument: no earlier version is held in the library.'
  let eventType = 'DISCOVERED'
  if (existing[0]) {
    eventType = 'CHANGED'
    const before = new Set(str(existing[0].full_text).split('\n').map((line) => line.trim()).filter(Boolean))
    const after = new Set(read.text.split('\n').map((line) => line.trim()).filter(Boolean))
    const added = [...after].filter((line) => !before.has(line)).length
    const removed = [...before].filter((line) => !after.has(line)).length
    diffSummary = `Changed version of ${str(existing[0].title)}: ${added} line(s) added, ${removed} line(s) removed. The earlier version stays in the library.`
  }
  await setUpdateState(actor, queueId, 'DIFF_READY', diffSummary, sql`, diff_summary = ${diffSummary}, event_type = ${eventType}, target_document_id = ${str(existing[0]?.id) || null}, previous_content_hash = ${existing[0] ? sha256(str(existing[0].full_text)) : null}`)

  // Impact (spec §10.6): a candidate list, not a conclusion.
  const provisions = instrument.sections.length
    ? await rows(sql`select id, provision_reference from gst.legal_provisions where owner_user_id = ${actor.userId} and provision_reference = any(${sqlArray(provisionRefs(instrument.sections))})`)
    : []
  const companies = instrument.sections.length
    ? await rows(sql`select distinct c.id, c.legal_name from gst.notices n join organization_master_companies c on c.id = n.company_id
                     where n.owner_user_id = ${actor.userId} and n.status not in ('CLOSED') and regexp_replace(n.primary_provision, '\\s*\\(.*$', '') = any(${sqlArray(instrument.sections.map((item) => item.replace(/\s*\(.*$/, '')))}) limit 100`)
    : []
  const registrations = jurisdictionCode === 'IN-CENTRAL'
    ? await rows(sql`select count(distinct company_id)::int as total from gst.gst_registrations where owner_user_id = ${actor.userId}`)
    : await rows(sql`select count(distinct company_id)::int as total from gst.gst_registrations where owner_user_id = ${actor.userId} and jurisdiction_code = ${jurisdictionCode}`)
  const impactSummary = `${provisions.length} provision(s) referenced${provisions.length ? ` (${provisions.map((p) => str(p.provision_reference)).join(', ')})` : ''}; ${companies.length} company(ies) with an open notice on those provisions; ${num(registrations[0]?.total)} registered company(ies) in the jurisdiction may be affected. Candidate list only — confirm each impact.`
  await setUpdateState(actor, queueId, 'IMPACT_ANALYSIS', impactSummary, sql`, impact_summary = ${impactSummary},
    impacted_provisions = ${JSON.stringify(provisions.map((p) => ({ id: str(p.id), reference: str(p.provision_reference) })))}::jsonb,
    impacted_companies = ${JSON.stringify(companies.map((c) => ({ id: str(c.id), name: str(c.legal_name) })))}::jsonb`)

  const reviewCaseId = await openReviewCase(actor, {
    reviewType: instrument.rateChange ? 'RATE_CHANGE' : classification.kind.includes('AMENDMENT') ? 'AMENDMENT' : 'LEGAL_VERSION',
    title: `${classification.kind.replaceAll('_', ' ')} · ${instrument.referenceNumber ?? instrument.title ?? input.fileName}`,
    subjectTable: 'gst.update_queue',
    subjectId: queueId,
    jurisdictionCode,
    priority,
  })
  await setUpdateState(actor, queueId, 'REVIEW_PENDING', 'Waiting for a verified expert to approve, return or reject.', sql`, review_case_id = ${reviewCaseId}, notes = ${`source_document:${str(sourceDocument[0]?.id)}`}`)
  await auditEvent(actor, 'ingest', 'update_queue', queueId, { fileHash: contentHash, kind: classification.kind, reference: instrument.referenceNumber, priority }, null, jurisdictionCode)
  const modules = affectedModules(classification.kind, Boolean(instrument.rateChange), provisions.map((p) => str(p.provision_reference)))
  const [sourceRow] = await rows(sql`select name from gst.legal_sources where id = ${sourceId} limit 1`)
  await notify({ ownerUserId: actor.userId, surface: 'GST notices & filings', severity: SEVERITY_OF[priority] ?? 'MEDIUM', category: 'LEGAL_UPDATE',
    title: `New ${classification.kind.replaceAll('_', ' ').toLowerCase()}: ${instrument.referenceNumber ?? instrument.title ?? input.fileName}`.slice(0, 300),
    body: [`Source: ${str(sourceRow?.name) || 'upload'}${externalUrl.startsWith('http') ? ` (${externalUrl})` : ''}.`, `Detected: ${new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })} IST.`,
      `Status: REVIEW PENDING — not yet law in the library; an expert must approve before publishing.`, `${diffSummary}`, `Impact: ${impactSummary}`, `Modules: ${modules.join(', ')}.`].join(' '),
    link: 'Automatic Legal Updates|Update queue', sourceRef: `gst.update_queue:${queueId}`, detail: { queueId, priority, modules, reviewCaseId, kind: classification.kind } })
  return { queueId, state: 'REVIEW_PENDING', reviewCaseId, classification, instrument, priority, diffSummary, impactSummary, ocr: read.ocr }
}

function chunkBySection(text: string): { heading: string | null; content: string }[] {
  const normalised = text.replace(/\r/g, '').replace(/[ \t]+/g, ' ')
  const parts = normalised.split(/\n(?=\s*(?:\d{1,3}[A-Z]?\.\s|section\s+\d|rule\s+\d|chapter\s+[ivxl]+|schedule))/i)
  const out: { heading: string | null; content: string }[] = []
  for (const part of parts) {
    const trimmed = part.trim()
    if (!trimmed) continue
    const heading = trimmed.split('\n')[0]!.slice(0, 160)
    // Long sections are split, keeping each proviso with its section where the size allows.
    for (let start = 0; start < trimmed.length; start += 1800) out.push({ heading, content: trimmed.slice(start, start + 1800) })
  }
  return out.slice(0, 400)
}

/**
 * Actions on an update (spec Prompt 7): verify source, re-run impact, reject,
 * withdraw and publish. Publish needs an APPROVED review case; it creates a new
 * document or a new version (earlier versions are closed, never overwritten),
 * links amended provisions and indexes the text for search.
 */
export async function actOnUpdate(actor: WorkflowActor, queueId: string, action: string, note?: string) {
  const [item] = await rows(sql`select * from gst.update_queue where id = ${queueId} and owner_user_id = ${actor.userId} limit 1`)
  if (!item) throw new GstRecordError('Update not found', 404)
  const state = str(item.state)
  const terminal = ['PUBLISHED', 'REJECTED', 'WITHDRAWN', 'DUPLICATE']
  if (terminal.includes(state)) throw new GstRecordError(`This update is ${state.toLowerCase()} and cannot change.`, 409)

  if (action === 'verify_source') {
    const sourceDocumentId = str(item.notes).replace('source_document:', '')
    if (sourceDocumentId) await db.execute(sql`update gst.source_documents set verification_status = 'SOURCE_VERIFIED', notes = coalesce(notes, '') || ${` · source verified by ${actor.userName}`} where id = ${sourceDocumentId} and owner_user_id = ${actor.userId}`)
    await db.execute(sql`insert into gst.update_events (owner_user_id, queue_id, from_state, to_state, event_type, actor, detail)
                         values (${actor.userId}, ${queueId}, ${state}, ${state}, 'SOURCE_VERIFIED', ${actor.userName}, ${note || 'Checked against the official publication'})`)
    return { queueId, state, sourceVerified: true }
  }
  if (action === 'reject' || action === 'withdraw') {
    const to = action === 'reject' ? 'REJECTED' : 'WITHDRAWN'
    await setUpdateState(actor, queueId, to, note || `${to.toLowerCase()} by ${actor.userName}`)
    return { queueId, state: to }
  }
  if (action !== 'publish') throw new GstRecordError('Unknown action. Use verify_source, publish, reject or withdraw.')

  // Publication policy (spec §10.4, §14): approved review and a verified source.
  const config = await loadEngineConfig(actor.userId)
  const [review] = item.review_case_id ? await rows(sql`select status from gst.review_cases where id = ${str(item.review_case_id)} limit 1`) : []
  if (state !== 'APPROVED' || str(review?.status) !== 'APPROVED') throw new GstRecordError('Publish is allowed only after a verified expert approves the review case.', 409)
  const sourceDocumentId = str(item.notes).replace('source_document:', '')
  const [source] = sourceDocumentId ? await rows(sql`select raw_text, verification_status, content_hash from gst.source_documents where id = ${sourceDocumentId} limit 1`) : []
  if (!source) throw new GstRecordError('The source document of this update is missing.', 409)
  if (config.publishOnlyApprovedVersions !== false && str(source.verification_status) !== 'SOURCE_VERIFIED') throw new GstRecordError('Verify the source against the official publication before publishing.', 409)

  const kind = str(item.document_kind, 'NOTIFICATION')
  const classification = classifyDocument(str(source.raw_text), str(item.title))
  const effectiveFrom = item.effective_from ? new Date(String(item.effective_from)).toISOString().slice(0, 10) : item.original_date ? new Date(String(item.original_date)).toISOString().slice(0, 10) : today()
  let documentId = str(item.target_document_id)
  let versionNumber = 1
  if (documentId) {
    const [last] = await rows(sql`select coalesce(max(version_number), 0)::int as v from gst.legal_document_versions where document_id = ${documentId}`)
    versionNumber = num(last?.v) + 1
    // Non-destructive: the earlier version is closed the day the new one starts.
    await db.execute(sql`update gst.legal_document_versions set effective_to = ${effectiveFrom}::date, updated_at = now()
                         where document_id = ${documentId} and effective_to is null and effective_from < ${effectiveFrom}::date`)
  } else {
    const code = `UPD-${(str(item.reference_number) || str(item.content_hash).slice(0, 10)).replace(/[^A-Za-z0-9]+/g, '-').toUpperCase().slice(0, 60)}`
    const created = await rows(sql`
      insert into gst.legal_documents (owner_user_id, document_code, title, document_kind, jurisdiction_code, authority_level, legal_effect, issuing_authority,
        reference_number, original_date, effective_from, is_current, publication_status, verification_status, source_document_id, summary)
      values (${actor.userId}, ${code}, ${str(item.title, code)}, ${kind}, ${str(item.jurisdiction_code)}, ${classification.authorityLevel}, ${classification.legalEffect}, null,
        ${str(item.reference_number) || null}, ${item.original_date ?? null}, ${effectiveFrom}, true, 'PUBLISHED', 'LEGAL_REVIEWED', ${sourceDocumentId}, ${str(item.impact_summary) || null})
      on conflict (owner_user_id, document_code) do update set updated_at = now()
      returning id`)
    documentId = str(created[0]?.id)
  }
  const version = await rows(sql`
    insert into gst.legal_document_versions (owner_user_id, document_id, version_number, version_label, effective_from, source_document_id, content_hash, full_text, change_summary, verification_status, publication_status, approved_at)
    values (${actor.userId}, ${documentId}, ${versionNumber}, ${`v${versionNumber}`}, ${effectiveFrom}, ${sourceDocumentId}, ${str(source.content_hash)}, ${str(source.raw_text)},
            ${str(item.diff_summary) || null}, 'LEGAL_REVIEWED', 'PUBLISHED', now())
    returning id`)
  const versionId = str(version[0]?.id)
  await db.execute(sql`update gst.legal_documents set current_version_id = ${versionId}, publication_status = 'PUBLISHED', verification_status = 'LEGAL_REVIEWED', updated_at = now() where id = ${documentId}`)

  // Amended provisions: one amendment row per referenced provision.
  const impacted = Array.isArray(item.impacted_provisions) ? item.impacted_provisions as { id: string }[] : []
  for (const provision of impacted) {
    await db.execute(sql`insert into gst.amendments (owner_user_id, amending_document_id, amended_provision_id, jurisdiction_code, amendment_type, effective_from, diff_summary, retrospective)
                         values (${actor.userId}, ${documentId}, ${provision.id}, ${str(item.jurisdiction_code)}, ${kind === 'NOTIFICATION' && /rate/i.test(str(source.raw_text)) ? 'RATE_CHANGE' : 'SUBSTITUTION'},
                                 ${effectiveFrom}, ${str(item.diff_summary) || null}, false)`)
  }

  // Authoritative RAG: only published material is indexed (spec §10.4).
  const ragDocument = await rows(sql`
    insert into gst.rag_documents (owner_user_id, document_class, jurisdiction_code, legal_document_id, title, citation, authority_level, legal_effect, publication_status, verification_status, as_of_date, chunk_count, embedding_status)
    values (${actor.userId}, ${str(item.jurisdiction_code) === 'IN-CENTRAL' ? 'NATIONAL_LEGAL' : 'STATE_LEGAL'}, ${str(item.jurisdiction_code)}, ${documentId}, ${str(item.title)},
            ${str(item.reference_number) || null}, ${classification.authorityLevel}, ${classification.legalEffect}, 'PUBLISHED', 'LEGAL_REVIEWED', ${effectiveFrom}, 0, 'PENDING')
    returning id`)
  const ragId = str(ragDocument[0]?.id)
  const chunks = chunkBySection(str(source.raw_text))
  let ordinal = 0
  for (const chunk of chunks) {
    ordinal += 1
    await db.execute(sql`insert into gst.rag_chunks (owner_user_id, rag_document_id, ordinal, heading, content, token_count, content_hash, metadata)
                         values (${actor.userId}, ${ragId}, ${ordinal}, ${chunk.heading}, ${chunk.content}, ${Math.ceil(chunk.content.length / 4)}, ${sha256(chunk.content)},
                                 ${JSON.stringify({ versionId, effectiveFrom, jurisdictionCode: str(item.jurisdiction_code), locator: `chunk ${ordinal}` })}::jsonb)`)
  }
  await db.execute(sql`update gst.rag_documents set chunk_count = ${ordinal} where id = ${ragId}`)
  await setUpdateState(actor, queueId, 'PUBLISHED', `Published as version ${versionNumber} (effective ${effectiveFrom}); ${ordinal} passage(s) indexed.`,
    sql`, published_at = now(), target_document_id = ${documentId}, target_version_id = ${versionId}`)
  await auditEvent(actor, 'publish', 'legal_document', documentId, { queueId, versionId, versionNumber, effectiveFrom, chunks: ordinal }, null, str(item.jurisdiction_code))
  // Blueprint step 20: tell users the published change and what it affects.
  const impactedProvisions = (Array.isArray(item.impacted_provisions) ? item.impacted_provisions as { reference?: string }[] : []).map((p) => str(p.reference)).filter(Boolean)
  const impactedCompanies = (Array.isArray(item.impacted_companies) ? item.impacted_companies as { name?: string }[] : []).map((c) => str(c.name)).filter(Boolean)
  const modules = affectedModules(str(item.document_kind), /rate/i.test(str(item.diff_summary) + str(item.title)), impactedProvisions)
  await notify({ ownerUserId: actor.userId, surface: 'GST notices & filings', severity: SEVERITY_OF[str(item.priority)] ?? 'MEDIUM', category: 'LEGAL_UPDATE_PUBLISHED',
    title: `Published: ${str(item.reference_number) || str(item.title) || 'legal update'} (effective ${effectiveFrom})`.slice(0, 300),
    body: [`Approved by a verified expert and published as version ${versionNumber} by ${actor.userName} on ${new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })} IST.`,
      `Source: ${str(item.external_url)}.`, impactedProvisions.length ? `Provisions: ${impactedProvisions.join(', ')}.` : '', impactedCompanies.length ? `Companies to look at: ${impactedCompanies.slice(0, 20).join(', ')}.` : '',
      `Modules: ${modules.join(', ')}. Calculations, research and Ask Netfix use the new text from its effective date.`].filter(Boolean).join(' '),
    link: 'Automatic Legal Updates|Update queue', sourceRef: `gst.update_queue:${queueId}`, detail: { queueId, versionId, modules, companies: impactedCompanies.slice(0, 50) } })
  return { queueId, state: 'PUBLISHED', documentId, versionId, versionNumber, chunks: ordinal }
}

// =============================================================== reconciliation

type RegisterLine = { gstin: string; name: string; invoice: string; key: string; date: string | null; taxable: number; tax: number; rate: number | null; hsn: string | null; value: number }

const HEADER_ALIASES: Record<keyof Omit<RegisterLine, 'key'>, RegExp> = {
  gstin: /gstin|supplier.*gst|gst.*no/i,
  name: /supplier.*name|trade.*name|party|vendor|name/i,
  invoice: /invoice.*(no|number)|bill.*no|document.*no|inv.*no/i,
  date: /invoice.*date|bill.*date|document.*date|^date$/i,
  taxable: /taxable/i,
  tax: /^tax$|total.*tax|tax.*amount|gst.*amount/i,
  rate: /rate/i,
  hsn: /hsn|sac/i,
  value: /invoice.*value|total.*value|^value$|gross/i,
}

function readRegister(sheet: XLSX.WorkSheet): RegisterLine[] {
  const table = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: null, raw: true })
  if (!table.length) return []
  const headers = Object.keys(table[0]!)
  const pick = (field: keyof typeof HEADER_ALIASES) => headers.find((header) => HEADER_ALIASES[field].test(header.trim()))
  const map = Object.fromEntries((Object.keys(HEADER_ALIASES) as (keyof typeof HEADER_ALIASES)[]).map((field) => [field, pick(field)])) as Record<keyof typeof HEADER_ALIASES, string | undefined>
  const igst = headers.find((h) => /^igst/i.test(h.trim()))
  const cgst = headers.find((h) => /^cgst/i.test(h.trim()))
  const sgst = headers.find((h) => /^(sgst|utgst)/i.test(h.trim()))
  const cess = headers.find((h) => /^cess/i.test(h.trim()))
  const numberOf = (value: unknown) => num(typeof value === 'string' ? value.replace(/[,₹\s]/g, '') : value)
  const dateOf = (value: unknown): string | null => {
    if (value === null || value === undefined || value === '') return null
    if (typeof value === 'number') {
      const parsed = XLSX.SSF.parse_date_code(value)
      return parsed ? `${parsed.y}-${String(parsed.m).padStart(2, '0')}-${String(parsed.d).padStart(2, '0')}` : null
    }
    const text = String(value).trim()
    if (/^\d{4}-\d{2}-\d{2}/.test(text)) return text.slice(0, 10)
    const match = new RegExp(`^${DATE}$`).exec(text)
    return match ? toIsoDate(match[1]!, match[2]!, match[3]!) : null
  }
  const out: RegisterLine[] = []
  for (const row of table) {
    const invoice = str(map.invoice ? row[map.invoice] : '').trim()
    const gstin = str(map.gstin ? row[map.gstin] : '').trim().toUpperCase()
    if (!invoice && !gstin) continue
    const split = (igst ? numberOf(row[igst]) : 0) + (cgst ? numberOf(row[cgst]) : 0) + (sgst ? numberOf(row[sgst]) : 0) + (cess ? numberOf(row[cess]) : 0)
    const tax = map.tax ? numberOf(row[map.tax]) : split
    const taxable = map.taxable ? numberOf(row[map.taxable]) : 0
    out.push({
      gstin,
      name: str(map.name ? row[map.name] : '').trim(),
      invoice,
      key: `${gstin}|${invoice.toUpperCase().replace(/[^A-Z0-9]/g, '').replace(/^0+/, '')}`,
      date: dateOf(map.date ? row[map.date] : null),
      taxable,
      tax: tax || split,
      rate: map.rate ? numberOf(row[map.rate]) : (taxable > 0 ? Math.round(((tax || split) / taxable) * 10000) / 100 : null),
      hsn: map.hsn ? str(row[map.hsn]).trim() || null : null,
      value: map.value ? numberOf(row[map.value]) : taxable + (tax || split),
    })
  }
  return out
}

/**
 * GSTR-2B reconciliation import (spec Prompt 9). The workbook holds the
 * purchase register (sheet "Books") and the GSTR-2B lines (sheet "GSTR-2B");
 * a second file may carry the 2B lines instead. Lines are matched on supplier
 * GSTIN + invoice number with deterministic rules; the file hash and rule
 * version are recorded with the run. Nothing is posted to the books.
 */
export async function importReconciliation(actor: WorkflowActor, input: { companyId: string | null; period: string; books: Buffer; gstr2b?: Buffer | null; tolerance?: number; fileNames: string[] }) {
  const companyId = await assertCompany(actor.userId, input.companyId)
  if (!/^\d{4}-\d{2}$/.test(input.period)) throw new GstRecordError('Tax period must be written as YYYY-MM, for example 2026-04.')
  const tolerance = Math.max(0, Math.min(input.tolerance ?? 1, 100))
  const booksBook = XLSX.read(input.books, { type: 'buffer', cellDates: false })
  const sheetNamed = (book: XLSX.WorkBook, pattern: RegExp) => book.SheetNames.find((name) => pattern.test(name))
  const booksSheet = sheetNamed(booksBook, /book|purchase|register|pr/i) ?? booksBook.SheetNames[0]!
  let twoBSheet: XLSX.WorkSheet | undefined
  if (input.gstr2b) {
    const other = XLSX.read(input.gstr2b, { type: 'buffer' })
    twoBSheet = other.Sheets[sheetNamed(other, /2b|b2b|portal/i) ?? other.SheetNames[0]!]
  } else {
    const name = sheetNamed(booksBook, /2b|b2b|portal/i)
    if (!name || name === booksSheet) throw new GstRecordError('Add a sheet named "GSTR-2B" to the workbook, or upload the GSTR-2B file separately.')
    twoBSheet = booksBook.Sheets[name]
  }
  const books = readRegister(booksBook.Sheets[booksSheet]!)
  const portal = twoBSheet ? readRegister(twoBSheet) : []
  if (!books.length) throw new GstRecordError('No invoice lines were found in the books sheet. It needs columns such as Supplier GSTIN, Invoice No, Invoice Date, Taxable Value and Tax (or IGST/CGST/SGST).')
  if (!portal.length) throw new GstRecordError('No invoice lines were found in the GSTR-2B sheet.')
  const invalid = [...books, ...portal].filter((line) => line.gstin && !/^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(line.gstin))

  const portalByKey = new Map<string, RegisterLine[]>()
  for (const line of portal) portalByKey.set(line.key, [...(portalByKey.get(line.key) ?? []), line])
  const seenBooks = new Set<string>()
  const items: { line: RegisterLine; other: RegisterLine | null; status: string; difference: number; resolution: string }[] = []
  for (const line of books) {
    if (seenBooks.has(line.key)) {
      items.push({ line, other: null, status: 'DUPLICATE', difference: line.tax, resolution: 'Same invoice entered twice in the books: reverse the duplicate credit.' })
      continue
    }
    seenBooks.add(line.key)
    const match = portalByKey.get(line.key)?.shift() ?? null
    if (!match) {
      items.push({ line, other: null, status: 'MISSING_IN_2B', difference: line.tax, resolution: 'Not in GSTR-2B: credit cannot be taken until the supplier reports it (Section 16(2)(aa)). Follow up with the supplier.' })
      continue
    }
    const difference = Math.round((line.tax - match.tax) * 100) / 100
    let status = 'MATCHED'
    let resolution = 'Matched within tolerance.'
    if (line.rate !== null && match.rate !== null && Math.abs(line.rate - match.rate) > 0.01) { status = 'MISMATCH_RATE'; resolution = `Rate differs (books ${line.rate}% vs 2B ${match.rate}%): confirm classification with the supplier.` }
    else if (line.hsn && match.hsn && line.hsn !== match.hsn) { status = 'MISMATCH_HSN'; resolution = `HSN differs (books ${line.hsn} vs 2B ${match.hsn}): ask the supplier to amend.` }
    else if (Math.abs(difference) > tolerance || Math.abs(line.taxable - match.taxable) > tolerance) { status = 'MISMATCH_AMOUNT'; resolution = difference > 0 ? 'Books claim more tax than 2B: restrict credit to the 2B amount or get the supplier to amend.' : '2B shows more tax than the books: check for an unbooked debit note or entry.' }
    items.push({ line, other: match, status, difference, resolution })
  }
  for (const rest of portalByKey.values()) for (const line of rest) {
    items.push({ line, other: null, status: 'MISSING_IN_BOOKS', difference: -line.tax, resolution: 'In GSTR-2B but not in the books: book the invoice or confirm it is not yours.' })
  }

  const count = (status: string) => items.filter((item) => item.status === status).length
  const itcBooks = books.reduce((sum, line) => sum + line.tax, 0)
  const itc2b = portal.reduce((sum, line) => sum + line.tax, 0)
  const jurisdictionCode = await jurisdictionForGstin(actor.userId, str((await rows(sql`select gstin from organization_master_companies where id = ${companyId}`))[0]?.gstin) || null)
  const fileHashes = [input.books, input.gstr2b].filter(Boolean).map((buffer) => sha256(buffer as Buffer).slice(0, 16))
  const run = await rows(sql`
    insert into gst.reconciliation_runs (owner_user_id, company_id, jurisdiction_code, tax_period, primary_source, comparison_source, status, total_invoices, matched_count, mismatch_count,
      missing_in_2b_count, missing_in_books_count, itc_per_books, itc_per_2b, itc_difference, run_at, notes)
    values (${actor.userId}, ${companyId}, ${jurisdictionCode}, ${input.period}, 'BOOKS_PURCHASE_REGISTER', 'GSTR-2B', 'COMPLETED', ${items.length}, ${count('MATCHED')},
      ${count('MISMATCH_AMOUNT') + count('MISMATCH_RATE') + count('MISMATCH_HSN') + count('DUPLICATE')}, ${count('MISSING_IN_2B')}, ${count('MISSING_IN_BOOKS')},
      ${Math.round(itcBooks * 100) / 100}, ${Math.round(itc2b * 100) / 100}, ${Math.round((itcBooks - itc2b) * 100) / 100}, now(),
      ${`Files ${input.fileNames.join(', ')} · SHA-256 ${fileHashes.join(', ')} · rules GST-RECON-1.0 (GSTIN + invoice number, tolerance Rs ${tolerance})`})
    returning id`)
  const runId = str(run[0]?.id)
  for (const item of items) {
    const books = item.status === 'MISSING_IN_BOOKS' ? null : item.line
    const twoB = item.status === 'MISSING_IN_BOOKS' ? item.line : item.other
    await db.execute(sql`
      insert into gst.reconciliation_items (owner_user_id, run_id, supplier_name, supplier_gstin, invoice_number, invoice_date, invoice_value, taxable_value_books, taxable_value_2b,
        tax_books, tax_2b, rate_books, rate_2b, hsn_books, hsn_2b, status, difference, resolution)
      values (${actor.userId}, ${runId}, ${item.line.name || twoB?.name || null}, ${item.line.gstin || null}, ${item.line.invoice || null}, ${item.line.date}, ${item.line.value},
        ${books?.taxable ?? null}, ${twoB?.taxable ?? null}, ${books?.tax ?? 0}, ${twoB ? twoB.tax : null}, ${books?.rate ?? null}, ${twoB?.rate ?? null}, ${books?.hsn ?? null}, ${twoB?.hsn ?? null},
        ${item.status}, ${item.difference}, ${item.resolution})`)
  }
  await auditEvent(actor, 'import', 'reconciliation_run', runId, { period: input.period, lines: items.length, fileHashes }, companyId, jurisdictionCode)
  const result = await reconcileGstr2b({ ownerUserId: actor.userId, companyId, period: input.period })
  return {
    runId,
    period: input.period,
    counts: { books: books.length, gstr2b: portal.length, matched: count('MATCHED'), mismatchAmount: count('MISMATCH_AMOUNT'), mismatchRate: count('MISMATCH_RATE'), mismatchHsn: count('MISMATCH_HSN'), duplicate: count('DUPLICATE'), missingIn2b: count('MISSING_IN_2B'), missingInBooks: count('MISSING_IN_BOOKS') },
    itc: { books: Math.round(itcBooks * 100) / 100, gstr2b: Math.round(itc2b * 100) / 100, difference: Math.round((itcBooks - itc2b) * 100) / 100 },
    warnings: invalid.length ? [`${invalid.length} line(s) have a GSTIN in the wrong format; check them.`] : [],
    result,
  }
}

// =================================================================== search

export type KnowledgeHit = {
  kind: 'provision' | 'document' | 'judgment' | 'passage' | 'org_document'
  id: string
  title: string
  locator: string
  excerpt: string
  authorityLevel: number
  legalEffect: string
  status: string
  score: number
  documentId: string | null
  provisionId: string | null
  caseLawId: string | null
  chunkId: string | null
}

function queryWords(question: string): string[] {
  const stop = new Set(['the', 'and', 'for', 'with', 'what', 'when', 'which', 'under', 'from', 'that', 'this', 'are', 'was', 'how', 'can', 'does', 'did', 'has', 'have', 'into', 'any', 'all', 'gst', 'is', 'of', 'to', 'in', 'on', 'a', 'an', 'be', 'or', 'by', 'it', 'kya', 'hai', 'ka', 'ki', 'ke', 'me', 'mai'])
  return [...new Set(question.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter((word) => word.length > 1 && !stop.has(word)))].slice(0, 12)
}

/**
 * Hybrid retrieval (spec §9.6): exact section lookup, then Postgres full-text
 * over provisions, documents, judgments and published passages, ranked by
 * relevance and authority (primary law above commentary), filtered by the
 * date the question concerns. Unpublished passages are never returned as
 * authority. The organisation's own RAG documents are added, labelled.
 */
export async function searchGstKnowledge(ownerUserId: string, question: string, options: { asOfDate?: string; jurisdictionCode?: string | null; limit?: number; fullText?: boolean } = {}): Promise<KnowledgeHit[]> {
  const words = queryWords(question)
  const limit = Math.min(options.limit ?? 12, 40)
  const asOf = options.asOfDate ?? today()
  const hits: KnowledgeHit[] = []
  const sectionRefs = [...question.matchAll(/(?:section|sec\.?|u\/s)\s*(\d{1,3}[A-Z]?)/gi)].map((match) => `Section ${match[1]!.toUpperCase()}`)
  const tsquery = words.join(' | ')
  const jurisdictionFilter = options.jurisdictionCode && options.jurisdictionCode !== 'IN-CENTRAL'
    ? sql` and jurisdiction_code in (${options.jurisdictionCode}, 'IN-CENTRAL')` : sql``

  if (sectionRefs.length) {
    // The wording in force on the as-of date (spec §4: law as it applied on the transaction date).
    const exact = await rows(sql`select p.id, p.provision_reference, p.heading, p.document_id, d.title, d.authority_level, d.legal_effect, p.source_text_status,
                                        v.operative_text, v.effective_from as version_from, v.change_type
                                 from gst.legal_provisions p join gst.legal_documents d on d.id = p.document_id
                                 left join lateral (select operative_text, effective_from, change_type from gst.provision_versions pv
                                                    where pv.provision_id = p.id and pv.operative_text is not null and pv.effective_from <= ${asOf}::date
                                                    order by pv.effective_from desc, pv.version_number desc limit 1) v on true
                                 where p.owner_user_id = ${ownerUserId} and p.provision_reference = any(${sqlArray(provisionRefs(sectionRefs))}) limit 10`)
    for (const row of exact) {
      const wording = str(row.operative_text)
      const locator = `${str(row.title)}, ${str(row.provision_reference)}${row.version_from ? ` (text in force from ${new Date(String(row.version_from)).toISOString().slice(0, 10)})` : ''}`
      hits.push({ kind: 'provision', id: str(row.id), title: `${str(row.provision_reference)} — ${str(row.heading)}`, locator, excerpt: wording ? wording.slice(0, options.fullText ? 20000 : 1200) : str(row.heading), authorityLevel: num(row.authority_level) || 2, legalEffect: str(row.legal_effect), status: wording ? 'OFFICIAL_TEXT' : str(row.source_text_status), score: 1, documentId: str(row.document_id), provisionId: str(row.id), caseLawId: null, chunkId: null })
    }
  }
  if (words.length) {
    const [provisions, documents, judgments, passages] = await Promise.all([
      rows(sql`select p.id, p.provision_reference, p.heading, p.document_id, d.title, d.authority_level, d.legal_effect, p.source_text_status,
                      ts_rank(to_tsvector('english', coalesce(p.provision_reference, '') || ' ' || coalesce(p.heading, '') || ' ' || coalesce(p.notes, '')), to_tsquery('english', ${tsquery})) as rank
               from gst.legal_provisions p join gst.legal_documents d on d.id = p.document_id
               where p.owner_user_id = ${ownerUserId}
                 and to_tsvector('english', coalesce(p.provision_reference, '') || ' ' || coalesce(p.heading, '') || ' ' || coalesce(p.notes, '')) @@ to_tsquery('english', ${tsquery})
                 and (d.effective_from is null or d.effective_from <= ${asOf}::date)
               order by rank desc limit 15`),
      rows(sql`select id, document_code, title, document_kind, authority_level, legal_effect, summary, reference_number, publication_status,
                      ts_rank(to_tsvector('english', coalesce(title, '') || ' ' || coalesce(summary, '') || ' ' || coalesce(reference_number, '')), to_tsquery('english', ${tsquery})) as rank
               from gst.legal_documents
               where owner_user_id = ${ownerUserId}${jurisdictionFilter}
                 and to_tsvector('english', coalesce(title, '') || ' ' || coalesce(summary, '') || ' ' || coalesce(reference_number, '')) @@ to_tsquery('english', ${tsquery})
                 and (effective_from is null or effective_from <= ${asOf}::date)
               order by rank desc limit 10`),
      rows(sql`select id, citation, case_name, court, judgment_date, headnote, ratio, precedential_value, treatment, verification_status,
                      ts_rank(to_tsvector('english', coalesce(case_name, '') || ' ' || coalesce(headnote, '') || ' ' || coalesce(ratio, '') || ' ' || coalesce(provisions_considered, '')), to_tsquery('english', ${tsquery})) as rank
               from gst.case_law
               where owner_user_id = ${ownerUserId} and verification_status <> 'REJECTED'
                 and to_tsvector('english', coalesce(case_name, '') || ' ' || coalesce(headnote, '') || ' ' || coalesce(ratio, '') || ' ' || coalesce(provisions_considered, '')) @@ to_tsquery('english', ${tsquery})
                 and (judgment_date is null or judgment_date <= ${asOf}::date)
               order by rank desc limit 8`),
      rows(sql`select c.id, c.heading, c.content, c.ordinal, r.title, r.citation, r.legal_document_id, r.authority_level, r.legal_effect, r.publication_status,
                      ts_rank(to_tsvector('english', c.content), to_tsquery('english', ${tsquery})) as rank
               from gst.rag_chunks c join gst.rag_documents r on r.id = c.rag_document_id
               where c.owner_user_id = ${ownerUserId} and r.publication_status = 'PUBLISHED'
                 and to_tsvector('english', c.content) @@ to_tsquery('english', ${tsquery})
                 and (r.as_of_date is null or r.as_of_date <= ${asOf}::date)
                 -- An official text superseded by a later loaded version (still before the as-of date) is not repeated.
                 and not (r.document_class = 'STATUTE_TEXT' and exists (select 1 from gst.rag_documents r2 where r2.legal_document_id = r.legal_document_id
                          and r2.document_class = 'STATUTE_TEXT' and r2.publication_status = 'PUBLISHED' and r2.as_of_date > r.as_of_date and r2.as_of_date <= ${asOf}::date))
               order by rank desc limit 12`),
    ])
    const authorityWeight = (level: number) => 1 + (10 - Math.min(Math.max(level || 9, 1), 10)) / 10
    for (const row of provisions) hits.push({ kind: 'provision', id: str(row.id), title: `${str(row.provision_reference)} — ${str(row.heading)}`, locator: `${str(row.title)}, ${str(row.provision_reference)}`, excerpt: str(row.heading), authorityLevel: num(row.authority_level) || 2, legalEffect: str(row.legal_effect), status: str(row.source_text_status), score: num(row.rank) * authorityWeight(num(row.authority_level)), documentId: str(row.document_id), provisionId: str(row.id), caseLawId: null, chunkId: null })
    for (const row of documents) hits.push({ kind: 'document', id: str(row.id), title: str(row.title), locator: str(row.reference_number) || str(row.document_code), excerpt: str(row.summary).slice(0, 300), authorityLevel: num(row.authority_level), legalEffect: str(row.legal_effect), status: str(row.publication_status), score: num(row.rank) * authorityWeight(num(row.authority_level)), documentId: str(row.id), provisionId: null, caseLawId: null, chunkId: null })
    // Judgments are ranked by court hierarchy and status, not by similarity alone (spec §13.5).
    const courtWeight = (court: string) => /supreme/i.test(court) ? 1.6 : /high court/i.test(court) ? 1.3 : 1
    for (const row of judgments) hits.push({ kind: 'judgment', id: str(row.id), title: `${str(row.case_name)} (${str(row.court)})`, locator: str(row.citation), excerpt: (str(row.ratio) || str(row.headnote)).slice(0, 300), authorityLevel: 5, legalEffect: str(row.precedential_value) || 'BINDING_SUBJECT_TO_HIERARCHY', status: str(row.treatment) || str(row.verification_status), score: num(row.rank) * courtWeight(str(row.court)) * (/reversed|overruled/i.test(str(row.treatment)) ? 0.3 : 1), documentId: null, provisionId: null, caseLawId: str(row.id), chunkId: null })
    for (const row of passages) hits.push({ kind: 'passage', id: str(row.id), title: str(row.title), locator: `${str(row.citation) || 'passage'} · ${str(row.heading) || `chunk ${num(row.ordinal)}`}`, excerpt: str(row.content).slice(0, 400), authorityLevel: num(row.authority_level), legalEffect: str(row.legal_effect), status: str(row.publication_status), score: num(row.rank) * authorityWeight(num(row.authority_level)), documentId: str(row.legal_document_id) || null, provisionId: null, caseLawId: null, chunkId: str(row.id) })
    try {
      const org = await keywordSearch(ownerUserId, question, 4)
      for (const passage of org) hits.push({ kind: 'org_document', id: `${passage.document_id}:${passage.chunk_index}`, title: passage.title, locator: `${passage.original_filename}, passage ${passage.chunk_index + 1} (your organisation's document, not law)`, excerpt: passage.chunk_text.slice(0, 400), authorityLevel: 9, legalEffect: 'PERSUASIVE_ONLY', status: 'ORGANISATION_DOCUMENT', score: passage.similarity * 0.5, documentId: null, provisionId: null, caseLawId: null, chunkId: null })
    } catch { /* the organisation knowledge base is optional */ }
  }
  const seen = new Set<string>()
  return hits
    .sort((a, b) => b.score - a.score || a.authorityLevel - b.authorityLevel)
    .filter((hit) => (seen.has(`${hit.kind}:${hit.id}`) ? false : (seen.add(`${hit.kind}:${hit.id}`), true)))
    .slice(0, limit)
}

// ================================================================ research draft

const CITATION_TYPE: Record<KnowledgeHit['kind'], string> = { provision: 'SECTION', document: 'NOTIFICATION', judgment: 'JUDGMENT', passage: 'PUBLISHED_PASSAGE', org_document: 'ORGANISATION_DOCUMENT' }

export type ResearchDraft = {
  researchId: string
  status: 'draft'
  approvalRequired: true
  reviewStatus: string
  reviewCaseId: string | null
  label: 'AI DRAFT — NOT APPROVED'
  lawAsOf: string
  jurisdiction: string
  risk: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL'
  confidence: { label: 'high' | 'medium' | 'low' | 'undetermined'; reasons: string[] }
  parts: { heading: string; points: string[] }[]
  citations: KnowledgeHit[]
  answer: string
}

function riskOf(question: string, companySpecific: boolean, exposure: number): ResearchDraft['risk'] {
  const q = question.toLowerCase()
  if (/prosecut|arrest|section 132|offence|criminal/.test(q) || exposure >= 50000000) return 'CRITICAL'
  if (/demand|penalt|notice|limitation|appeal|litigation|retrospect|seiz|detent|cancel/.test(q) || exposure >= 1000000) return 'HIGH'
  return companySpecific ? 'MEDIUM' : 'LOW'
}

/**
 * Research without a language model (spec §6.1 private-by-design): the answer
 * is assembled from the deterministic engines and retrieved sources under the
 * ten required headings, stored as a research run with its citations, and —
 * for high or critical risk — routed to professional review.
 */
export async function buildResearchDraft(actor: WorkflowActor, input: { question: string; companyId: string | null; jurisdictionCode: string | null; asOfDate: string; disputedAmount?: number; modelAnswer?: string | null; modelId?: string | null }): Promise<ResearchDraft> {
  const jurisdiction = input.jurisdictionCode || 'IN-CENTRAL'
  const [citations, law, remedy, recon] = await Promise.all([
    searchGstKnowledge(actor.userId, input.question, { asOfDate: input.asOfDate, jurisdictionCode: jurisdiction, limit: 12 }),
    computeLawAsOf({ ownerUserId: actor.userId, asOfDate: input.asOfDate, jurisdictionCode: jurisdiction }),
    researchRemedy({ ownerUserId: actor.userId, companyId: input.companyId, problem: input.question, disputedAmount: input.disputedAmount ?? 0, triggerDate: input.asOfDate }),
    input.companyId ? reconcileGstr2b({ ownerUserId: actor.userId, companyId: input.companyId, period: '' }) : Promise.resolve(null),
  ])
  const companyName = input.companyId ? str((await rows(sql`select legal_name from organization_master_companies where id = ${input.companyId} and owner_user_id = ${actor.userId}`))[0]?.legal_name) : ''
  const primary = citations.filter((hit) => hit.authorityLevel > 0 && hit.authorityLevel <= 4)
  const judgments = citations.filter((hit) => hit.kind === 'judgment')
  const reasons: string[] = []
  if (primary.length) reasons.push(`${primary.length} primary legal source(s) found.`)
  else reasons.push('No primary legal source (Act, rule or notification) matched the question.')
  if (!input.companyId) reasons.push('No company selected: the answer is general, not company-specific.')
  if (law.documents.length === 0) reasons.push(`No instrument in the library has a validity window covering ${input.asOfDate}.`)
  const pendingText = citations.filter((hit) => hit.status === 'PENDING_INGESTION').length
  if (pendingText) reasons.push(`${pendingText} matched provision(s) have no verified official text in the library yet.`)
  const label: ResearchDraft['confidence']['label'] = citations.length === 0 ? 'undetermined' : primary.length >= 2 && !pendingText ? 'medium' : 'low'
  const risk = riskOf(input.question, Boolean(input.companyId), input.disputedAmount ?? 0)

  const parts: ResearchDraft['parts'] = [
    { heading: RESEARCH_ANSWER_PARTS[0], points: [
      `Question: ${input.question}`,
      `Company: ${companyName || 'none selected'} · Jurisdiction: ${jurisdiction} · Law as of: ${input.asOfDate}.`,
      'Facts are taken only from the question and the records in this system; anything not recorded is an assumption to be confirmed.',
    ] },
    { heading: RESEARCH_ANSWER_PARTS[1], points: [
      `${law.documents.length} instrument(s) in force on ${input.asOfDate}; ${law.provisionsInForce} provision(s) applicable.`,
      ...law.documents.slice(0, 6).map((doc) => `${doc.title} (${doc.kind.replaceAll('_', ' ').toLowerCase()}, level ${doc.authorityLevel}${doc.effectiveFrom ? `, from ${doc.effectiveFrom}` : ''})`),
      ...law.warnings,
    ] },
    { heading: RESEARCH_ANSWER_PARTS[2], points: citations.length
      ? citations.filter((hit) => hit.kind !== 'org_document').slice(0, 6).map((hit) => `${hit.title} — ${hit.excerpt || hit.locator}${hit.status === 'PENDING_INGESTION' ? ' (official text not yet verified in the library)' : ''}`)
      : ['Not evidenced: no provision, document or judgment in the library matched the question. A research gap is recorded; index the relevant instrument to answer it.'] },
    { heading: RESEARCH_ANSWER_PARTS[3], points: recon
      ? [`${recon.totals.lines} reconciliation line(s): books tax ${recon.totals.bookTax}, GSTR-2B tax ${recon.totals.gstr2bTax}, difference ${recon.totals.difference}.`, ...recon.summary.slice(0, 5).map((s) => `${s.status.replaceAll('_', ' ').toLowerCase()}: ${s.count}`)]
      : ['Not evidenced: select a company to include its GSTR-2B reconciliation.'] },
    { heading: RESEARCH_ANSWER_PARTS[4], points: remedy.matched
      ? [`${remedy.matched.problem}: ${remedy.matched.response} (forum: ${remedy.matched.forum.replaceAll('_', ' ').toLowerCase()}; ${remedy.matched.provisions.join(', ')}).`, ...remedy.limitation.slice(0, 3).map((item) => `${item.provision}: deadline ${item.deadline} (${item.status.replaceAll('_', ' ').toLowerCase()}).`)]
      : [`No remedy in the catalogue matched. Known problem types: ${REMEDY_CATALOGUE.slice(0, 6).map((item) => item.problem).join('; ')}…`] },
    { heading: RESEARCH_ANSWER_PARTS[5], points: remedy.evidenceGaps.length ? remedy.evidenceGaps : ['Returns for the period, books of account, invoices and correspondence relevant to the issue.'] },
    { heading: RESEARCH_ANSWER_PARTS[6], points: [
      `Risk level: ${risk}.`,
      'Counterargument: the department may read the provision differently or rely on facts not recorded here; both positions must be weighed by the professional.',
      ...(primary.length === 0 ? ['Without a primary source the conclusion cannot be relied on.'] : []),
    ] },
    { heading: RESEARCH_ANSWER_PARTS[7], points: judgments.length ? judgments.map((hit) => `${hit.title}, ${hit.locator} — ${hit.status || 'treatment not verified'}`) : ['Not evidenced: no judgment in the library matched.'] },
    { heading: RESEARCH_ANSWER_PARTS[8], points: [risk === 'HIGH' || risk === 'CRITICAL' ? `Professional review required before use (${risk.toLowerCase()} risk); a review case has been opened.` : 'AI draft — not approved. Have it reviewed before relying on it.'] },
    { heading: RESEARCH_ANSWER_PARTS[9], points: citations.length ? citations.map((hit, index) => `[${index + 1}] ${hit.locator}${hit.kind === 'org_document' ? '' : ` (authority level ${hit.authorityLevel})`}`) : ['None.'] },
  ]
  const answer = input.modelAnswer?.trim() || parts.map((part) => `## ${part.heading}\n${part.points.map((point) => `- ${point}`).join('\n')}`).join('\n\n')

  const run = await rows(sql`
    insert into gst.research_runs (owner_user_id, company_id, jurisdiction_code, question, as_of_date, status, answer, answer_parts, retrieved_chunks, citations_count, confidence, unresolved_conflicts, model_id, correlation_id, started_at, completed_at, review_status)
    values (${actor.userId}, ${input.companyId}, ${jurisdiction}, ${input.question}, ${input.asOfDate}, 'COMPLETED', ${answer}, ${JSON.stringify(parts)}::jsonb, ${citations.length}, ${citations.length},
            ${label === 'medium' ? 0.6 : label === 'low' ? 0.35 : 0}, ${JSON.stringify(reasons)}::jsonb, ${input.modelId ?? 'deterministic-engines'}, ${newCorrelationId('research')}, now(), now(), 'PENDING')
    returning id`)
  const researchId = str(run[0]?.id)
  let ordinal = 0
  for (const hit of citations) {
    ordinal += 1
    await db.execute(sql`
      insert into gst.research_citations (owner_user_id, run_id, ordinal, citation_type, citation_text, document_id, provision_id, case_law_id, chunk_id, authority_level, legal_effect, relevance, verified)
      values (${actor.userId}, ${researchId}, ${ordinal}, ${CITATION_TYPE[hit.kind]}, ${`${hit.title} — ${hit.locator}`.slice(0, 1000)}, ${hit.documentId}, ${hit.provisionId}, ${hit.caseLawId}, ${hit.chunkId},
              ${hit.authorityLevel || null}, ${hit.legalEffect || null}, ${Math.round(hit.score * 1000) / 1000}, ${hit.status === 'PUBLISHED' || hit.status === 'VERIFIED_AGAINST_OFFICIAL_SOURCE'})`)
  }
  let reviewCaseId: string | null = null
  if (risk === 'HIGH' || risk === 'CRITICAL') {
    reviewCaseId = await openReviewCase(actor, { reviewType: 'RESEARCH_DRAFT', title: `Research: ${input.question.slice(0, 120)}`, subjectTable: 'gst.research_runs', subjectId: researchId, jurisdictionCode: jurisdiction, companyId: input.companyId, priority: risk })
    await db.execute(sql`update gst.research_runs set review_status = 'IN_REVIEW', status = 'REVIEW_PENDING' where id = ${researchId}`)
  }
  return { researchId, status: 'draft', approvalRequired: true, reviewStatus: reviewCaseId ? 'IN_REVIEW' : 'PENDING', reviewCaseId, label: 'AI DRAFT — NOT APPROVED', lawAsOf: input.asOfDate, jurisdiction, risk, confidence: { label, reasons }, parts, citations, answer }
}

// ================================================================== audit runs

/**
 * Runs the 100-dimension audit and stores it as an audit run with one finding
 * per dimension that is not clear (spec §14 / Prompt 9: findings and a
 * resolution workflow). "No issue" and "Not evaluated" dimensions are counted
 * but not raised as findings.
 */
export async function persistAuditRun(actor: WorkflowActor, input: { companyId: string | null; profile?: string }) {
  if (input.companyId) await assertCompany(actor.userId, input.companyId)
  const result = await runAuditDimensions({ ownerUserId: actor.userId, companyId: input.companyId, profile: input.profile })
  const raised = result.dimensions.filter((item) => !['No issue', 'Not evaluated', 'Observation'].includes(item.status))
  const high = raised.filter((item) => ['HIGH', 'CRITICAL'].includes(item.severity)).length
  const run = await rows(sql`
    insert into gst.audit_runs (owner_user_id, company_id, jurisdiction_code, audit_profile, scope, status, checks_run, findings_open, findings_high, started_at, completed_at, notes)
    values (${actor.userId}, ${input.companyId}, null, ${result.profile}, ${input.companyId ? 'COMPANY' : 'ALL_COMPANIES'}, 'COMPLETED', ${result.dimensions.length}, ${raised.length}, ${high}, now(), now(),
            ${`Overall risk ${result.overallRisk}. Run by ${actor.userName}.`})
    returning id`)
  const runId = str(run[0]?.id)
  for (const item of raised) {
    await db.execute(sql`
      insert into gst.audit_findings (owner_user_id, run_id, dimension_group, dimension, check_key, check_label, severity, status, provision, observation, evidence, recommendation, confidence)
      values (${actor.userId}, ${runId}, ${item.group}, ${item.dimension}, ${`${item.group}:${item.dimension}`.toUpperCase().replace(/[^A-Z0-9:]+/g, '_')}, ${`${item.group} — ${item.dimension}`},
              ${['INFO', 'LOW', 'MEDIUM', 'HIGH', 'CRITICAL'].includes(item.severity) ? item.severity : 'MEDIUM'}, 'OPEN', ${item.provision}, ${item.finding}, ${JSON.stringify(item.evidence ? [item.evidence] : [])}::jsonb,
              ${item.status === 'Missing evidence' || item.status === 'Insufficient evidence' ? 'Record the missing evidence for this dimension.' : 'Review with a professional and record the resolution.'}, null)`)
  }
  await auditEvent(actor, 'run', 'audit_run', runId, { profile: result.profile, findings: raised.length }, input.companyId)
  return { runId, findings: raised.length, high, result }
}
