import { apiAuthError } from '@/lib/require-api-user'
import { generateText } from 'ai'
import { NextResponse, type NextRequest } from 'next/server'
import { crudContext, engineActor, resolveGstActor } from '@/lib/gst-intelligence/api-context'
import { ensureGstSchema } from '@/lib/gst-intelligence/ddl'
import {
  RESEARCH_STRUCTURE,
  analyseItc,
  computeAuthorityHierarchy,
  computeCommandInsights,
  computeLawAsOf,
  computeMultiAgentReasoning,
  reconcileGstr2b,
  researchRemedy,
  runAuditDimensions,
} from '@/lib/gst-intelligence/engines'
import { RESEARCH_ANSWER_PARTS } from '@/lib/gst-intelligence/constants'
import { withTenant } from '@/lib/db/tenant-context'
import { buildResearchDraft } from '@/lib/gst-intelligence/workflows'
import { chatAvailable as aiConfigured, chatModel, chatModelLabel } from '@/lib/ai/provider'

export const dynamic = 'force-dynamic'
export const maxDuration = 120

const MODEL = 'openai/gpt-6.1-sol'

const DISCLAIMER =
  'This is an AI preliminary assessment built only from the GST records and statutory library stored in this system. It is not a certified legal opinion, and it does not replace review by a chartered accountant, tax advocate or the jurisdictional GST authority.'

const INSTRUCTIONS = `You are the GST Legal Research assistant inside a statutory tax-intelligence system.

Rules you must follow in every answer:
1. Answer only from the EVIDENCE PACK supplied. Never invent a section number, notification number, circular, judgment, citation, date, rate, HSN or SAC code, GSTIN, amount or authority.
2. When the evidence pack does not contain what the question needs, say exactly which record is missing and what must be obtained or indexed to answer. Do not speculate and do not fill the gap from general knowledge.
3. Cite the specific record behind each statement: the provision, document, notification, judgment or table and field the evidence pack names.
4. State the law as it applied on the transaction date the evidence pack resolves, not as it applies today. If the pack shows the wording changed, say which version governs and why.
5. Distinguish clearly between: a confirmed defect, a potential defect, missing evidence, a data mismatch between independent records, an unverified provision, and a matter requiring professional review.
6. Where two reasonable interpretations exist, present both with the authority for each instead of choosing silently.
7. Never state that a position is safe, settled, exempt or compliant. Report only what the records show and what remains unverified.
8. Never compute a statutory number yourself. Use only the amounts, rates, interest, late fee, limitation and pre-deposit figures the evidence pack already contains, and quote them as computed.
9. Structure the answer under exactly these ten headings, in this order, and write "Not evidenced" under any heading the pack cannot support: ${RESEARCH_ANSWER_PARTS.join('; ')}.
10. End every answer with the required disclaimer line, verbatim.
11. Be concise. Use short bullet points under each heading. No preamble and no closing summary.`

/** Maximum evidence lines sent to the model, so a large library cannot blow the context. */
const MAX_LINES = 900

/**
 * Flattens a deterministic engine result into `path: value` evidence lines.
 *
 * The model receives only what the engines actually computed from the caller's
 * own rows, so it cannot be prompted into asserting a statutory fact the system
 * does not hold.
 */
function flatten(value: unknown, prefix: string, out: string[], depth = 0): void {
  if (out.length >= MAX_LINES || depth > 6) return

  if (value === null || value === undefined) {
    out.push(`${prefix}: not recorded`)
    return
  }
  if (typeof value === 'boolean') {
    out.push(`${prefix}: ${value ? 'yes' : 'no'}`)
    return
  }
  if (typeof value === 'number' || typeof value === 'string') {
    const text = String(value).trim()
    if (text === '') return
    out.push(`${prefix}: ${text.length > 600 ? `${text.slice(0, 600)}…` : text}`)
    return
  }
  if (Array.isArray(value)) {
    if (value.length === 0) {
      out.push(`${prefix}: none recorded`)
      return
    }
    out.push(`${prefix}: ${value.length} record${value.length === 1 ? '' : 's'}`)
    value.slice(0, 40).forEach((item, index) => flatten(item, `${prefix}[${index}]`, out, depth + 1))
    if (value.length > 40) out.push(`${prefix}: ${value.length - 40} further record(s) not shown`)
    return
  }
  if (typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>)
    if (entries.length === 0) {
      out.push(`${prefix}: empty`)
      return
    }
    for (const [key, item] of entries) flatten(item, prefix ? `${prefix}.${key}` : key, out, depth + 1)
  }
}

function section(title: string, value: unknown): string[] {
  const lines: string[] = []
  flatten(value, '', lines)
  return [`### ${title}`, ...lines.slice(0, MAX_LINES)]
}

type Body = {
  question?: unknown
  transactionDate?: unknown
  asOfDate?: unknown
  problem?: unknown
  disputedAmount?: unknown
  includeAudit?: unknown
  includeMultiAgent?: unknown
  invoiceValue?: unknown
  taxAmount?: unknown
  invoiceDate?: unknown
  supplierGstin?: unknown
  paymentMadeToSupplier?: unknown
}

function optionalString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim().slice(0, 400) : undefined
}

/**
 * Evidence-grounded GST research.
 *
 * The route first runs the deterministic engines — the bitemporal law-as-of
 * walk, the authority hierarchy, the remedy catalogue, ITC eligibility,
 * GSTR-2B reconciliation and, on request, the 100-dimension audit and the
 * multi-agent reasoning pass — then hands only that computed evidence to the
 * model. Every statutory number in the answer therefore originates in an engine,
 * never in the model.
 */
async function handlePOST(request: NextRequest) {
  const actor = await resolveGstActor(request)
  if (!actor) return apiAuthError(request)

  await ensureGstSchema()

  const body = ((await request.json().catch(() => null)) ?? {}) as Body
  const question = String(body.question ?? '').trim().slice(0, 2000)
  if (question.length < 3) {
    return NextResponse.json({ error: 'Ask a GST question of at least three characters' }, { status: 400 })
  }

  const searchParams = request.nextUrl.searchParams
  const scope = crudContext(actor, searchParams)
  const context = { companyId: scope.companyId ?? null, jurisdictionCode: scope.jurisdictionCode ?? null }
  const engine = engineActor(actor, context.companyId)

  const asOfDate = optionalString(body.asOfDate) ?? optionalString(body.transactionDate) ?? new Date().toISOString().slice(0, 10)
  const problem = optionalString(body.problem) ?? question
  const disputedAmount = Number(body.disputedAmount ?? 0) || 0

  const sections: string[] = []
  const enginesRun: string[] = []
  const engineErrors: string[] = []

  async function run(label: string, task: () => Promise<unknown>) {
    try {
      const result = await task()
      sections.push(...section(label, result))
      enginesRun.push(label)
    } catch (error) {
      engineErrors.push(`${label}: ${error instanceof Error ? error.message : 'could not complete'}`)
    }
  }

  await Promise.all([
    run('COMMAND INSIGHTS (live counts across the caller\'s own records)', () => computeCommandInsights(engine)),
    run(`LAW AS OF ${asOfDate} (bitemporal wording in force on that date)`, () =>
      computeLawAsOf({ ownerUserId: actor.userId, asOfDate, jurisdictionCode: context.jurisdictionCode ?? undefined })),
    run('AUTHORITY HIERARCHY (which source outranks which)', () => computeAuthorityHierarchy({ ownerUserId: actor.userId })),
    run('REMEDY RESEARCH (procedural and legal remedies for the stated problem)', () =>
      researchRemedy({
        ownerUserId: actor.userId,
        companyId: context.companyId,
        problem,
        disputedAmount,
        triggerDate: optionalString(body.transactionDate),
      })),
    run('GSTR-2B RECONCILIATION (books against the portal statement)', () =>
      reconcileGstr2b({ ownerUserId: actor.userId, companyId: context.companyId })),
  ])

  // ITC eligibility is a per-invoice computation, so it only runs when the
  // caller supplies the invoice facts the engine requires.
  const invoiceValue = Number(body.invoiceValue ?? 0) || 0
  const taxAmount = Number(body.taxAmount ?? 0) || 0
  if (invoiceValue > 0 && taxAmount > 0) {
    await run('ITC ELIGIBILITY (conditions, evidence and reversal for the stated invoice)', () =>
      analyseItc({
        ownerUserId: actor.userId,
        invoiceValue,
        taxAmount,
        invoiceDate: optionalString(body.invoiceDate) ?? asOfDate,
        supplierGstin: optionalString(body.supplierGstin),
        paymentMadeToSupplier: body.paymentMadeToSupplier === true ? true : undefined,
      }))
  }

  if (body.includeAudit !== false) {
    await run('100-DIMENSION AUDIT (latest deterministic findings)', () =>
      runAuditDimensions({ ownerUserId: actor.userId, companyId: context.companyId }))
  }
  if (body.includeMultiAgent === true) {
    await run('MULTI-AGENT REASONING (independent agent conclusions and disagreement)', () =>
      computeMultiAgentReasoning({ ownerUserId: actor.userId, companyId: context.companyId, issue: question }))
  }

  if (engineErrors.length > 0) {
    sections.push('### ENGINES THAT COULD NOT COMPLETE', ...engineErrors.map((line) => `- ${line}`))
  }

  const evidence = sections.join('\n')
  const evidenceLines = evidence.split('\n').length

  // A language model is used only when one is configured; otherwise (the
  // private default) the answer is assembled from the engines and sources.
  let modelAnswer: string | null = null
  let modelId: string | null = null
  if (aiConfigured()) {
    try {
      const { text } = await generateText({
        model: chatModel(MODEL),
        instructions: INSTRUCTIONS,
        prompt: `SCOPE\nCompany: ${context.companyId ?? 'all companies in the workspace'}\nJurisdiction: ${context.jurisdictionCode ?? 'all jurisdictions'}\nLaw resolved as of: ${asOfDate}\n\nEVIDENCE PACK (${evidenceLines} lines, produced by deterministic engines over the caller's own records)\n${evidence}\n\nQUESTION\n${question}\n\nDISCLAIMER (append verbatim at the end)\n${DISCLAIMER}`,
      })
      modelAnswer = text
      modelId = chatModelLabel(MODEL)
    } catch (error) {
      engineErrors.push(`Language model unavailable, answer built from the engines: ${error instanceof Error ? error.message.slice(0, 120) : 'error'}`)
    }
  }

  try {
    const draft = await buildResearchDraft(actor, {
      question,
      companyId: context.companyId,
      jurisdictionCode: context.jurisdictionCode,
      asOfDate,
      disputedAmount,
      modelAnswer,
      modelId,
    })
    return NextResponse.json({
      ...draft,
      answer: draft.answer,
      disclaimer: DISCLAIMER,
      model: modelId ?? 'deterministic-engines (no language model)',
      asOfDate,
      enginesRun,
      engineErrors,
      evidenceLines,
      structure: RESEARCH_STRUCTURE,
      answerParts: [...RESEARCH_ANSWER_PARTS],
    })
  } catch (error) {
    console.error('GST research failed:', error instanceof Error ? error.message : error)
    return NextResponse.json({ error: 'The research run could not be completed' }, { status: 500 })
  }
}

async function handleGET() {
  return NextResponse.json({ structure: RESEARCH_STRUCTURE, answerParts: [...RESEARCH_ANSWER_PARTS], model: MODEL, disclaimer: DISCLAIMER })
}

// Each request runs in its own organisation context (see lib/db/tenant-context.ts).
export const POST = withTenant(handlePOST)
export const GET = withTenant(handleGET)
