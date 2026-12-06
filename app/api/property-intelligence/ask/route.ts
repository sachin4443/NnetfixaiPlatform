import { apiAuthError } from '@/lib/require-api-user'
import { generateText } from 'ai'
import { chatModel, chatModelLabel } from '@/lib/ai/provider'
import { NextResponse, type NextRequest } from 'next/server'
import { crudContext, resolvePropertyActor } from '@/lib/property-intelligence/api-context'
import { ensurePropertyIntelligenceSchema } from '@/lib/property-intelligence/ddl'
import { buildTimeline, detectContradictions, documentCoverage, extentReconciliation, verificationChecklist } from '@/lib/property-intelligence/engines'
import { loadPropertyContext, text } from '@/lib/property-intelligence/property-context'
import { withTenant } from '@/lib/db/tenant-context'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

const MODEL = 'openai/gpt-6.1-sol'

const DISCLAIMER =
  'This is an AI preliminary assessment based only on the records stored in this system. It is not a certified legal opinion, and it does not replace verification by an advocate, surveyor, valuation professional or the issuing government authority.'

const INSTRUCTIONS = `You are the Property Intelligence assistant inside a real-estate due-diligence system.

Rules you must follow in every answer:
1. Answer only from the EVIDENCE PACK supplied. Never invent a document, survey number, owner name, date, extent, approval number, court order or government record.
2. When the evidence pack does not contain what the question needs, say exactly which record is missing and what must be obtained to answer. Do not speculate.
3. Cite the specific record behind each statement (table and field, or the document type and number).
4. Distinguish clearly between: a confirmed defect, a potential defect, missing evidence, a data mismatch between independent records, and an unverified statement.
5. A revenue record such as a patta, chitta or adangal is not proof of title. Say so whenever the question treats one as title evidence.
6. Where two reasonable interpretations exist, present both with the evidence for each instead of choosing silently.
7. Never state that a title is clear, marketable or free of encumbrance. You may only report what the records show and what remains unverified.
8. End every answer with the required disclaimer line, verbatim.
9. Be concise and structured. Use short headings and bullet points. No preamble.`

type EvidencePack = { sections: string[]; facts: number }

function buildEvidencePack(snapshot: Awaited<ReturnType<typeof loadPropertyContext>>): EvidencePack {
  const property = snapshot.property
  const sections: string[] = []

  sections.push(
    `PROPERTY: ${text(property?.property_name)} (${text(property?.property_code)}), category ${text(property?.property_category)}, type ${text(property?.property_type)}, ownership ${text(property?.ownership_type)}. Address ${text(property?.address_line1)}, ${text(property?.city)} ${text(property?.pin_code)}. Revenue: village ${text(property?.revenue_village)}, taluk ${text(property?.taluk)}, district ${text(property?.district)}, state ${text(property?.state)}. Extent ${text(property?.extent_value)} ${text(property?.extent_unit)} (${text(property?.extent_acres)} acres). Classification ${text(property?.classification)}, land use ${text(property?.current_land_use)}. Physical status ${text(property?.physical_status)}, possession ${text(property?.physical_possession)}. Boundaries N/S/E/W: ${text(property?.boundary_north)} | ${text(property?.boundary_south)} | ${text(property?.boundary_east)} | ${text(property?.boundary_west)}. Road access ${text(property?.road_access)} (${text(property?.road_width_feet)} ft).`,
  )

  const timeline = buildTimeline(snapshot)
  sections.push(
    timeline.length === 0
      ? 'OWNERSHIP AND EVENT TIMELINE: no dated event is recorded.'
      : `OWNERSHIP AND EVENT TIMELINE (most recent first):\n${timeline.slice(0, 25).map((event) => `- ${event.date} [${event.category}] ${event.title} — ${event.detail} (source: ${event.source})`).join('\n')}`,
  )

  const contradictions = detectContradictions(snapshot)
  sections.push(
    contradictions.length === 0
      ? 'CONTRADICTION MATRIX: no contradiction detected among the records held. Absence of a contradiction is not proof of consistency; it only means the records held do not disagree.'
      : `CONTRADICTION MATRIX (independent records that disagree):\n${contradictions.map((item) => `- [${item.severity}] ${item.left} vs ${item.right}: ${item.detail}`).join('\n')}`,
  )

  const reconciliation = extentReconciliation(snapshot)
  sections.push(
    reconciliation.length === 0
      ? 'EXTENT RECONCILIATION: no survey or parcel record to reconcile.'
      : `EXTENT RECONCILIATION (tolerance ${reconciliation[0]?.tolerancePercent}%):\n${reconciliation.map((row) => `- ${row.label}: government ${row.governmentExtent ?? 'not recorded'}, deed ${row.deedExtent ?? 'not recorded'}, possession ${row.possessionExtent ?? 'not recorded'}, variance ${row.variancePercent === null ? 'cannot compute' : `${row.variancePercent}%`}, within tolerance ${row.withinTolerance === null ? 'unknown' : row.withinTolerance ? 'yes' : 'no'}`).join('\n')}`,
  )

  const checklist = verificationChecklist(snapshot)
  sections.push(
    `GOVERNMENT VERIFICATION CHECKLIST:\n${checklist.map((item) => `- ${item.label}: ${item.status} / ${item.result}${item.dateChecked ? ` on ${item.dateChecked}` : ''}${item.referenceNumber ? ` (ref ${item.referenceNumber})` : ''}${item.mismatchDetail ? ` — mismatch: ${item.mismatchDetail}` : ''}`).join('\n')}`,
  )

  const coverage = documentCoverage(snapshot)
  sections.push(
    `DOCUMENT COVERAGE BY CATEGORY:\n${coverage.map((group) => `- ${group.label}: ${group.heldCount}/${group.totalCount} types held${group.types.filter((type) => !type.held).length > 0 ? `; missing: ${group.types.filter((type) => !type.held).map((type) => type.type).join(', ')}` : ''}`).join('\n')}`,
  )

  if (snapshot.dimensionFindings.length > 0) {
    sections.push(
      `100-DIMENSION ANALYSIS (latest run):\n${snapshot.dimensionFindings.slice(0, 60).map((row) => `- ${text(row.dimension_code)} ${text(row.dimension_label)} [${text(row.dimension_group)}]: ${text(row.status)} (score ${text(row.score)}) — ${text(row.finding)}${text(row.missing_evidence) ? ` Missing: ${text(row.missing_evidence)}` : ''}`).join('\n')}`,
    )
  } else {
    sections.push('100-DIMENSION ANALYSIS: not yet run for this property.')
  }

  if (snapshot.complianceFindings.length > 0) {
    sections.push(
      `COMPLIANCE EVALUATION (latest run):\n${snapshot.complianceFindings.slice(0, 60).map((row) => `- ${text(row.rule_code)} ${text(row.rule_name)} [${text(row.authority_key)} / ${text(row.legal_provision)}]: ${text(row.result)} (${text(row.severity)}) — expected ${text(row.expected_value)}, actual ${text(row.actual_value)}${text(row.variance) ? `, variance ${text(row.variance)}` : ''}`).join('\n')}`,
    )
  } else {
    sections.push('COMPLIANCE EVALUATION: not yet run for this property.')
  }

  if (snapshot.riskAssessments.length > 0) {
    const latest = snapshot.riskAssessments[0]
    sections.push(
      `RISK ASSESSMENT: overall ${text(latest.overall_risk_level)}; title risk ${text(latest.title_risk)}; document completeness ${text(latest.document_completeness_percent)}%; approval status ${text(latest.approval_status)}; regulatory verification ${text(latest.regulatory_verification)}; confirmed defects ${text(latest.confirmed_defects)}, potential defects ${text(latest.potential_defects)}, missing evidence ${text(latest.missing_evidence)}, data mismatches ${text(latest.data_mismatches)}.`,
    )
  }

  if (snapshot.cases.length > 0 || snapshot.claims.length > 0) {
    sections.push(
      `LITIGATION AND CLAIMS:\n${[
        ...snapshot.cases.map((row) => `- Case ${text(row.case_number)} (${text(row.case_type)}) at ${text(row.court_name)} — status ${text(row.case_status)}, filed ${text(row.filed_on)}, next hearing ${text(row.next_hearing_date)}`),
        ...snapshot.claims.map((row) => `- Claim by ${text(row.claimant_name)} (${text(row.claim_type)}) — ${text(row.status)}, ${text(row.claim_date)}`),
      ].join('\n')}`,
    )
  }

  if (snapshot.charges.length > 0) {
    sections.push(
      `MORTGAGES AND CHARGES:\n${snapshot.charges.map((row) => `- ${text(row.charge_type)} with ${text(row.lender_name)}: principal ${text(row.principal_amount)}, outstanding ${text(row.outstanding_amount)}, status ${text(row.status)}${text(row.discharge_document_number) ? `, discharge ${text(row.discharge_document_number)}` : ''}`).join('\n')}`,
    )
  }

  if (snapshot.specialChecks.length > 0) {
    sections.push(
      `SPECIAL STATUTORY CHECKS:\n${snapshot.specialChecks.map((row) => `- ${text(row.check_label)}: ${text(row.status)}${text(row.finding) ? ` — ${text(row.finding)}` : ''}${text(row.reference_number) ? ` (ref ${text(row.reference_number)})` : ''}`).join('\n')}`,
    )
  }

  return { sections, facts: sections.length }
}

/**
 * Evidence-grounded assistant. The model receives only the deterministic
 * evidence pack built from stored records, so it cannot be prompted into
 * asserting facts the system does not hold.
 */
async function handlePOST(request: NextRequest) {
  const actor = await resolvePropertyActor(request)
  if (!actor) return apiAuthError(request)
  await ensurePropertyIntelligenceSchema()

  const body = (await request.json().catch(() => null)) as { question?: unknown; propertyId?: unknown } | null
  const question = String(body?.question ?? '').trim().slice(0, 2000)
  if (question.length < 3) return NextResponse.json({ error: 'Ask a question about this property' }, { status: 400 })

  const searchParams = request.nextUrl.searchParams
  const context = crudContext(actor, searchParams)
  const propertyId = typeof body?.propertyId === 'string' && /^[0-9a-f-]{36}$/i.test(body.propertyId)
    ? body.propertyId
    : context.propertyId

  if (!propertyId) {
    return NextResponse.json({
      answer: 'Select a property first. The assistant answers only from the records stored for a specific property, so it needs to know which one you are asking about.',
      disclaimer: DISCLAIMER,
      model: MODEL,
      evidenceSections: 0,
    })
  }

  const snapshot = await loadPropertyContext(propertyId, actor.userId)
  if (!snapshot.property) return NextResponse.json({ error: 'Property not found' }, { status: 404 })

  const pack = buildEvidencePack(snapshot)

  try {
    const { text: answer } = await generateText({
      model: chatModel(MODEL),
      instructions: INSTRUCTIONS,
      prompt: `EVIDENCE PACK\n${pack.sections.join('\n\n')}\n\nQUESTION\n${question}\n\nDISCLAIMER (append verbatim at the end)\n${DISCLAIMER}`,
    })

    return NextResponse.json({
      answer,
      disclaimer: DISCLAIMER,
      model: chatModelLabel(MODEL),
      evidenceSections: pack.facts,
      propertyId,
    })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'The assistant could not answer'
    return NextResponse.json({ error: message }, { status: 502 })
  }
}

// Each request runs in its own organisation context (see lib/db/tenant-context.ts).
export const POST = withTenant(handlePOST)
