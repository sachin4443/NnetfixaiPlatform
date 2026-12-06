import 'server-only'
import { sql } from 'drizzle-orm'
import { db } from '@/lib/db/index'
import { MCP_TOOLS } from './constants'
import { GstRecordError, newCorrelationId } from './crud'
import {
  analyseItc,
  analyseNotice,
  calculateTax,
  computeJurisdictionCoverage,
  computeKnowledgeGraph,
  computeLawAsOf,
  computeUpdateQueue,
  loadEngineConfig,
  reconcileGstr2b,
  researchRemedy,
  resolveRate,
  sqlArray,
} from './engines'
import { buildResearchDraft, openReviewCase, persistAuditRun, searchGstKnowledge, sha256, type WorkflowActor } from './workflows'

/**
 * The private GST MCP server (spec §11). Tools run with the actor and tenant
 * taken from the verified session; a company named in the arguments is used
 * only after it is checked against the organisation master. Every call is
 * logged with an arguments hash and a correlation ID. Guarded tools
 * (publish, file, pay, post) are listed but never executed.
 */

export const MCP_PROTOCOL_VERSION = '2025-06-18'
export const MCP_SCHEMA_VERSION = '1.0.0'

type JsonSchema = { type: 'object'; properties: Record<string, Record<string, unknown>>; required?: string[]; additionalProperties: false }

const s = (description: string, extra: Record<string, unknown> = {}) => ({ type: 'string', description, ...extra })
const n = (description: string) => ({ type: 'number', description })
const date = (description: string) => ({ type: 'string', format: 'date', description })

const SCHEMAS: Record<string, JsonSchema> = {
  'gst.search_law': { type: 'object', properties: { query: s('Words or a section, e.g. "Section 16 input tax credit"'), as_of_date: date('Law as of this date'), jurisdiction_code: s('e.g. IN-CENTRAL, IN-TN') }, required: ['query'], additionalProperties: false },
  'gst.get_provision': { type: 'object', properties: { provision_reference: s('e.g. Section 16') }, required: ['provision_reference'], additionalProperties: false },
  'gst.get_law_as_of': { type: 'object', properties: { provision_reference: s('e.g. Section 16'), as_of_date: date('Date the law is needed for'), jurisdiction_code: s('e.g. IN-CENTRAL') }, required: ['provision_reference', 'as_of_date', 'jurisdiction_code'], additionalProperties: false },
  'gst.search_notifications': { type: 'object', properties: { query: s('Number or words') }, required: ['query'], additionalProperties: false },
  'gst.search_circulars': { type: 'object', properties: { query: s('Number or words') }, required: ['query'], additionalProperties: false },
  'gst.search_judgments': { type: 'object', properties: { query: s('Case name, issue or section') }, required: ['query'], additionalProperties: false },
  'gst.get_jurisdiction_coverage': { type: 'object', properties: {}, additionalProperties: false },
  'gst.resolve_rate': { type: 'object', properties: { code: s('HSN or SAC code'), code_type: s('HSN or SAC'), supply_type: s('INTRA_STATE, INTER_STATE, …'), supply_date: date('Date of supply'), jurisdiction_code: s('Jurisdiction') }, required: ['code'], additionalProperties: false },
  'gst.calculate_tax': { type: 'object', properties: { code: s('HSN or SAC code'), taxable_value: n('Taxable value in rupees'), supply_type: s('INTRA_STATE or INTER_STATE'), supply_date: date('Date of supply'), reverse_charge: { type: 'boolean' } }, required: ['code', 'taxable_value'], additionalProperties: false },
  'gst.analyse_itc': { type: 'object', properties: { invoice_value: n('Invoice value'), tax_amount: n('Tax on the invoice'), invoice_date: date('Invoice date'), supplier_gstin: s('Supplier GSTIN'), payment_made: { type: 'boolean' } }, required: ['invoice_value', 'tax_amount', 'invoice_date'], additionalProperties: false },
  'gst.reconcile_gstr2b': { type: 'object', properties: { company_id: s('Company (checked against your organisation)'), period: s('YYYY-MM') }, required: ['company_id'], additionalProperties: false },
  'gst.analyse_notice': { type: 'object', properties: { notice_type: s('e.g. DEMAND_S73'), sections: { type: 'array', items: { type: 'string' } }, tax_amount: n('Tax demanded'), penalty_amount: n('Penalty'), interest_amount: n('Interest'), notice_date: date('Notice date'), relevant_date: date('Relevant date') }, additionalProperties: false },
  'gst.research_remedy': { type: 'object', properties: { problem: s('The problem, e.g. "GST demand notice"'), disputed_amount: n('Amount in dispute'), trigger_date: date('Date of order or notice') }, required: ['problem'], additionalProperties: false },
  'gst.compare_legal_versions': { type: 'object', properties: { document_code: s('Document code, e.g. CGST-ACT-2017') }, required: ['document_code'], additionalProperties: false },
  'gst.search_rag': { type: 'object', properties: { query: s('Question'), as_of_date: date('Law as of'), limit: n('Most results (1-20)') }, required: ['query'], additionalProperties: false },
  'gst.get_graph_context': { type: 'object', properties: { entity_key: s('Knowledge entity key'), depth: n('1-3') }, additionalProperties: false },
  'gst.check_updates': { type: 'object', properties: {}, additionalProperties: false },
  'gst.create_research_draft': { type: 'object', properties: { question: s('Research question'), as_of_date: date('Law as of'), company_id: s('Company (optional)') }, required: ['question'], additionalProperties: false },
  'gst.submit_for_review': { type: 'object', properties: { research_id: s('Research run id') }, required: ['research_id'], additionalProperties: false },
  'gst.get_review_status': { type: 'object', properties: { review_case_id: s('Review case id') }, required: ['review_case_id'], additionalProperties: false },
  'gst.run_audit_checks': { type: 'object', properties: { company_id: s('Company (optional)'), profile: s('Audit profile') }, additionalProperties: false },
  'gst.get_audit_findings': { type: 'object', properties: { status: s('OPEN, RESOLVED, …') }, additionalProperties: false },
}

export function listMcpTools() {
  return MCP_TOOLS.map((tool) => ({
    name: tool.name,
    description: `${tool.purpose}. Side effect: ${tool.sideEffect}.${tool.guarded ? ' GUARDED: not executable through MCP.' : ''}`,
    inputSchema: SCHEMAS[tool.name] ?? { type: 'object', properties: {}, additionalProperties: false },
    annotations: { readOnlyHint: tool.sideEffect.startsWith('Read') || tool.sideEffect === 'Calculation' || tool.sideEffect === 'Analysis', guarded: tool.guarded, schemaVersion: MCP_SCHEMA_VERSION },
  }))
}

type Args = Record<string, unknown>
const text = (args: Args, key: string) => (typeof args[key] === 'string' ? String(args[key]).trim() : '')
const number = (args: Args, key: string) => (Number.isFinite(Number(args[key])) ? Number(args[key]) : 0)

function validate(name: string, args: Args) {
  const schema = SCHEMAS[name]
  if (!schema) return
  for (const key of Object.keys(args)) if (!(key in schema.properties)) throw new GstRecordError(`Unknown argument "${key}" for ${name}`)
  for (const key of schema.required ?? []) if (args[key] === undefined || args[key] === '') throw new GstRecordError(`"${key}" is required for ${name}`)
  for (const [key, spec] of Object.entries(schema.properties)) {
    if (args[key] === undefined) continue
    if (spec.format === 'date' && !/^\d{4}-\d{2}-\d{2}$/.test(String(args[key]))) throw new GstRecordError(`"${key}" must be a date (YYYY-MM-DD)`)
  }
}

async function ownedCompany(ownerUserId: string, companyId: string) {
  if (!companyId) return null
  const found = await db.execute(sql`select id from organization_master_companies where id = ${companyId} and owner_user_id = ${ownerUserId} limit 1`)
  if (!found.rows[0]) throw new GstRecordError('That company is not in your organisation', 403)
  return companyId
}

async function run(name: string, args: Args, actor: WorkflowActor): Promise<unknown> {
  const owner = actor.userId
  switch (name) {
    case 'gst.search_law':
      return (await searchGstKnowledge(owner, text(args, 'query'), { asOfDate: text(args, 'as_of_date') || undefined, jurisdictionCode: text(args, 'jurisdiction_code') || null, limit: 15 }))
        .filter((hit) => hit.kind === 'provision' || hit.kind === 'document' || hit.kind === 'passage')
    case 'gst.get_provision': {
      const reference = text(args, 'provision_reference')
      const provision = await db.execute(sql`select p.id, p.provision_reference, p.heading, p.chapter, p.source_text_status, p.jurisdiction_code, d.title as document, d.document_code
                                              from gst.legal_provisions p join gst.legal_documents d on d.id = p.document_id
                                              where p.owner_user_id = ${owner} and (lower(p.provision_reference) = lower(${reference}) or lower(p.provision_reference) = lower(${`CGST Act, 2017 — ${reference.replace(/\s*\(.*$/, '')}`})) limit 5`)
      const ids = (provision.rows as { id: string }[]).map((row) => row.id)
      const versions = ids.length ? await db.execute(sql`select provision_id, version_number, effective_from, effective_to, verification_status, change_summary from gst.provision_versions where provision_id = any(${sqlArray(ids, 'uuid')}) order by effective_from desc`) : { rows: [] }
      return { provisions: provision.rows, versions: versions.rows }
    }
    case 'gst.get_law_as_of': {
      const law = await computeLawAsOf({ ownerUserId: owner, asOfDate: text(args, 'as_of_date'), jurisdictionCode: text(args, 'jurisdiction_code') })
      const reference = text(args, 'provision_reference').toLowerCase()
      return { asOfDate: law.asOfDate, jurisdictionCode: law.jurisdictionCode, provisions: law.provisions.filter((item) => item.reference.toLowerCase() === reference || item.reference.toLowerCase() === `cgst act, 2017 — ${reference.replace(/\s*\(.*$/, '')}`), warnings: law.warnings }
    }
    case 'gst.search_notifications':
    case 'gst.search_circulars': {
      const kind = name === 'gst.search_notifications' ? 'NOTIFICATION' : 'CIRCULAR'
      const q = `%${text(args, 'query')}%`
      const found = await db.execute(sql`select id, document_code, title, reference_number, effective_from, publication_status, verification_status, legal_effect
                                          from gst.legal_documents where owner_user_id = ${owner} and document_kind = ${kind}
                                          and (title ilike ${q} or coalesce(reference_number, '') ilike ${q} or document_code ilike ${q}) order by effective_from desc nulls last limit 25`)
      return found.rows
    }
    case 'gst.search_judgments':
      return (await searchGstKnowledge(owner, text(args, 'query'), { limit: 15 })).filter((hit) => hit.kind === 'judgment')
    case 'gst.get_jurisdiction_coverage':
      return computeJurisdictionCoverage({ ownerUserId: owner })
    case 'gst.resolve_rate':
      return resolveRate({ ownerUserId: owner, code: text(args, 'code'), codeType: text(args, 'code_type') || undefined, supplyType: text(args, 'supply_type') || undefined, supplyDate: text(args, 'supply_date') || undefined, jurisdictionCode: text(args, 'jurisdiction_code') || undefined })
    case 'gst.calculate_tax':
      return calculateTax({ ownerUserId: owner, code: text(args, 'code'), taxableValue: number(args, 'taxable_value'), supplyType: text(args, 'supply_type') || undefined, supplyDate: text(args, 'supply_date') || undefined, reverseCharge: args.reverse_charge === true })
    case 'gst.analyse_itc':
      return analyseItc({ ownerUserId: owner, invoiceValue: number(args, 'invoice_value'), taxAmount: number(args, 'tax_amount'), invoiceDate: text(args, 'invoice_date'), supplierGstin: text(args, 'supplier_gstin') || undefined, paymentMadeToSupplier: typeof args.payment_made === 'boolean' ? args.payment_made : undefined })
    case 'gst.reconcile_gstr2b':
      return reconcileGstr2b({ ownerUserId: owner, companyId: await ownedCompany(owner, text(args, 'company_id')), period: text(args, 'period') || undefined })
    case 'gst.analyse_notice':
      return analyseNotice({ ownerUserId: owner, companyId: null, noticeType: text(args, 'notice_type') || undefined, sectionsCited: Array.isArray(args.sections) ? args.sections.map(String) : [], taxAmount: number(args, 'tax_amount'), penaltyAmount: number(args, 'penalty_amount'), interestAmount: number(args, 'interest_amount'), noticeDate: text(args, 'notice_date') || undefined, relevantDate: text(args, 'relevant_date') || undefined })
    case 'gst.research_remedy':
      return researchRemedy({ ownerUserId: owner, companyId: null, problem: text(args, 'problem'), disputedAmount: number(args, 'disputed_amount'), triggerDate: text(args, 'trigger_date') || undefined })
    case 'gst.compare_legal_versions': {
      const found = await db.execute(sql`select d.document_code, d.title, v.version_number, v.version_label, v.effective_from, v.effective_to, v.change_summary, v.verification_status, v.publication_status, v.content_hash
                                          from gst.legal_documents d join gst.legal_document_versions v on v.document_id = d.id
                                          where d.owner_user_id = ${owner} and d.document_code = ${text(args, 'document_code')} order by v.version_number`)
      return { versions: found.rows, note: found.rows.length ? 'Each version keeps its own validity window; earlier wording is never overwritten.' : 'No versions are recorded for this document.' }
    }
    case 'gst.search_rag':
      return searchGstKnowledge(owner, text(args, 'query'), { asOfDate: text(args, 'as_of_date') || undefined, limit: Math.min(Math.max(number(args, 'limit') || 10, 1), 20) })
    case 'gst.get_graph_context':
      return computeKnowledgeGraph({ ownerUserId: owner, entityKey: text(args, 'entity_key') || undefined, depth: Math.min(Math.max(number(args, 'depth') || 2, 1), 3) })
    case 'gst.check_updates':
      return computeUpdateQueue({ ownerUserId: owner })
    case 'gst.create_research_draft':
      return buildResearchDraft(actor, { question: text(args, 'question'), companyId: await ownedCompany(owner, text(args, 'company_id')), jurisdictionCode: null, asOfDate: text(args, 'as_of_date') || new Date().toISOString().slice(0, 10) })
    case 'gst.submit_for_review': {
      const found = await db.execute(sql`select id, question, company_id, jurisdiction_code from gst.research_runs where id = ${text(args, 'research_id')} and owner_user_id = ${owner} limit 1`)
      const row = found.rows[0] as Record<string, string> | undefined
      if (!row) throw new GstRecordError('Research run not found', 404)
      const reviewCaseId = await openReviewCase(actor, { reviewType: 'RESEARCH_DRAFT', title: `Research: ${String(row.question).slice(0, 120)}`, subjectTable: 'gst.research_runs', subjectId: row.id!, jurisdictionCode: row.jurisdiction_code, companyId: row.company_id || null, priority: 'MEDIUM' })
      await db.execute(sql`update gst.research_runs set review_status = 'IN_REVIEW', status = 'REVIEW_PENDING' where id = ${row.id}`)
      return { reviewCaseId, status: 'PENDING' }
    }
    case 'gst.get_review_status': {
      const found = await db.execute(sql`select id, review_type, title, status, priority, decision, decision_notes, requested_at, decided_at from gst.review_cases where id = ${text(args, 'review_case_id')} and owner_user_id = ${owner} limit 1`)
      if (!found.rows[0]) throw new GstRecordError('Review case not found', 404)
      const reviews = await db.execute(sql`select r.decision, r.comments, r.reviewed_at, e.display_name from gst.expert_reviews r join gst.expert_profiles e on e.id = r.expert_id where r.review_case_id = ${text(args, 'review_case_id')} order by r.reviewed_at`)
      return { reviewCase: found.rows[0], reviews: reviews.rows }
    }
    case 'gst.run_audit_checks': {
      const result = await persistAuditRun(actor, { companyId: await ownedCompany(owner, text(args, 'company_id')), profile: text(args, 'profile') || undefined })
      return { runId: result.runId, findings: result.findings, high: result.high, overallRisk: result.result.overallRisk }
    }
    case 'gst.get_audit_findings': {
      const status = text(args, 'status')
      const found = await db.execute(sql`select f.id, f.check_label, f.severity, f.status, f.provision, f.observation, f.recommendation, r.audit_profile, r.company_id
                                          from gst.audit_findings f join gst.audit_runs r on r.id = f.run_id
                                          where f.owner_user_id = ${owner} ${status ? sql`and f.status = ${status}` : sql``} order by f.created_at desc limit 100`)
      return found.rows
    }
    default:
      throw new GstRecordError(`Unknown tool ${name}`, 404)
  }
}

/** Executes one tool call and writes the invocation log (spec §11.1). */
export async function callMcpTool(actor: WorkflowActor, name: string, rawArgs: unknown, companyId: string | null = null) {
  const tool = MCP_TOOLS.find((item) => item.name === name)
  const args = (rawArgs && typeof rawArgs === 'object' && !Array.isArray(rawArgs) ? rawArgs : {}) as Args
  const correlationId = newCorrelationId('mcp')
  const started = Date.now()
  const config = await loadEngineConfig(actor.userId)
  let status = 'SUCCESS'
  let error: string | null = null
  try {
    if (!tool) throw new GstRecordError(`Unknown tool ${name}`, 404)
    if (tool.guarded) {
      status = 'DENIED'
      throw new GstRecordError(`${name} is a guarded tool (${tool.sideEffect}). It needs a separate approval gate, user confirmation and dual control and is not executable through MCP.`, 403)
    }
    validate(name, args)
    const result = await run(name, args, actor)
    return { correlationId, result }
  } catch (caught) {
    if (status === 'SUCCESS') status = 'FAILURE'
    error = caught instanceof Error ? caught.message : 'Tool failed'
    throw caught
  } finally {
    const summary = Object.entries(args).map(([key, value]) => `${key}=${typeof value === 'string' ? value.slice(0, 40) : JSON.stringify(value)?.slice(0, 40)}`).join('; ').slice(0, 300)
    await db.execute(sql`
      insert into gst.mcp_tool_invocations (owner_user_id, tool_name, actor, company_id, jurisdiction_code, arguments_hash, arguments_summary, result_status, side_effect, guarded, dual_control_applied, correlation_id, latency_ms, error)
      values (${actor.userId}, ${name.slice(0, 80)}, ${actor.userName}, ${companyId}, ${typeof args.jurisdiction_code === 'string' ? args.jurisdiction_code : null}, ${sha256(JSON.stringify(args))},
              ${summary}, ${status}, ${tool?.sideEffect ?? null}, ${tool?.guarded ?? false}, ${Boolean(tool?.guarded && config.mcpGuardedDualControl)}, ${correlationId}, ${Date.now() - started}, ${error})`).catch(() => undefined)
  }
}
