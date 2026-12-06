import 'server-only'
import { sql, type SQL } from 'drizzle-orm'
import { db } from '@/lib/db/index'
import { extractDocumentText } from '@/lib/documents/extract-text'
import { put } from '@/lib/storage'
import { GstRecordError } from './crud'
import { auditEvent, sha256, type WorkflowActor } from './workflows'

/**
 * Filing evidence register. Returns are filed and tax is paid by a person on
 * the GST portal (spec: the engine never files returns or makes payments).
 * This register keeps the proof: the ARN, the acknowledgement or filed-return
 * PDF, the payment challan (CPIN / CIN). An uploaded acknowledgement is read
 * and the ARN in it is compared with the ARN entered.
 */

type Row = Record<string, unknown>
const rows = async (statement: SQL): Promise<Row[]> => (await db.execute(statement)).rows as Row[]
const str = (value: unknown) => (value === null || value === undefined ? '' : String(value))

export const EVIDENCE_TYPES = ['RETURN_ACKNOWLEDGEMENT', 'FILED_RETURN_COPY', 'PAYMENT_CHALLAN', 'OTHER'] as const
export const RETURN_FORMS = ['GSTR-1', 'GSTR-1A', 'GSTR-3B', 'GSTR-4', 'CMP-08', 'GSTR-5', 'GSTR-6', 'GSTR-7', 'GSTR-8', 'GSTR-9', 'GSTR-9C', 'GSTR-10', 'ITC-04'] as const

/** GST ARN: AA + 2-digit state code + MMYY + 7 characters + check character (15 in all). */
export const ARN_PATTERN = /\bAA\d{2}(0[1-9]|1[0-2])\d{2}[0-9A-Z]{7}\b/
const CIN_PATTERN = /^[A-Z0-9]{17}$/
const CPIN_PATTERN = /^\d{14}$/
const PERIOD_PATTERN = /^(\d{4}-(0[1-9]|1[0-2])|\d{4}-\d{2}|FY\s?\d{4}-\d{2})$/
const MAX_FILE = 10 * 1024 * 1024

export type EvidenceInput = {
  companyId: string; evidenceType: string; form?: string | null; taxPeriod?: string | null; arn?: string | null
  challanCin?: string | null; cpin?: string | null; amount?: string | null; filedOn?: string | null; filedBy?: string | null; notes?: string | null
  file?: { name: string; bytes: Buffer } | null
}

export async function recordFilingEvidence(actor: WorkflowActor, input: EvidenceInput) {
  if (!/^[0-9a-f-]{36}$/i.test(input.companyId)) throw new GstRecordError('Choose the company.')
  const [company] = await rows(sql`select id, legal_name from organization_master_companies where id = ${input.companyId} limit 1`)
  if (!company) throw new GstRecordError('Company not found.', 404)
  if (!(EVIDENCE_TYPES as readonly string[]).includes(input.evidenceType)) throw new GstRecordError('Choose what this evidence is.')
  const isReturn = input.evidenceType !== 'PAYMENT_CHALLAN' && input.evidenceType !== 'OTHER'
  const arn = input.arn?.trim().toUpperCase() || null
  const form = input.form?.trim() || null
  const period = input.taxPeriod?.trim() || null
  if (isReturn) {
    if (!form || !(RETURN_FORMS as readonly string[]).includes(form)) throw new GstRecordError('Choose the return form.')
    if (!period || !PERIOD_PATTERN.test(period)) throw new GstRecordError('Enter the tax period as YYYY-MM (or FY 2024-25 for annual returns).')
    if (!arn || !ARN_PATTERN.test(arn) || arn.length !== 15) throw new GstRecordError('Enter the 15-character ARN shown on the GST portal (e.g. AA070424123456X).')
  }
  const cin = input.challanCin?.trim().toUpperCase() || null
  const cpin = input.cpin?.trim() || null
  if (input.evidenceType === 'PAYMENT_CHALLAN') {
    if (!cpin && !cin) throw new GstRecordError('Enter the CPIN (14 digits) or the CIN (17 characters) of the challan.')
    if (cpin && !CPIN_PATTERN.test(cpin)) throw new GstRecordError('The CPIN has 14 digits.')
    if (cin && !CIN_PATTERN.test(cin)) throw new GstRecordError('The CIN has 17 letters and digits.')
  }
  const amount = input.amount?.trim() ? Number(input.amount) : null
  if (amount !== null && (!Number.isFinite(amount) || amount < 0)) throw new GstRecordError('The amount must be a positive number.')
  if (input.filedOn && !/^\d{4}-\d{2}-\d{2}$/.test(input.filedOn)) throw new GstRecordError('The filing date must be a date.')
  if (input.filedOn && input.filedOn > new Date().toISOString().slice(0, 10)) throw new GstRecordError('The filing date cannot be in the future.')

  // The file: stored privately with its SHA-256; an acknowledgement is read for its ARN.
  let stored: { path: string; hash: string; bytes: number; name: string } | null = null
  let textArn: string | null = null
  if (input.file) {
    if (!/\.(pdf|png|jpe?g)$/i.test(input.file.name)) throw new GstRecordError('Upload the acknowledgement, return or challan as PDF or image.')
    if (!input.file.bytes.length || input.file.bytes.length > MAX_FILE) throw new GstRecordError('The file must be between 1 byte and 10 MB.')
    if (/\.pdf$/i.test(input.file.name) && input.file.bytes.subarray(0, 5).toString('latin1') !== '%PDF-') throw new GstRecordError('This is not a valid PDF file.')
    const hash = sha256(input.file.bytes)
    const [same] = await rows(sql`select id from gst.filing_evidence where owner_user_id = ${actor.userId} and file_sha256 = ${hash} limit 1`)
    if (same) throw new GstRecordError('This exact file is already in the register.', 409)
    const result = await put(`gst-filings/${actor.userId}/${input.companyId}/${input.file.name.replace(/[^\w.-]+/g, '_')}`, input.file.bytes, { access: 'private', addRandomSuffix: true })
    stored = { path: result.pathname, hash, bytes: input.file.bytes.length, name: input.file.name.slice(0, 200) }
    try {
      const read = await extractDocumentText(input.file.name, input.file.bytes)
      textArn = read.text.toUpperCase().replace(/\s+/g, '').match(/AA\d{2}(0[1-9]|1[0-2])\d{2}[0-9A-Z]{7}/)?.[0] ?? null
    } catch { textArn = null }
  }
  const arnMatches = arn && textArn ? arn === textArn : null

  // Link to (or create) the return row and mark it filed.
  let returnId: string | null = null
  if (isReturn) {
    const [existing] = await rows(sql`select id, due_date from gst.returns_filed where owner_user_id = ${actor.userId} and company_id = ${input.companyId} and form = ${form} and tax_period = ${period} limit 1`)
    const late = Boolean(existing?.due_date && input.filedOn && input.filedOn > new Date(String(existing.due_date)).toISOString().slice(0, 10))
    if (existing) {
      returnId = str(existing.id)
      await db.execute(sql`update gst.returns_filed set acknowledgement_number = ${arn}, filed_on = coalesce(${input.filedOn || null}::date, filed_on),
                           status = ${late ? 'FILED_LATE' : 'FILED'}, updated_at = now() where id = ${returnId}`)
    } else {
      const [registration] = await rows(sql`select id, jurisdiction_code from gst.gst_registrations where owner_user_id = ${actor.userId} and company_id = ${input.companyId} limit 1`)
      const [created] = await rows(sql`insert into gst.returns_filed (owner_user_id, company_id, registration_id, jurisdiction_code, form, tax_period, filed_on, acknowledgement_number, status,
                                       outward_taxable, outward_zero_rated, outward_exempt, inward_reverse_charge, itc_claimed, itc_reversed, tax_payable, tax_paid_cash, tax_paid_credit, interest_paid, late_fee_paid,
                                       is_nil_return, filing_frequency, notes)
                                       values (${actor.userId}, ${input.companyId}, ${str(registration?.id) || null}, ${str(registration?.jurisdiction_code) || 'IN-CENTRAL'}, ${form}, ${period}, ${input.filedOn || null}, ${arn}, 'FILED',
                                               0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, false, ${form === 'GSTR-9' || form === 'GSTR-9C' ? 'ANNUAL' : 'MONTHLY'}, 'Created from filing evidence; enter the return figures.')
                                       returning id`)
      returnId = str(created!.id)
    }
  }

  const [evidence] = await rows(sql`
    insert into gst.filing_evidence (owner_user_id, company_id, return_filed_id, evidence_type, form, tax_period, arn, challan_cin, cpin, amount, filed_on,
                                     file_name, file_path, file_sha256, file_bytes, text_arn, arn_matches, filed_by, recorded_by, notes)
    values (${actor.userId}, ${input.companyId}, ${returnId}, ${input.evidenceType}, ${form}, ${period}, ${arn}, ${cin}, ${cpin}, ${amount}, ${input.filedOn || null},
            ${stored?.name ?? null}, ${stored?.path ?? null}, ${stored?.hash ?? null}, ${stored?.bytes ?? null}, ${textArn}, ${arnMatches}, ${input.filedBy?.trim().slice(0, 120) || null}, ${actor.userName}, ${input.notes?.trim().slice(0, 1000) || null})
    returning id`)
  const id = str(evidence!.id)
  await auditEvent(actor, 'record_filing_evidence', 'filing_evidence', id, { type: input.evidenceType, form, period, arn, cin, cpin, fileSha256: stored?.hash ?? null, arnMatches }, input.companyId, null)
  return { id, returnFiledId: returnId, arnInDocument: textArn, arnMatches }
}

export async function listFilingEvidence(ownerUserId: string, companyId: string | null) {
  return rows(sql`select e.id, e.company_id, c.legal_name as company, e.evidence_type, e.form, e.tax_period, e.arn, e.challan_cin, e.cpin, e.amount, e.filed_on, e.file_name,
                         e.file_sha256, e.text_arn, e.arn_matches, e.filed_by, e.recorded_by, e.created_at, r.status as return_status
                  from gst.filing_evidence e left join organization_master_companies c on c.id = e.company_id
                  left join gst.returns_filed r on r.id = e.return_filed_id
                  where e.owner_user_id = ${ownerUserId} ${companyId ? sql`and e.company_id = ${companyId}` : sql``}
                  order by e.created_at desc limit 200`)
}

export async function evidenceFile(ownerUserId: string, id: string) {
  const [row] = await rows(sql`select file_name, file_path from gst.filing_evidence where id = ${id} and owner_user_id = ${ownerUserId} limit 1`)
  return row?.file_path ? { name: str(row.file_name), path: str(row.file_path) } : null
}
