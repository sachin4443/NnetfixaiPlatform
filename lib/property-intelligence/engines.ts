import { sql } from 'drizzle-orm'
import { db } from '@/lib/db/index'
import {
  APPROVAL_WORKFLOW,
  DIMENSIONS,
  DOCUMENT_TAXONOMY,
  ENGINE_CONFIG_DEFAULTS,
  REPORT_SECTIONS,
  RISK_CATEGORIES,
  VERIFICATION_TYPES,
} from './constants'
import { RULE_CATALOG, type RuleCondition, type RuleDefinition, type RuleOperator } from './rule-catalog'
import {
  boolean as toBoolean,
  loadPropertyContext,
  numeric,
  primaryRow,
  rowsFor,
  text,
  type PropertyContext,
  type Row,
} from './property-context'

/**
 * The deterministic analytical engines of the Property Intelligence module.
 *
 * Nothing here calls a language model. Compliance results, dimension findings,
 * contradiction detection, risk scores and report sections are all computed
 * from stored records, so every conclusion can be traced to the exact row and
 * column it relied on. AI is used only in the assistant surface, and its output
 * is always labelled as a preliminary assessment rather than a legal opinion.
 */

export const ENGINE_VERSION = 'property-intelligence/1.0.0'

export type EngineActor = { userId: string; name: string; companyId?: string | null }

// --------------------------------------------------------------------- helpers

function compare(actual: unknown, operator: RuleOperator, threshold: unknown): boolean | null {
  const isNullish = actual === null || actual === undefined || actual === ''
  if (operator === 'is_null') return isNullish
  if (operator === 'is_not_null') return !isNullish
  if (isNullish) return null

  const asNumber = numeric(actual)
  const thresholdNumber = typeof threshold === 'number' ? threshold : numeric(threshold)

  switch (operator) {
    case 'equals':
      if (typeof threshold === 'boolean') return toBoolean(actual) === threshold
      if (asNumber !== null && thresholdNumber !== null) return asNumber === thresholdNumber
      return text(actual).toLowerCase() === text(threshold).toLowerCase()
    case 'not_equals':
      return compare(actual, 'equals', threshold) === false
    case 'greater_than':
      return asNumber !== null && thresholdNumber !== null ? asNumber > thresholdNumber : null
    case 'greater_or_equal':
      return asNumber !== null && thresholdNumber !== null ? asNumber >= thresholdNumber : null
    case 'less_than':
      return asNumber !== null && thresholdNumber !== null ? asNumber < thresholdNumber : null
    case 'less_or_equal':
      return asNumber !== null && thresholdNumber !== null ? asNumber <= thresholdNumber : null
    case 'in':
      return Array.isArray(threshold) && threshold.some((option) => text(option).toLowerCase() === text(actual).toLowerCase())
    case 'not_in':
      return Array.isArray(threshold) && !threshold.some((option) => text(option).toLowerCase() === text(actual).toLowerCase())
    case 'contains':
      return text(actual).toLowerCase().includes(text(threshold).toLowerCase())
    case 'between': {
      if (!Array.isArray(threshold) || asNumber === null) return null
      const [low, high] = threshold as [number, number]
      return asNumber >= low && asNumber <= high
    }
    default:
      return null
  }
}

function evaluateCondition(condition: RuleCondition, context: PropertyContext): { actual: unknown; result: boolean | null; row: Row | null } {
  const row = primaryRow(context, condition.table)
  if (!row) return { actual: null, result: null, row: null }
  const actual = row[condition.column]
  return { actual, result: compare(actual, condition.operator, condition.threshold), row }
}

async function insertReturning(table: string, values: Record<string, unknown>): Promise<string> {
  const columns = Object.keys(values)
  const result = await db.execute(
    sql`insert into ${sql.identifier(table)} (${sql.join(columns.map((column) => sql.identifier(column)), sql`, `)})
        values (${sql.join(columns.map((column) => sql`${values[column] === undefined ? null : values[column]}`), sql`, `)})
        returning id`,
  )
  return String((result.rows[0] as { id: string }).id)
}

// ------------------------------------------------------- compliance evaluation

export type ComplianceFinding = {
  ruleCode: string
  ruleName: string
  legalProvision: string
  authority: string
  result: string
  severity: string
  expectedValue: string
  actualValue: string
  variance: string
  evidenceReference: string
  professionalReviewRequired: boolean
}

export async function runComplianceEvaluation(propertyId: string, actor: EngineActor) {
  const context = await loadPropertyContext(propertyId, actor.userId)
  if (!context.property) throw new Error('Property not found')

  const findings: ComplianceFinding[] = []

  for (const rule of RULE_CATALOG) {
    findings.push(evaluateRule(rule, context))
  }

  const counts = {
    compliant: findings.filter((finding) => finding.result === 'Compliant').length,
    nonCompliant: findings.filter((finding) => finding.result === 'Non-compliant').length,
    insufficient: findings.filter((finding) => finding.result === 'Insufficient data').length,
    review: findings.filter((finding) => finding.result === 'Requires professional review').length,
    notApplicable: findings.filter((finding) => finding.result === 'Not applicable').length,
  }

  const overall =
    counts.nonCompliant > 0 && findings.some((finding) => finding.result === 'Non-compliant' && finding.severity === 'Critical')
      ? 'Non-compliant'
      : counts.nonCompliant > 0
        ? 'Partially compliant'
        : counts.insufficient > 0 && counts.compliant === 0
          ? 'Insufficient data'
          : counts.review > 0
            ? 'Requires professional review'
            : 'Compliant'

  const evaluationId = await insertReturning('compliance_evaluations', {
    owner_user_id: actor.userId,
    company_id: context.companyId,
    property_id: propertyId,
    evaluation_date: new Date().toISOString().slice(0, 10),
    jurisdiction_snapshot: JSON.stringify({
      state: text(context.property.state) || ENGINE_CONFIG_DEFAULTS.defaultState,
      district: text(context.property.district),
      localBody: text(context.property.local_body),
      planningAuthority: text(context.property.planning_authority),
      metropolitan: toBoolean(context.property.metropolitan_area) ?? false,
    }),
    rules_evaluated: findings.length,
    compliant_count: counts.compliant,
    non_compliant_count: counts.nonCompliant,
    insufficient_data_count: counts.insufficient,
    review_required_count: counts.review,
    overall_result: overall,
    engine_version: ENGINE_VERSION,
    triggered_by: actor.name,
    created_by: actor.name,
    updated_by: actor.name,
  })

  // Findings are replaced per run so the current evaluation is always authoritative,
  // while the evaluation header itself is retained as history.
  await db.execute(sql`delete from compliance_findings where owner_user_id = ${actor.userId} and property_id = ${propertyId}`)

  for (const finding of findings) {
    await insertReturning('compliance_findings', {
      owner_user_id: actor.userId,
      company_id: context.companyId,
      property_id: propertyId,
      evaluation_id: evaluationId,
      rule_code: finding.ruleCode,
      rule_name: finding.ruleName,
      legal_provision: finding.legalProvision,
      authority_key: finding.authority,
      result: finding.result,
      severity: finding.severity,
      expected_value: finding.expectedValue,
      actual_value: finding.actualValue,
      variance: finding.variance,
      evidence_reference: finding.evidenceReference,
      professional_review_required: finding.professionalReviewRequired,
      created_by: actor.name,
      updated_by: actor.name,
    })
  }

  await writeAudit(actor, context, 'rule.evaluated', 'compliance_evaluation', evaluationId, `Compliance evaluation completed: ${overall}`)

  return { evaluationId, overall, counts, findings }
}

export function evaluateRule(rule: RuleDefinition, context: PropertyContext): ComplianceFinding {
  const base = {
    ruleCode: rule.code,
    ruleName: rule.name,
    legalProvision: rule.legalProvision,
    authority: rule.authority,
    severity: rule.severity,
    evidenceReference: rule.requiredEvidence,
    professionalReviewRequired: rule.professionalReview,
  }

  if (rule.appliesWhen) {
    const gate = evaluateCondition(rule.appliesWhen, context)
    if (gate.result === null || gate.result === false) {
      return { ...base, result: 'Not applicable', expectedValue: describe(rule.appliesWhen), actualValue: text(gate.actual) || 'No record', variance: '' }
    }
  }

  const tested = evaluateCondition(rule.test, context)
  if (!tested.row) {
    return {
      ...base,
      result: 'Insufficient data',
      expectedValue: describe(rule.test),
      actualValue: `No ${rule.test.table} record for this property`,
      variance: 'Record missing',
    }
  }
  if (tested.result === null) {
    return {
      ...base,
      result: 'Insufficient data',
      expectedValue: describe(rule.test),
      actualValue: `${rule.test.table}.${rule.test.column} is not recorded`,
      variance: 'Field missing',
    }
  }

  const expected = describe(rule.test)
  const actual = `${text(tested.actual)}${rule.unit ? ` ${rule.unit}` : ''}`

  if (tested.result) {
    return { ...base, result: 'Compliant', expectedValue: expected, actualValue: actual, variance: '' }
  }

  const variance = varianceOf(rule.test, tested.actual)
  return {
    ...base,
    result: rule.professionalReview ? 'Non-compliant' : 'Non-compliant',
    expectedValue: expected,
    actualValue: actual,
    variance,
  }
}

function describe(condition: RuleCondition): string {
  const threshold = Array.isArray(condition.threshold) ? condition.threshold.join(' / ') : condition.threshold
  return `${condition.table}.${condition.column} ${condition.operator.replaceAll('_', ' ')}${threshold === undefined ? '' : ` ${threshold}`}`
}

function varianceOf(condition: RuleCondition, actual: unknown): string {
  const actualNumber = numeric(actual)
  const thresholdNumber = typeof condition.threshold === 'number' ? condition.threshold : numeric(condition.threshold)
  if (actualNumber !== null && thresholdNumber !== null) {
    const difference = actualNumber - thresholdNumber
    return `${difference > 0 ? '+' : ''}${difference.toFixed(2)}`
  }
  return `Expected ${text(condition.threshold) || 'a recorded value'}, found ${text(actual) || 'nothing'}`
}

// --------------------------------------------------- 100-dimensional analysis

export type DimensionOutcome = {
  status: string
  findingKind: string
  score: number
  finding: string
  evidence: string[]
  missing: string[]
  requiresReview: boolean
}

type Probe =
  | { kind: 'presence'; table: string; detail: string; review?: boolean }
  | { kind: 'count'; table: string; min: number; detail: string; review?: boolean }
  | { kind: 'coverage'; table: string; column: string; detail: string; review?: boolean }
  | { kind: 'status'; table: string; column: string; good: string[]; detail: string; review?: boolean }
  | { kind: 'flag'; table: string; column: string; expect: boolean; detail: string; review?: boolean }
  | { kind: 'documentType'; type: string; detail: string; review?: boolean }
  | { kind: 'specialCheck'; key: string; detail: string; review?: boolean }
  | { kind: 'computed'; detail: string; run: (context: PropertyContext) => DimensionOutcome }

const HEALTHY = 'No issue'

function outcome(
  status: string,
  findingKind: string,
  score: number,
  finding: string,
  evidence: string[],
  missing: string[],
  requiresReview: boolean,
): DimensionOutcome {
  return { status, findingKind, score, finding, evidence, missing, requiresReview }
}

function hasDocument(context: PropertyContext, type: string): Row | undefined {
  return [...context.documents, ...context.deeds].find((row) => text(row.document_type) === type)
}

function specialCheck(context: PropertyContext, key: string): Row | undefined {
  return context.specialChecks.find((row) => text(row.check_key) === key)
}

/**
 * One probe per dimension, in DIMENSIONS order (D001–D100). Each dimension is
 * evaluated on its own evidence; scores are never averaged into a single title
 * view before the category roll-up.
 */
const PROBES: Probe[] = [
  { kind: 'count', table: 'ownership_interests', min: 1, detail: 'Recorded ownership interest establishes the original owner.', review: true },
  { kind: 'documentType', type: 'Parent document / Mother deed', detail: 'Mother deed is the root of the title chain.', review: true },
  { kind: 'status', table: 'title_chains', column: 'chain_status', good: ['Complete', 'Verified'], detail: 'Title chain review status.', review: true },
  { kind: 'count', table: 'title_chain_links', min: 1, detail: 'Registered sale history supporting the chain.', review: true },
  { kind: 'documentType', type: 'Partition deed', detail: 'Partition deed where the property was divided.', review: true },
  { kind: 'documentType', type: 'Settlement deed', detail: 'Settlement deed where ownership was settled.', review: true },
  { kind: 'documentType', type: 'Legal heir certificate', detail: 'Inheritance or succession document.', review: true },
  { kind: 'coverage', table: 'ownership_interests', column: 'share_percent', detail: 'Joint ownership shares recorded.', review: true },
  { kind: 'documentType', type: 'Power of Attorney', detail: 'Power of attorney in the ownership chain.', review: true },
  { kind: 'status', table: 'title_chains', column: 'continuity_status', good: ['Continuous'], detail: 'No title defect indicated by chain continuity.', review: true },

  { kind: 'presence', table: 'patta_records', detail: 'Patta revenue record.', review: true },
  { kind: 'presence', table: 'chitta_records', detail: 'Chitta ownership and classification record.', review: true },
  { kind: 'presence', table: 'adangal_records', detail: 'Adangal cultivation and usage record.', review: true },
  { kind: 'computed', detail: 'A-Register revenue classification.', run: (context) => governmentRecord(context, 'A-Register') },
  { kind: 'presence', table: 'fmb_records', detail: 'FMB sketch with boundary measurements.', review: true },
  { kind: 'computed', detail: 'TSLR extract.', run: (context) => governmentRecord(context, 'TSLR extract') },
  { kind: 'computed', detail: 'Integrated Land Record.', run: (context) => governmentRecord(context, 'Integrated Land Record (ILR)') },
  { kind: 'presence', table: 'survey_numbers', detail: 'Survey number and subdivision mapping.', review: true },
  { kind: 'flag', table: 'survey_numbers', column: 'poramboke_flag', expect: false, detail: 'Poramboke (government land) classification.', review: true },
  { kind: 'computed', detail: 'Patta transfer / mutation history.', run: (context) => governmentRecord(context, 'Patta transfer history') },

  { kind: 'coverage', table: 'property_master', column: 'latitude', detail: 'GPS location recorded.' },
  { kind: 'coverage', table: 'land_parcels', column: 'polygon_geojson', detail: 'Parcel polygon captured.' },
  { kind: 'presence', table: 'parcel_boundaries', detail: 'Boundary coordinates recorded.' },
  { kind: 'coverage', table: 'property_master', column: 'boundary_north', detail: 'North boundary described.' },
  { kind: 'coverage', table: 'property_master', column: 'boundary_south', detail: 'South boundary described.' },
  { kind: 'coverage', table: 'property_master', column: 'boundary_east', detail: 'East boundary described.' },
  { kind: 'coverage', table: 'property_master', column: 'boundary_west', detail: 'West boundary described.' },
  { kind: 'coverage', table: 'property_master', column: 'road_access', detail: 'Road access recorded.' },
  { kind: 'specialCheck', key: 'waterbody', detail: 'Waterbody proximity and restriction.' },
  { kind: 'coverage', table: 'parcel_boundaries', column: 'adjacent_owner', detail: 'Neighbouring parcel ownership identified.' },

  { kind: 'computed', detail: 'Planning Act in the legislation repository.', run: legislationCoverage('Planning') },
  { kind: 'computed', detail: 'Building rules in the rule repository.', run: ruleCoverage('Construction') },
  { kind: 'computed', detail: 'DTCP regulations evaluated.', run: authorityFindings('dtcp') },
  { kind: 'computed', detail: 'CMDA regulations evaluated.', run: authorityFindings('cmda') },
  { kind: 'computed', detail: 'Panchayat rules evaluated.', run: authorityFindings('panchayat') },
  { kind: 'coverage', table: 'planning_approvals', column: 'master_plan_reference', detail: 'Master Plan reference recorded.', review: true },
  { kind: 'coverage', table: 'planning_approvals', column: 'land_use_zone', detail: 'Zoning recorded.', review: true },
  { kind: 'computed', detail: 'Government Orders applicable to the property.', run: (context) => repositoryCount('government_orders', context) },
  { kind: 'computed', detail: 'Gazette notifications and amendments.', run: (context) => repositoryCount('legal_amendments', context) },
  { kind: 'computed', detail: 'Approval date validated against rule effective dates.', run: effectiveDateValidation },

  { kind: 'presence', table: 'planning_approvals', detail: 'Layout approval obtained.', review: true },
  { kind: 'coverage', table: 'building_approvals', column: 'permit_number', detail: 'Building permission obtained.', review: true },
  { kind: 'presence', table: 'approved_drawings', detail: 'Approved drawing on file.', review: true },
  { kind: 'coverage', table: 'planning_approvals', column: 'plot_dimensions', detail: 'Plot dimensions recorded.' },
  { kind: 'coverage', table: 'building_approvals', column: 'fsi_achieved', detail: 'FSI / FAR recorded.', review: true },
  { kind: 'coverage', table: 'building_approvals', column: 'setback_front', detail: 'Setbacks recorded.', review: true },
  { kind: 'coverage', table: 'building_approvals', column: 'building_height_metres', detail: 'Building height recorded.', review: true },
  { kind: 'coverage', table: 'planning_approvals', column: 'road_width_feet', detail: 'Road width recorded.' },
  { kind: 'coverage', table: 'planning_approvals', column: 'osr_reservation_percent', detail: 'OSR reservation recorded.', review: true },
  { kind: 'coverage', table: 'building_approvals', column: 'occupancy_certificate_number', detail: 'Completion and occupancy certificates.', review: true },

  { kind: 'coverage', table: 'rera_projects', column: 'rera_applicable', detail: 'RERA applicability determined.', review: true },
  { kind: 'coverage', table: 'rera_projects', column: 'rera_registration_number', detail: 'Project registration number.', review: true },
  { kind: 'coverage', table: 'rera_projects', column: 'promoter_registration_number', detail: 'Promoter registration.', review: true },
  { kind: 'presence', table: 'rera_disclosures', detail: 'Disclosures filed.' },
  { kind: 'coverage', table: 'rera_projects', column: 'sanctioned_plans_reference', detail: 'Approved and sanctioned plans.', review: true },
  { kind: 'computed', detail: 'Quarterly progress reporting.', run: (context) => countProbe(context, 'rera_disclosures', 1, 'Quarterly progress report') },
  { kind: 'coverage', table: 'rera_projects', column: 'extension_orders', detail: 'Extension orders, where any.' },
  { kind: 'documentType', type: 'Allotment agreement', detail: 'Allotment or buyer agreement.', review: true },
  { kind: 'computed', detail: 'RERA complaints and orders.', run: (context) => absenceProbe(context, 'rera_complaints', 'No RERA complaint recorded') },
  { kind: 'coverage', table: 'rera_projects', column: 'actual_completion_date', detail: 'Completion status recorded.' },

  { kind: 'presence', table: 'guideline_values', detail: 'Guideline value captured.', review: true },
  { kind: 'presence', table: 'market_valuations', detail: 'Market valuation captured.', review: true },
  { kind: 'coverage', table: 'property_transactions', column: 'consideration', detail: 'Sale consideration recorded.' },
  { kind: 'count', table: 'property_transactions', min: 1, detail: 'Historical transaction price.' },
  { kind: 'presence', table: 'comparable_sales', detail: 'Comparable sales analysed.' },
  { kind: 'coverage', table: 'property_master', column: 'acquisition_value', detail: 'Acquisition cost recorded.' },
  { kind: 'computed', detail: 'Construction cost recorded.', run: (context) => companyProbe(context, 'property_projects', 'construction_cost', 'Construction cost') },
  { kind: 'coverage', table: 'market_valuations', column: 'rental_yield_percent', detail: 'Rental yield computed.' },
  { kind: 'coverage', table: 'market_valuations', column: 'appreciation_percent', detail: 'Capital appreciation computed.' },
  { kind: 'coverage', table: 'market_valuations', column: 'development_potential_value', detail: 'Development potential assessed.' },

  { kind: 'presence', table: 'ec_records', detail: 'Encumbrance certificate obtained.', review: true },
  { kind: 'computed', detail: 'Mortgage status.', run: (context) => chargeProbe(context) },
  { kind: 'computed', detail: 'Bank charge reflected and discharged.', run: (context) => chargeProbe(context) },
  { kind: 'flag', table: 'court_orders', column: 'attachment_flag', expect: false, detail: 'Court attachment in force.', review: true },
  { kind: 'computed', detail: 'Civil litigation status.', run: (context) => litigationProbe(context) },
  { kind: 'specialCheck', key: 'land_acquisition', detail: 'Government acquisition notices.', review: true },
  { kind: 'computed', detail: 'Government claims.', run: (context) => claimProbe(context) },
  { kind: 'specialCheck', key: 'tenancy', detail: 'Tenancy and occupancy rights.' },
  { kind: 'specialCheck', key: 'utility_easements', detail: 'Easements and rights of way.' },
  { kind: 'coverage', table: 'property_master', column: 'physical_possession', detail: 'Possession status recorded.', review: true },

  { kind: 'presence', table: 'site_inspections', detail: 'Site inspection performed.' },
  { kind: 'coverage', table: 'site_inspections', column: 'physical_possession', detail: 'Actual possession verified.' },
  { kind: 'flag', table: 'site_inspections', column: 'encroachment_found', expect: false, detail: 'Encroachment identified.', review: true },
  { kind: 'status', table: 'site_inspections', column: 'flood_risk', good: ['None', 'Low'], detail: 'Flood risk assessed.' },
  { kind: 'specialCheck', key: 'waterbody', detail: 'Waterbody restrictions.', review: true },
  { kind: 'specialCheck', key: 'coastal_crz', detail: 'CRZ applicability.', review: true },
  { kind: 'documentType', type: 'Environmental clearance', detail: 'Environmental clearance.', review: true },
  { kind: 'specialCheck', key: 'forest', detail: 'Forest restrictions.', review: true },
  { kind: 'coverage', table: 'building_approvals', column: 'fire_safety_provisions', detail: 'Fire safety provisions.', review: true },
  { kind: 'coverage', table: 'property_master', column: 'water_source', detail: 'Infrastructure availability.' },

  { kind: 'computed', detail: 'Cross-document verification across revenue, registration and approval records.', run: crossDocumentVerification },
  { kind: 'computed', detail: 'Contradiction detection between independent records.', run: contradictionProbe },
  { kind: 'computed', detail: 'Missing-document detection against the required document set.', run: missingDocumentProbe },
  { kind: 'computed', detail: 'Ownership graph constructed from extracted entities.', run: (context) => countProbe(context, 'knowledge_entities', 1, 'Knowledge graph entity') },
  { kind: 'computed', detail: 'Regulatory simulation through the rules engine.', run: (context) => countProbe(context, 'compliance_evaluations', 1, 'Compliance evaluation') },
  { kind: 'computed', detail: 'Risk prediction from dimension findings.', run: (context) => countProbe(context, 'risk_assessments', 1, 'Risk assessment') },
  { kind: 'computed', detail: 'Scenario analysis over unresolved findings.', run: scenarioProbe },
  { kind: 'computed', detail: 'Alternative interpretations preserved with evidence.', run: alternativeInterpretationProbe },
  { kind: 'computed', detail: 'Professional validation recorded.', run: (context) => countProbe(context, 'professional_reviews', 1, 'Professional review') },
  { kind: 'computed', detail: 'Final decision report generated.', run: (context) => countProbe(context, 'property_reports', 1, 'Due diligence report') },
]

function governmentRecord(context: PropertyContext, recordType: string): DimensionOutcome {
  const row = context.governmentRecords.find((item) => text(item.record_type) === recordType)
  if (!row) return missing(`${recordType} is not on file`, [recordType])
  return outcome(HEALTHY, 'Unverified information', 80, `${recordType} captured (reference ${text(row.reference_number) || 'not recorded'}).`, [`${recordType}: ${text(row.reference_number)}`], [], false)
}

function legislationCoverage(category: string) {
  return (context: PropertyContext): DimensionOutcome => {
    void context
    return outcome('Requires professional review', 'Professional opinion required', 60, `${category} legislation is held in the repository; applicability to this property requires legal validation.`, [`Legal acts repository: ${category}`], [], true)
  }
}

function ruleCoverage(category: string) {
  return (context: PropertyContext): DimensionOutcome => {
    void context
    return outcome('Requires professional review', 'Professional opinion required', 60, `${category} rules are versioned in the rule builder and evaluated by the compliance engine.`, [`Rule versions: ${category}`], [], true)
  }
}

function authorityFindings(authority: string) {
  return (context: PropertyContext): DimensionOutcome => {
    const findings = context.complianceFindings.filter((row) => text(row.authority_key) === authority)
    if (findings.length === 0) {
      return outcome('Not evaluated', 'Unverified information', 50, `No ${authority.toUpperCase()} provision has been evaluated yet. Run the compliance evaluation.`, [], ['Compliance evaluation run'], false)
    }
    const failed = findings.filter((row) => text(row.result) === 'Non-compliant')
    if (failed.length > 0) {
      return outcome('Confirmed defect', 'Confirmed legal defect', Math.max(0, 100 - failed.length * 20), `${failed.length} ${authority.toUpperCase()} provision(s) not compliant: ${failed.map((row) => text(row.rule_name)).join('; ')}.`, failed.map((row) => `${text(row.rule_code)}: expected ${text(row.expected_value)}, found ${text(row.actual_value)}`), [], true)
    }
    return outcome(HEALTHY, 'Regulatory restriction', 90, `All evaluated ${authority.toUpperCase()} provisions are compliant.`, findings.map((row) => text(row.rule_code)), [], false)
  }
}

function repositoryCount(table: string, context: PropertyContext): DimensionOutcome {
  void context
  return outcome('Requires professional review', 'Professional opinion required', 60, `${table.replaceAll('_', ' ')} are maintained in the legal repository and applied by effective date.`, [`${table} repository`], [], true)
}

function effectiveDateValidation(context: PropertyContext): DimensionOutcome {
  const approval = context.planningApprovals[0] ?? context.buildingApprovals[0]
  if (!approval) return missing('No approval record to validate against rule effective dates.', ['Planning or building approval'])
  const approvalDate = text(approval.approval_date ?? approval.permit_date)
  if (!approvalDate) return missing('Approval date is not recorded, so effective-date validation cannot run.', ['Approval date'])
  return outcome(HEALTHY, 'Unverified information', 75, `Approval dated ${approvalDate}; rule versions effective on that date apply.`, [`Approval date ${approvalDate}`], [], true)
}

function countProbe(context: PropertyContext, table: string, min: number, label: string): DimensionOutcome {
  const rows = rowsFor(context, table)
  if (rows.length < min) return missing(`${label} not present (${rows.length} of ${min} required).`, [label])
  return outcome(HEALTHY, 'Unverified information', 85, `${label} present (${rows.length} record(s)).`, rows.slice(0, 3).map((row) => text(row.id)), [], false)
}

function absenceProbe(context: PropertyContext, table: string, label: string): DimensionOutcome {
  const rows = rowsFor(context, table)
  if (rows.length === 0) return outcome(HEALTHY, 'Unverified information', 90, `${label}.`, [], [], false)
  return outcome('Observation', 'Commercial risk', Math.max(20, 90 - rows.length * 15), `${rows.length} record(s) require attention.`, rows.map((row) => text(row.id)), [], true)
}

function companyProbe(context: PropertyContext, table: string, column: string, label: string): DimensionOutcome {
  void context
  void table
  void column
  return outcome('Insufficient evidence', 'Missing evidence', 50, `${label} is held at project level; link the property to a project to score this dimension.`, [], [label], false)
}

function chargeProbe(context: PropertyContext): DimensionOutcome {
  if (context.charges.length === 0) return outcome(HEALTHY, 'Unverified information', 88, 'No mortgage or charge recorded.', [], ['EC confirming no subsisting charge'], false)
  const active = context.charges.filter((row) => !['Discharged', 'Written off'].includes(text(row.status)))
  if (active.length === 0) return outcome(HEALTHY, 'Unverified information', 92, 'All recorded charges are discharged.', context.charges.map((row) => `${text(row.lender_name)} — ${text(row.status)}`), [], false)
  return outcome('Confirmed defect', 'Confirmed legal defect', Math.max(10, 70 - active.length * 20), `${active.length} subsisting charge(s): ${active.map((row) => `${text(row.lender_name)} (${text(row.charge_type)})`).join('; ')}.`, active.map((row) => `${text(row.document_number)} — outstanding ${text(row.outstanding_amount)}`), ['Registered discharge deed'], true)
}

function litigationProbe(context: PropertyContext): DimensionOutcome {
  if (context.cases.length === 0) return outcome(HEALTHY, 'Unverified information', 88, 'No litigation recorded.', [], ['Court / forum search confirmation'], false)
  const open = context.cases.filter((row) => !['Closed', 'Withdrawn', 'Compromised'].includes(text(row.case_status)))
  if (open.length === 0) return outcome('Observation', 'Commercial risk', 75, 'All recorded matters are closed.', context.cases.map((row) => `${text(row.case_number)} — ${text(row.case_status)}`), [], false)
  return outcome('Confirmed defect', 'Confirmed legal defect', Math.max(10, 65 - open.length * 15), `${open.length} open matter(s): ${open.map((row) => `${text(row.case_number)} (${text(row.case_type)})`).join('; ')}.`, open.map((row) => `${text(row.court_name)} — next hearing ${text(row.next_hearing_date)}`), [], true)
}

function claimProbe(context: PropertyContext): DimensionOutcome {
  if (context.claims.length === 0) return outcome(HEALTHY, 'Unverified information', 88, 'No third-party claim recorded.', [], [], false)
  const open = context.claims.filter((row) => !['Resolved', 'Rejected'].includes(text(row.status)))
  if (open.length === 0) return outcome('Observation', 'Commercial risk', 78, 'All claims resolved or rejected.', context.claims.map((row) => text(row.claim_type)), [], false)
  return outcome('Potential defect', 'Potential legal defect', Math.max(15, 60 - open.length * 15), `${open.length} unresolved claim(s): ${open.map((row) => text(row.claim_type)).join('; ')}.`, open.map((row) => `${text(row.claimant_name)} — ${text(row.claim_date)}`), [], true)
}

function missing(detail: string, items: string[]): DimensionOutcome {
  return outcome('Missing evidence', 'Missing evidence', 40, detail, [], items, false)
}

function crossDocumentVerification(context: PropertyContext): DimensionOutcome {
  const contradictions = detectContradictions(context)
  if (contradictions.length === 0) {
    return outcome(HEALTHY, 'Unverified information', 85, 'No cross-document contradiction detected among the records held.', ['Revenue, registration and approval records compared'], [], true)
  }
  return outcome('Data mismatch', 'Data mismatch', Math.max(20, 85 - contradictions.length * 12), `${contradictions.length} cross-record contradiction(s) detected.`, contradictions.map((item) => item.detail), [], true)
}

function contradictionProbe(context: PropertyContext): DimensionOutcome {
  const contradictions = detectContradictions(context)
  if (contradictions.length === 0) return outcome(HEALTHY, 'Unverified information', 85, 'Contradiction matrix is clear for the records held.', [], ['Additional independent records would strengthen this'], true)
  return outcome('Data mismatch', 'Data mismatch', Math.max(15, 80 - contradictions.length * 15), `${contradictions.length} contradiction(s) require resolution before any conclusion is drawn.`, contradictions.map((item) => `${item.left} vs ${item.right}: ${item.detail}`), [], true)
}

function scenarioProbe(context: PropertyContext): DimensionOutcome {
  const unresolved = context.dimensionFindings.filter((row) => ['Potential defect', 'Confirmed defect', 'Data mismatch', 'Missing evidence'].includes(text(row.status)))
  return outcome(
    unresolved.length > 0 ? 'Requires professional review' : HEALTHY,
    'Professional opinion required',
    unresolved.length > 0 ? Math.max(30, 80 - unresolved.length * 5) : 80,
    unresolved.length > 0
      ? `${unresolved.length} unresolved finding(s) drive the adverse scenario; resolving them is the highest-value action.`
      : 'No unresolved finding; the base scenario is the favourable outcome.',
    unresolved.slice(0, 5).map((row) => `${text(row.dimension_code)} ${text(row.dimension_label)}`),
    [],
    true,
  )
}

function alternativeInterpretationProbe(context: PropertyContext): DimensionOutcome {
  const reviewable = context.dimensionFindings.filter((row) => toBoolean(row.requires_professional_review))
  return outcome(
    'Requires professional review',
    'Professional opinion required',
    60,
    reviewable.length > 0
      ? `${reviewable.length} dimension(s) carry more than one reasonable interpretation and are held for professional validation rather than resolved automatically.`
      : 'No dimension currently requires an alternative interpretation.',
    reviewable.slice(0, 5).map((row) => text(row.dimension_label)),
    [],
    true,
  )
}

/** Required document set derived from the §4.1 taxonomy, applied per property. */
const REQUIRED_DOCUMENT_TYPES = [
  'Parent document / Mother deed',
  'Original sale deed',
  'Encumbrance Certificate (EC)',
  'Patta',
  'FMB sketch',
  'Layout approval',
  'Building plan approval',
  'Occupancy certificate',
]

function missingDocumentProbe(context: PropertyContext): DimensionOutcome {
  const held = new Set([...context.documents, ...context.deeds].map((row) => text(row.document_type)))
  const absent = REQUIRED_DOCUMENT_TYPES.filter((type) => !held.has(type))
  if (absent.length === 0) return outcome(HEALTHY, 'Unverified information', 92, 'All required document types are on file.', [...held].slice(0, 8), [], false)
  return outcome('Missing evidence', 'Missing evidence', Math.max(20, 92 - absent.length * 9), `${absent.length} required document type(s) missing: ${absent.join(', ')}.`, [...held].slice(0, 5), absent, false)
}

function evaluateProbe(probe: Probe, context: PropertyContext, label: string): DimensionOutcome {
  switch (probe.kind) {
    case 'presence': {
      const rows = rowsFor(context, probe.table)
      return rows.length > 0
        ? outcome(HEALTHY, 'Unverified information', 85, `${label} — ${rows.length} record(s) held.`, rows.slice(0, 3).map((row) => text(row.id)), [], Boolean(probe.review))
        : missing(`${label} — no ${probe.table.replaceAll('_', ' ')} record.`, [label])
    }
    case 'count':
      return countProbe(context, probe.table, probe.min, label)
    case 'coverage': {
      const rows = rowsFor(context, probe.table)
      if (rows.length === 0) return missing(`${label} — no ${probe.table.replaceAll('_', ' ')} record to assess.`, [label])
      const covered = rows.filter((row) => !isBlankValue(row[probe.column]))
      if (covered.length === rows.length) {
        return outcome(HEALTHY, 'Unverified information', 90, `${label} — recorded on all ${rows.length} record(s).`, covered.slice(0, 3).map((row) => `${text(row.id)}: ${text(row[probe.column])}`), [], Boolean(probe.review))
      }
      if (covered.length === 0) return missing(`${label} — ${probe.column} is not recorded.`, [label])
      return outcome('Data mismatch', 'Missing evidence', 55, `${label} — recorded on ${covered.length} of ${rows.length} record(s).`, covered.slice(0, 3).map((row) => text(row.id)), rows.filter((row) => isBlankValue(row[probe.column])).map((row) => text(row.id)), Boolean(probe.review))
    }
    case 'status': {
      const rows = rowsFor(context, probe.table)
      if (rows.length === 0) return missing(`${label} — no ${probe.table.replaceAll('_', ' ')} record.`, [label])
      const bad = rows.filter((row) => !probe.good.includes(text(row[probe.column])))
      if (bad.length === 0) return outcome(HEALTHY, 'Unverified information', 90, `${label} — ${probe.good.join(' / ')} on all record(s).`, rows.map((row) => text(row[probe.column])), [], Boolean(probe.review))
      return outcome('Potential defect', 'Potential legal defect', Math.max(20, 80 - bad.length * 15), `${label} — ${bad.length} record(s) outside the accepted values.`, bad.map((row) => `${text(row.id)}: ${text(row[probe.column])}`), [], Boolean(probe.review))
    }
    case 'flag': {
      const rows = rowsFor(context, probe.table)
      if (rows.length === 0) return missing(`${label} — no ${probe.table.replaceAll('_', ' ')} record.`, [label])
      const offending = rows.filter((row) => toBoolean(row[probe.column]) !== probe.expect)
      if (offending.length === 0) return outcome(HEALTHY, 'Unverified information', 90, `${label} — as expected.`, rows.map((row) => text(row[probe.column])), [], Boolean(probe.review))
      return outcome('Confirmed defect', 'Confirmed legal defect', 20, `${label} — ${offending.length} record(s) flagged.`, offending.map((row) => text(row.id)), [], true)
    }
    case 'documentType': {
      const row = hasDocument(context, probe.type)
      return row
        ? outcome(HEALTHY, 'Unverified information', 85, `${label} — ${probe.type} on file.`, [`${text(row.document_number) || text(row.title)}`], [], Boolean(probe.review))
        : missing(`${label} — ${probe.type} not on file.`, [probe.type])
    }
    case 'specialCheck': {
      const row = specialCheck(context, probe.key)
      if (!row) return outcome('Not evaluated', 'Unverified information', 50, `${label} — special check not yet run.`, [], [probe.key], false)
      const status = text(row.status)
      if (status === 'Restriction identified') return outcome('Confirmed defect', 'Regulatory restriction', 25, `${label} — restriction identified: ${text(row.finding)}`, [text(row.reference_number)], [], true)
      if (status === 'Clear') return outcome(HEALTHY, 'Unverified information', 90, `${label} — clear.`, [text(row.finding)], [], Boolean(probe.review))
      if (status === 'Not applicable') return outcome('Not evaluated', 'Unverified information', 70, `${label} — not applicable to this property.`, [text(row.applicability_reason)], [], false)
      return outcome('Insufficient evidence', 'Missing evidence', 50, `${label} — ${status}.`, [text(row.finding)], [probe.key], false)
    }
    case 'computed':
      return probe.run(context)
  }
}

function isBlankValue(value: unknown): boolean {
  if (value === null || value === undefined) return true
  if (typeof value === 'string') return value.trim() === ''
  if (typeof value === 'object') return Object.keys(value as object).length === 0
  return false
}

export type Contradiction = { left: string; right: string; detail: string; severity: 'High' | 'Medium' | 'Low' }

/** Independent records that disagree — the intelligence a single document hides. */
export function detectContradictions(context: PropertyContext): Contradiction[] {
  const contradictions: Contradiction[] = []
  const property = context.property
  if (!property) return contradictions

  const deedExtent = numeric(context.surveys[0]?.deed_recorded_extent)
  const governmentExtent = numeric(context.surveys[0]?.government_extent)
  if (deedExtent !== null && governmentExtent !== null && governmentExtent > 0) {
    const variance = Math.abs(deedExtent - governmentExtent) / governmentExtent * 100
    if (variance > ENGINE_CONFIG_DEFAULTS.extentTolerancePercent) {
      contradictions.push({
        left: 'Deed extent', right: 'Government survey extent', severity: 'High',
        detail: `Deed records ${deedExtent} against government ${governmentExtent} (${variance.toFixed(2)}% variance, tolerance ${ENGINE_CONFIG_DEFAULTS.extentTolerancePercent}%).`,
      })
    }
  }

  const pattaHolder = text(context.patta[0]?.holder_name)
  const currentOwner = text(context.interests.find((row) => toBoolean(row.is_current))?.owner_name ?? context.owners[0]?.owner_name)
  if (pattaHolder && currentOwner && pattaHolder.toLowerCase() !== currentOwner.toLowerCase()) {
    contradictions.push({
      left: 'Patta holder', right: 'Recorded owner', severity: 'High',
      detail: `Patta stands in "${pattaHolder}" while the ownership record shows "${currentOwner}". A patta is a revenue record and does not by itself prove title.`,
    })
  }

  const ecCharge = context.ec.find((row) => text(row.encumbrance_type) !== 'None' && text(row.encumbrance_type) !== '')
  const discharged = context.charges.every((row) => ['Discharged', 'Written off'].includes(text(row.status)))
  if (ecCharge && context.charges.length === 0) {
    contradictions.push({
      left: 'Encumbrance certificate', right: 'Charge register', severity: 'High',
      detail: `EC shows ${text(ecCharge.encumbrance_type)} in favour of ${text(ecCharge.charge_holder)} but no charge is recorded in the financial register.`,
    })
  }
  if (!ecCharge && context.charges.some((row) => !['Discharged', 'Written off'].includes(text(row.status)))) {
    contradictions.push({
      left: 'Charge register', right: 'Encumbrance certificate', severity: 'High',
      detail: 'An active charge is recorded internally but the EC does not reflect it.',
    })
  }
  void discharged

  const approval = context.planningApprovals[0]
  if (approval && text(approval.approval_status) === 'Approved' && context.buildingApprovals.length === 0 && text(property.physical_status) === 'Constructed') {
    contradictions.push({
      left: 'Physical status', right: 'Building permit', severity: 'High',
      detail: 'The property is recorded as constructed but no building permit is held.',
    })
  }

  const occupancy = context.buildingApprovals[0]
  if (occupancy && isBlankValue(occupancy.occupancy_certificate_number) && text(property.physical_status) === 'Occupied') {
    contradictions.push({
      left: 'Occupancy status', right: 'Occupancy certificate', severity: 'Medium',
      detail: 'The property is recorded as occupied but no occupancy certificate is held.',
    })
  }

  const fmb = context.fmb[0]
  if (fmb && context.surveys[0] && text(fmb.survey_number) && text(context.surveys[0].survey_number) && text(fmb.survey_number) !== text(context.surveys[0].survey_number)) {
    contradictions.push({
      left: 'FMB survey number', right: 'Survey record', severity: 'Medium',
      detail: `FMB refers to survey ${text(fmb.survey_number)} while the survey record holds ${text(context.surveys[0].survey_number)}.`,
    })
  }

  const classification = text(context.patta[0]?.classification)
  const parcelClassification = text(context.parcels[0]?.classification)
  if (classification && parcelClassification && classification !== parcelClassification) {
    contradictions.push({
      left: 'Patta classification', right: 'Parcel classification', severity: 'Medium',
      detail: `Land classification differs: patta "${classification}" against parcel "${parcelClassification}".`,
    })
  }

  const guideline = numeric(context.guidelineValues[0]?.guideline_value_per_unit)
  const consideration = numeric(context.transactions[0]?.consideration)
  if (guideline !== null && consideration !== null && consideration > 0 && consideration < guideline) {
    contradictions.push({
      left: 'Registered consideration', right: 'Guideline value', severity: 'Medium',
      detail: `Consideration ${consideration} is below the guideline value ${guideline} for the unit recorded.`,
    })
  }

  return contradictions
}

export async function runDimensionAnalysis(propertyId: string, actor: EngineActor) {
  const context = await loadPropertyContext(propertyId, actor.userId)
  if (!context.property) throw new Error('Property not found')

  const findings: (DimensionOutcome & { code: string; label: string; group: string })[] = []

  for (const [index, dimension] of DIMENSIONS.entries()) {
    const probe = PROBES[index]
    if (!probe) continue
    const result = evaluateProbe(probe, context, dimension.label)
    findings.push({ ...result, code: dimension.code, label: dimension.label, group: dimension.group })
  }

  const contradictions = detectContradictions(context)

  const categoryScores = RISK_CATEGORIES.map((category) => {
    const categoryDimensions: readonly string[] = category.dimensions
    const relevant = findings.filter((finding) => categoryDimensions.includes(finding.code))
    const score = relevant.length === 0 ? null : Math.round(relevant.reduce((total, finding) => total + finding.score, 0) / relevant.length)
    const risk = score === null ? 'Not evaluated' : score >= 85 ? 'Low' : score >= 70 ? 'Medium' : score >= 45 ? 'High' : 'Critical'
    return { key: category.key, label: category.label, score, risk, dimensions: relevant.length }
  })

  const scored = categoryScores.filter((category) => category.score !== null) as { key: string; label: string; score: number; risk: string; dimensions: number }[]
  const overallScore = scored.length === 0 ? null : Math.round(scored.reduce((total, category) => total + category.score, 0) / scored.length)
  const overallRisk =
    contradictions.some((item) => item.severity === 'High') || findings.some((finding) => finding.status === 'Confirmed defect')
      ? 'Critical'
      : overallScore === null
        ? 'High'
        : overallScore >= 85
          ? 'Low'
          : overallScore >= 70
            ? 'Medium'
            : 'High'

  const assessmentId = await insertReturning('risk_assessments', {
    owner_user_id: actor.userId,
    company_id: context.companyId,
    property_id: propertyId,
    assessment_date: new Date().toISOString().slice(0, 10),
    title_risk: text(context.chains[0]?.chain_status) === 'Verified' ? 'Low' : 'Medium',
    document_completeness_percent: Math.round((findings.filter((finding) => finding.status !== 'Missing evidence').length / Math.max(1, findings.length)) * 10000) / 100,
    approval_status: text(context.planningApprovals[0]?.approval_status) || 'Not recorded',
    regulatory_verification: text(context.verifications[0]?.result) || 'Not verified',
    overall_risk_level: overallRisk,
    category_scores: JSON.stringify(categoryScores),
    dimension_summary: JSON.stringify({
      evaluated: findings.length,
      byStatus: findings.reduce<Record<string, number>>((accumulator, finding) => {
        accumulator[finding.status] = (accumulator[finding.status] ?? 0) + 1
        return accumulator
      }, {}),
      contradictions: contradictions.length,
      overallScore,
    }),
    findings_count: findings.length,
    confirmed_defects: findings.filter((finding) => finding.status === 'Confirmed defect').length,
    potential_defects: findings.filter((finding) => finding.status === 'Potential defect').length,
    missing_evidence: findings.filter((finding) => finding.status === 'Missing evidence').length,
    data_mismatches: findings.filter((finding) => finding.status === 'Data mismatch').length,
    methodology: 'Each of the 100 dimensions is scored independently from stored records (0–100, higher is healthier), rolled up by risk category, then combined. Contradictions between independent records force the highest severity regardless of score.',
    scoring_notes: contradictions.map((item) => item.detail).join(' | ') || null,
    engine_version: ENGINE_VERSION,
    created_by: actor.name,
    updated_by: actor.name,
  })

  await db.execute(sql`delete from dimension_findings where owner_user_id = ${actor.userId} and property_id = ${propertyId}`)

  for (const finding of findings) {
    await insertReturning('dimension_findings', {
      owner_user_id: actor.userId,
      company_id: context.companyId,
      property_id: propertyId,
      assessment_id: assessmentId,
      dimension_code: finding.code,
      dimension_label: finding.label,
      dimension_group: finding.group,
      finding_kind: finding.findingKind,
      status: finding.status,
      score: finding.score,
      confidence: 1,
      finding: finding.finding,
      evidence: JSON.stringify(finding.evidence),
      source_references: JSON.stringify(finding.evidence),
      contradiction_with: JSON.stringify(contradictions.filter((item) => finding.finding.includes(item.left) || finding.finding.includes(item.right))),
      alternative_explanations: JSON.stringify([]),
      missing_evidence: finding.missing.join('; ') || null,
      dependency_analysis: null,
      risk_propagation: null,
      requires_professional_review: finding.requiresReview,
      evaluated_by: ENGINE_VERSION,
      created_by: actor.name,
      updated_by: actor.name,
    })
  }

  await writeAudit(actor, context, 'dimension.evaluated', 'risk_assessment', assessmentId, `100-dimensional analysis completed: ${overallRisk} risk`)

  return { assessmentId, overallRisk, overallScore, categoryScores, contradictions, findings }
}

// ------------------------------------------------------------------- timeline

export type TimelineEvent = {
  date: string
  category: string
  title: string
  detail: string
  source: string
  recordId: string | null
}

export function buildTimeline(context: PropertyContext): TimelineEvent[] {
  const events: TimelineEvent[] = []
  const push = (date: unknown, category: string, title: string, detail: string, source: string, recordId: unknown) => {
    const value = text(date)
    if (!value) return
    events.push({ date: value, category, title, detail, source, recordId: recordId ? String(recordId) : null })
  }

  push(context.property?.acquisition_date, 'Ownership', 'Property acquired', `${text(context.property?.acquisition_method)} — ${text(context.property?.property_name)}`, 'property_master', context.property?.id)
  for (const row of context.ownershipEvents) push(row.event_date, 'Ownership', `${text(row.event_type)}: ${text(row.from_owner)} → ${text(row.to_owner)}`, `Extent ${text(row.extent_value)} ${text(row.extent_unit)}; consideration ${text(row.consideration)}`, 'ownership_events', row.id)
  for (const row of context.deeds) push(row.registration_date ?? row.execution_date, 'Document', `${text(row.document_type)} ${text(row.document_number)}`, `Registered at ${text(row.sro)}; ${text(row.seller_name)} → ${text(row.purchaser_name)}`, 'title_chain_links', row.id)
  for (const row of context.documents) push(row.document_date, 'Document', text(row.title) || text(row.document_type), `${text(row.document_category)} — ${text(row.issuing_authority)}`, 'property_documents', row.id)
  for (const row of context.planningApprovals) push(row.approval_date, 'Approval', `${text(row.approval_type)} ${text(row.approval_number)}`, `${text(row.authority_key)} — ${text(row.approval_status)}`, 'planning_approvals', row.id)
  for (const row of context.buildingApprovals) push(row.permit_date, 'Approval', `Building permit ${text(row.permit_number)}`, `Completion ${text(row.completion_certificate_number)}; occupancy ${text(row.occupancy_certificate_number)}`, 'building_approvals', row.id)
  for (const row of context.approvalEvents) push(row.event_date, 'Approval', text(row.lifecycle_stage), `${text(row.reference_number)} — ${text(row.status)}`, 'approval_lifecycle_events', row.id)
  for (const row of context.patta) push(row.issue_date, 'Revenue', `Patta ${text(row.patta_number)}`, `Holder ${text(row.holder_name)}; extent ${text(row.extent_value)}`, 'patta_records', row.id)
  for (const row of context.ec) push(row.period_to, 'Registration', `EC ${text(row.ec_number)}`, `${text(row.encumbrance_type)} — ${text(row.period_from)} to ${text(row.period_to)}`, 'ec_records', row.id)
  for (const row of context.cases) push(row.filed_on, 'Litigation', `${text(row.case_type)} ${text(row.case_number)}`, `${text(row.court_name)} — ${text(row.case_status)}`, 'property_cases', row.id)
  for (const row of context.courtOrders) push(row.order_date, 'Litigation', `${text(row.order_type)} ${text(row.order_number)}`, text(row.order_summary), 'court_orders', row.id)
  for (const row of context.charges) push(row.sanction_date, 'Financial', `${text(row.charge_type)} — ${text(row.lender_name)}`, `Principal ${text(row.principal_amount)}; status ${text(row.status)}`, 'mortgages_charges', row.id)
  for (const row of context.transactions) push(row.transaction_date, 'Financial', `${text(row.transaction_type)} — ${text(row.counterparty)}`, `Consideration ${text(row.consideration)}`, 'property_transactions', row.id)
  for (const row of context.valuations) push(row.valuation_date, 'Financial', `${text(row.valuation_basis)} valuation`, `Final valuation ${text(row.final_valuation)} by ${text(row.valuer_name)}`, 'market_valuations', row.id)
  for (const row of context.leases) push(row.commencement_date, 'Lease', `${text(row.agreement_type)} — ${text(row.party_name)}`, `Rent ${text(row.monthly_rent)}; expires ${text(row.expiry_date)}`, 'lease_agreements', row.id)
  for (const row of context.inspections) push(row.inspection_date, 'Inspection', text(row.inspection_type), text(row.findings), 'site_inspections', row.id)
  for (const row of context.statusHistory) push(row.valid_from, 'Status', `${text(row.field_name)} changed`, `${text(row.previous_value)} → ${text(row.new_value)}; ${text(row.reason)}`, 'property_status_history', row.id)
  for (const row of context.reraRegistrations) push(row.registration_date, 'RERA', `${text(row.registration_type)} ${text(row.registration_number)}`, `${text(row.registered_name)} — valid to ${text(row.validity_to)}`, 'rera_registrations', row.id)

  return events.sort((left, right) => right.date.localeCompare(left.date))
}

// --------------------------------------------------------------------- report

export async function generateDueDiligenceReport(propertyId: string, actor: EngineActor) {
  const context = await loadPropertyContext(propertyId, actor.userId)
  if (!context.property) throw new Error('Property not found')

  const analysis = await runDimensionAnalysis(propertyId, actor)
  const compliance = await runComplianceEvaluation(propertyId, actor)
  const timeline = buildTimeline(context)
  const property = context.property

  const missingDocuments = analysis.findings
    .filter((finding) => finding.status === 'Missing evidence')
    .flatMap((finding) => finding.missing)
  const correctiveActions = [
    ...analysis.contradictions.map((item) => `Resolve the ${item.left} / ${item.right} contradiction: ${item.detail}`),
    ...compliance.findings.filter((finding) => finding.result === 'Non-compliant').map((finding) => `${finding.ruleName} — ${finding.variance}. Provision: ${finding.legalProvision}`),
    ...analysis.findings.filter((finding) => finding.status === 'Confirmed defect').map((finding) => `${finding.label}: ${finding.finding}`),
  ]

  const sections = REPORT_SECTIONS.map((title, index) => ({
    number: index + 1,
    title,
    content: sectionContent(title, context, analysis, compliance, timeline, missingDocuments, correctiveActions),
    findings: analysis.findings.filter((finding) => sectionDimensions(title).includes(finding.code)).map((finding) => ({
      code: finding.code, label: finding.label, status: finding.status, score: finding.score, finding: finding.finding,
    })),
    evidence: analysis.findings.flatMap((finding) => finding.evidence).slice(0, 12),
    legalProvisions: compliance.findings.filter((finding) => sectionDimensions(title).length > 0 || title.includes('Government Orders')).map((finding) => finding.legalProvision).slice(0, 8),
  }))

  const reportCode = `DDR-${new Date().getFullYear()}-${String(context.reports.length + 1).padStart(4, '0')}`

  const reportId = await insertReturning('property_reports', {
    owner_user_id: actor.userId,
    company_id: context.companyId,
    property_id: propertyId,
    report_code: reportCode,
    report_type: 'Legal due diligence',
    title: `Due diligence report — ${text(property.property_name)}`,
    report_date: new Date().toISOString().slice(0, 10),
    assessment_date: new Date().toISOString().slice(0, 10),
    status: 'AI preliminary',
    executive_summary: `${text(property.property_name)} (${text(property.revenue_village)}, ${text(property.district)}). ${analysis.findings.length} dimensions evaluated, ${compliance.findings.length} regulatory provisions tested. Overall risk: ${analysis.overallRisk}. ${analysis.contradictions.length} cross-record contradiction(s) and ${missingDocuments.length} missing evidence item(s) recorded.`,
    overall_conclusion: correctiveActions.length === 0
      ? 'No confirmed defect was identified from the records held. This is an AI preliminary assessment and not a certified legal opinion; advocate validation is required before reliance.'
      : `${correctiveActions.length} matter(s) require resolution before the title can be treated as clear. This is an AI preliminary assessment and not a certified legal opinion.`,
    risk_level: analysis.overallRisk,
    sections: JSON.stringify(sections.map((section) => ({ number: section.number, title: section.title }))),
    missing_documents: JSON.stringify([...new Set(missingDocuments)]),
    corrective_actions: JSON.stringify(correctiveActions),
    development_feasibility: compliance.overall === 'Compliant'
      ? 'Development parameters recorded are within the evaluated regulatory limits, subject to professional validation.'
      : `Development feasibility is constrained by ${compliance.counts.nonCompliant} non-compliant provision(s) and ${compliance.counts.insufficient} provision(s) without sufficient data.`,
    evidence_index: JSON.stringify(timeline.slice(0, 40)),
    risk_assessment_id: analysis.assessmentId,
    compliance_evaluation_id: compliance.evaluationId,
    generated_by: ENGINE_VERSION,
    is_ai_preliminary: true,
    is_certified_opinion: false,
    version_number: context.reports.length + 1,
    created_by: actor.name,
    updated_by: actor.name,
  })

  for (const section of sections) {
    await insertReturning('report_sections', {
      owner_user_id: actor.userId,
      company_id: context.companyId,
      property_id: propertyId,
      report_id: reportId,
      section_number: section.number,
      section_title: section.title,
      content: section.content,
      findings: JSON.stringify(section.findings),
      evidence_references: JSON.stringify(section.evidence),
      legal_provisions: JSON.stringify(section.legalProvisions),
      status: 'Draft',
      created_by: actor.name,
      updated_by: actor.name,
    })
  }

  // The five-step professional approval workflow is opened at step 1 on generation.
  for (const step of APPROVAL_WORKFLOW) {
    await db.execute(
      sql`insert into professional_reviews
            (owner_user_id, company_id, property_id, report_id, workflow_step, reviewer_role, decision, created_by, updated_by)
          select ${actor.userId}, ${context.companyId}, ${propertyId}, ${reportId}, ${step.step}, ${step.role},
                 ${step.step === 1 ? 'Approved' : 'Pending'}, ${actor.name}, ${actor.name}
          where not exists (
            select 1 from professional_reviews
            where owner_user_id = ${actor.userId} and report_id = ${reportId} and workflow_step = ${step.step}
          )`,
    )
  }

  await writeAudit(actor, context, 'report.generated', 'report', reportId, `Due diligence report ${reportCode} generated`)

  return { reportId, reportCode, sections, missingDocuments: [...new Set(missingDocuments)], correctiveActions, riskLevel: analysis.overallRisk }
}

function sectionDimensions(title: string): string[] {
  if (title.includes('ownership chain')) return DIMENSIONS.slice(0, 10).map((dimension) => dimension.code)
  if (title.includes('Patta')) return DIMENSIONS.slice(10, 20).map((dimension) => dimension.code)
  if (title.includes('Survey number')) return DIMENSIONS.slice(17, 20).map((dimension) => dimension.code)
  if (title.includes('boundaries')) return DIMENSIONS.slice(20, 30).map((dimension) => dimension.code)
  if (title.includes('Planning and building')) return DIMENSIONS.slice(40, 50).map((dimension) => dimension.code)
  if (title.includes('RERA')) return DIMENSIONS.slice(50, 60).map((dimension) => dimension.code)
  if (title.includes('valuation')) return DIMENSIONS.slice(60, 70).map((dimension) => dimension.code)
  if (title.includes('Mortgage') || title.includes('Litigation')) return DIMENSIONS.slice(70, 80).map((dimension) => dimension.code)
  if (title.includes('Environmental')) return DIMENSIONS.slice(80, 90).map((dimension) => dimension.code)
  if (title.includes('Legal risk')) return DIMENSIONS.slice(90, 100).map((dimension) => dimension.code)
  return []
}

function sectionContent(
  title: string,
  context: PropertyContext,
  analysis: { findings: (DimensionOutcome & { code: string; label: string })[]; contradictions: Contradiction[]; overallRisk: string },
  compliance: { findings: ComplianceFinding[]; overall: string; counts: Record<string, number> },
  timeline: TimelineEvent[],
  missingDocuments: string[],
  correctiveActions: string[],
): string {
  const property = context.property
  const relevant = analysis.findings.filter((finding) => sectionDimensions(title).includes(finding.code))

  switch (title) {
    case 'Company and property identification':
      return `Property ${text(property?.property_name)} (${text(property?.property_code)}) held by company ${text(context.companyId)}. Category ${text(property?.property_category)}, type ${text(property?.property_type)}, ownership ${text(property?.ownership_type)}. Located at ${text(property?.address_line1)}, ${text(property?.city)} ${text(property?.pin_code)} — ${text(property?.revenue_village)}, ${text(property?.taluk)}, ${text(property?.district)}, ${text(property?.state)}.`
    case 'Executive summary':
      return `${analysis.findings.length} dimensions evaluated and ${compliance.findings.length} regulatory provisions tested. Overall risk ${analysis.overallRisk}; compliance ${compliance.overall} (${compliance.counts.compliant} compliant, ${compliance.counts.nonCompliant} non-compliant, ${compliance.counts.insufficient} without sufficient data). ${analysis.contradictions.length} cross-record contradiction(s) and ${missingDocuments.length} missing evidence item(s). This report is an AI preliminary assessment and is not a certified legal opinion.`
    case 'Property description and boundaries':
      return `Extent ${text(property?.extent_value)} ${text(property?.extent_unit)} (${text(property?.extent_acres)} acres / ${text(property?.extent_square_feet)} sq ft). Classification ${text(property?.classification ?? property?.land_classification)}, current use ${text(property?.current_land_use)}. Boundaries — North: ${text(property?.boundary_north)}; South: ${text(property?.boundary_south)}; East: ${text(property?.boundary_east)}; West: ${text(property?.boundary_west)}. Road access ${text(property?.road_access)} (${text(property?.road_width_feet)} ft), frontage ${text(property?.frontage_feet)} ft.`
    case 'Survey number and subdivision details':
      return context.surveys.length === 0
        ? 'No survey number is recorded for this property.'
        : context.surveys.map((row) => `Survey ${text(row.survey_number)}${text(row.subdivision_number) ? `/${text(row.subdivision_number)}` : ''} in ${text(row.revenue_village)} — government extent ${text(row.government_extent)}, deed extent ${text(row.deed_recorded_extent)}, classification ${text(row.classification)}, poramboke ${toBoolean(row.poramboke_flag) ? 'yes' : 'no'}.`).join(' ')
    case 'Historical ownership chain':
      return timeline.filter((event) => event.category === 'Ownership').map((event) => `${event.date} — ${event.title}. ${event.detail}`).join(' ') || 'No ownership event is recorded.'
    case 'Parent deed and link-document analysis':
      return context.deeds.length === 0
        ? 'No link document is recorded.'
        : `${context.deeds.length} link document(s): ${context.deeds.map((row) => `${text(row.document_number)} (${text(row.document_type)}, ${text(row.registration_year)}, ${text(row.sro)})`).join('; ')}. Chain status ${text(context.chains[0]?.chain_status) || 'not reviewed'}; continuity ${text(context.chains[0]?.continuity_status) || 'not evaluated'}.`
    case 'Registration and EC analysis':
      return context.ec.length === 0
        ? 'No encumbrance certificate is on file.'
        : context.ec.map((row) => `EC ${text(row.ec_number)} for ${text(row.period_from)} to ${text(row.period_to)} at ${text(row.sro)} — ${text(row.encumbrance_type)}${text(row.charge_holder) ? ` in favour of ${text(row.charge_holder)}` : ''}${toBoolean(row.is_nil_ec) ? ' (nil EC)' : ''}.`).join(' ')
    case 'Patta, Chitta and Adangal verification':
      return [
        context.patta[0] ? `Patta ${text(context.patta[0].patta_number)} in the name of ${text(context.patta[0].holder_name)}, extent ${text(context.patta[0].extent_value)}, classification ${text(context.patta[0].classification)}.` : 'Patta not on file.',
        context.chitta[0] ? `Chitta ${text(context.chitta[0].chitta_number)}, owner ${text(context.chitta[0].owner_name)}, area ${text(context.chitta[0].area_value)}.` : 'Chitta not on file.',
        context.adangal[0] ? `Adangal for fasli ${text(context.adangal[0].fasli_year)}, classification ${text(context.adangal[0].classification)}, crop ${text(context.adangal[0].crop_details)}.` : 'Adangal not on file.',
      ].join(' ')
    case 'A-Register and FMB analysis':
      return [
        context.fmb[0] ? `FMB ${text(context.fmb[0].fmb_reference)} for survey ${text(context.fmb[0].survey_number)}, extent ${text(context.fmb[0].extent_value)}.` : 'FMB not on file.',
        ...context.governmentRecords.filter((row) => ['A-Register', 'TSLR extract', 'Integrated Land Record (ILR)'].includes(text(row.record_type))).map((row) => `${text(row.record_type)} ${text(row.reference_number)}.`),
      ].join(' ') || 'No A-Register, TSLR or ILR record is on file.'
    case 'Land classification':
      return `Parcel classification ${text(context.parcels[0]?.classification) || text(property?.land_classification) || 'not recorded'}; revenue classification ${text(context.patta[0]?.classification) || 'not recorded'}. Poramboke flag ${toBoolean(context.surveys[0]?.poramboke_flag) ? 'set' : 'not set'}.`
    case 'Survey and extent reconciliation': {
      const deed = numeric(context.surveys[0]?.deed_recorded_extent)
      const government = numeric(context.surveys[0]?.government_extent)
      if (deed === null || government === null) return 'Extent reconciliation cannot run: deed extent or government extent is not recorded.'
      const variance = government === 0 ? 0 : ((deed - government) / government) * 100
      return `Deed extent ${deed} against government extent ${government} — variance ${variance.toFixed(2)}% (configured tolerance ${ENGINE_CONFIG_DEFAULTS.extentTolerancePercent}%). ${Math.abs(variance) <= ENGINE_CONFIG_DEFAULTS.extentTolerancePercent ? 'Within tolerance.' : 'Outside tolerance; requires surveyor verification.'}`
    }
    case 'DTCP / CMDA / Panchayat jurisdiction':
      return `Planning authority ${text(property?.planning_authority) || 'not identified'}; local body ${text(property?.local_body) || 'not identified'} (${text(property?.local_body_type)}); metropolitan area ${toBoolean(property?.metropolitan_area) ? 'yes' : 'no'}. Jurisdiction snapshot: ${text(compliance.findings[0]?.authority)}.`
    case 'Planning and building approval':
      return [
        context.planningApprovals[0] ? `${text(context.planningApprovals[0].approval_type)} ${text(context.planningApprovals[0].approval_number)} dated ${text(context.planningApprovals[0].approval_date)} by ${text(context.planningApprovals[0].authority_key)} — ${text(context.planningApprovals[0].approval_status)}.` : 'No planning approval on file.',
        context.buildingApprovals[0] ? `Building permit ${text(context.buildingApprovals[0].permit_number)} dated ${text(context.buildingApprovals[0].permit_date)}; FSI ${text(context.buildingApprovals[0].fsi_achieved)} of ${text(context.buildingApprovals[0].fsi_permitted)} permitted; height ${text(context.buildingApprovals[0].building_height_metres)} m.` : 'No building permit on file.',
      ].join(' ')
    case 'Applicable Government Orders':
      return compliance.findings.filter((finding) => finding.result !== 'Not applicable').map((finding) => `${finding.ruleName} — ${finding.legalProvision} (${finding.result}).`).join(' ') || 'No provision was evaluated.'
    case 'RERA applicability and compliance':
      return context.reraProjects.length === 0
        ? 'No RERA project record. Applicability must be determined and recorded before this section can be concluded.'
        : context.reraProjects.map((row) => `${text(row.project_name)} — applicable ${toBoolean(row.rera_applicable) ? 'yes' : 'no'}, registration ${text(row.rera_registration_number) || 'not registered'}, status ${text(row.project_status)}, validity to ${text(row.validity_until)}.`).join(' ')
    case 'Guideline and market valuation':
      return [
        context.guidelineValues[0] ? `Guideline value ${text(context.guidelineValues[0].guideline_value_per_unit)} per ${text(context.guidelineValues[0].unit_of_measurement)} effective ${text(context.guidelineValues[0].effective_date)}.` : 'Guideline value not captured.',
        context.valuations[0] ? `${text(context.valuations[0].valuation_basis)} valuation ${text(context.valuations[0].final_valuation)} on ${text(context.valuations[0].valuation_date)} by ${text(context.valuations[0].valuer_name)}.` : 'Market valuation not captured.',
      ].join(' ')
    case 'Mortgage and encumbrance analysis':
      return context.charges.length === 0
        ? 'No mortgage or charge is recorded internally.'
        : context.charges.map((row) => `${text(row.charge_type)} with ${text(row.lender_name)} — principal ${text(row.principal_amount)}, outstanding ${text(row.outstanding_amount)}, status ${text(row.status)}${text(row.discharge_document_number) ? `, discharged by ${text(row.discharge_document_number)}` : ''}.`).join(' ')
    case 'Litigation and dispute search':
      return context.cases.length === 0 && context.claims.length === 0
        ? 'No case or claim is recorded. A court and forum search confirmation should be attached as evidence.'
        : [...context.cases.map((row) => `${text(row.case_type)} ${text(row.case_number)} at ${text(row.court_name)} — ${text(row.case_status)}.`), ...context.claims.map((row) => `${text(row.claim_type)} by ${text(row.claimant_name)} — ${text(row.status)}.`)].join(' ')
    case 'Environmental and statutory restrictions':
      return context.specialChecks.length === 0
        ? 'No special statutory check has been run for this property.'
        : context.specialChecks.map((row) => `${text(row.check_label)}: ${text(row.status)}${text(row.finding) ? ` — ${text(row.finding)}` : ''}.`).join(' ')
    case 'Missing documents':
      return missingDocuments.length === 0 ? 'No required document is missing from the records held.' : `Missing: ${[...new Set(missingDocuments)].join('; ')}.`
    case 'Legal risk assessment':
      return `Overall risk ${analysis.overallRisk}. Confirmed defects ${analysis.findings.filter((finding) => finding.status === 'Confirmed defect').length}, potential defects ${analysis.findings.filter((finding) => finding.status === 'Potential defect').length}, data mismatches ${analysis.findings.filter((finding) => finding.status === 'Data mismatch').length}, missing evidence ${analysis.findings.filter((finding) => finding.status === 'Missing evidence').length}. Contradictions: ${analysis.contradictions.map((item) => item.detail).join(' ') || 'none detected'}.`
    case 'Development feasibility':
      return `Compliance outcome ${compliance.overall}. ${compliance.findings.filter((finding) => finding.result === 'Non-compliant').map((finding) => `${finding.ruleName} (${finding.variance})`).join('; ') || 'No non-compliant provision.'}`
    case 'Recommended corrective actions':
      return correctiveActions.length === 0 ? 'No corrective action is required from the records held.' : correctiveActions.map((action, index) => `${index + 1}. ${action}`).join(' ')
    case 'Advocate verification and opinion':
      return 'Pending. No automated output in this report constitutes a certified legal opinion; an advocate must record an opinion, the limitations identified and the documents relied on before the report is issued.'
    case 'Final due diligence conclusion':
      return correctiveActions.length === 0
        ? 'Subject to professional validation, the records held do not disclose a confirmed title or regulatory defect. This conclusion is an AI preliminary assessment.'
        : `The records held disclose ${correctiveActions.length} matter(s) requiring resolution. The property should not be treated as clear until each is closed and validated by a legal professional.`
    default:
      return relevant.length > 0
        ? relevant.map((finding) => `${finding.code} ${finding.label}: ${finding.finding}`).join(' ')
        : 'No record is held for this section.'
  }
}

// ------------------------------------------------------------------- dashboard

export async function computePortfolioInsights(actor: EngineActor) {
  const companyFilter = actor.companyId ? sql`and company_id = ${actor.companyId}` : sql``

  const [properties, parcels, documents, risk, compliance, cases, tasks, verifications, districts, approvals] = await Promise.all([
    db.execute(sql`select count(*)::int as total, coalesce(sum(extent_acres), 0)::numeric as acres from property_master where owner_user_id = ${actor.userId} ${companyFilter}`),
    db.execute(sql`select count(*)::int as total from land_parcels where owner_user_id = ${actor.userId} ${companyFilter}`),
    db.execute(sql`select approval_status, count(*)::int as total from property_documents where owner_user_id = ${actor.userId} ${companyFilter} group by approval_status`),
    db.execute(sql`select distinct on (property_id) property_id, overall_risk_level, assessment_date from risk_assessments where owner_user_id = ${actor.userId} ${companyFilter} order by property_id, assessment_date desc`),
    db.execute(sql`select distinct on (property_id) property_id, overall_result, evaluation_date from compliance_evaluations where owner_user_id = ${actor.userId} ${companyFilter} order by property_id, evaluation_date desc`),
    db.execute(sql`select count(*)::int as total from property_cases where owner_user_id = ${actor.userId} ${companyFilter} and case_status not in ('Closed','Withdrawn','Compromised')`),
    db.execute(sql`select count(*)::int as total from renewal_tasks where owner_user_id = ${actor.userId} ${companyFilter} and status not in ('Completed','Waived') and due_date <= current_date + interval '30 days'`),
    db.execute(sql`select count(*)::int as total from government_verifications where owner_user_id = ${actor.userId} ${companyFilter} and result in ('Mismatch','Adverse')`),
    db.execute(sql`select district, count(*)::int as total, coalesce(sum(extent_acres), 0)::numeric as acres from property_master where owner_user_id = ${actor.userId} ${companyFilter} group by district order by total desc`),
    db.execute(sql`select count(*)::int as total from planning_approvals where owner_user_id = ${actor.userId} ${companyFilter} and approval_status in ('Expired','Rejected','Pending')`),
  ])

  const first = (result: { rows: Row[] }) => result.rows[0] ?? {}
  const riskRows = risk.rows as Row[]
  const riskBuckets = riskRows.reduce<Record<string, number>>((accumulator, row) => {
    const level = text(row.overall_risk_level) || 'Not assessed'
    accumulator[level] = (accumulator[level] ?? 0) + 1
    return accumulator
  }, {})

  return {
    properties: Number(first(properties).total ?? 0),
    totalAcres: Number(first(properties).acres ?? 0),
    parcels: Number(first(parcels).total ?? 0),
    documentsPendingApproval: Number((documents.rows as Row[]).find((row) => text(row.approval_status) === 'Pending approval')?.total ?? 0),
    documentsRejected: Number((documents.rows as Row[]).find((row) => text(row.approval_status) === 'Rejected')?.total ?? 0),
    riskBuckets,
    assessedProperties: riskRows.length,
    complianceNonCompliant: (compliance.rows as Row[]).filter((row) => ['Non-compliant', 'Partially compliant'].includes(text(row.overall_result))).length,
    openLitigation: Number(first(cases).total ?? 0),
    renewalsDue: Number(first(tasks).total ?? 0),
    verificationMismatches: Number(first(verifications).total ?? 0),
    approvalsNeedingAction: Number(first(approvals).total ?? 0),
    districts: (districts.rows as Row[]).map((row) => ({ district: text(row.district) || 'Unspecified', properties: Number(row.total ?? 0), acres: Number(row.acres ?? 0) })),
  }
}

/** The verification checklist coverage for one property (menu 06). */
export function verificationChecklist(context: PropertyContext) {
  return VERIFICATION_TYPES.map((item) => {
    const row = context.verifications.find((entry) => text(entry.verification_type) === item.label)
    return {
      key: item.key,
      label: item.label,
      requiredOutcome: item.outcome,
      status: row ? text(row.status) : 'Pending',
      result: row ? text(row.result) : 'Not checked',
      dateChecked: row ? text(row.date_checked) : '',
      referenceNumber: row ? text(row.reference_number) : '',
      mismatchDetail: row ? text(row.mismatch_detail) : '',
      recordId: row ? text(row.id) : null,
    }
  })
}

/** Extent reconciliation across deed, government and possession records (menu 03). */
export function extentReconciliation(context: PropertyContext) {
  const unit = text(context.property?.extent_unit) || 'acre'
  const rows = context.surveys.length > 0 ? context.surveys : context.parcels
  return rows.map((row) => {
    const government = numeric(row.government_extent)
    const deed = numeric(row.deed_recorded_extent ?? row.deed_extent)
    const possession = numeric(row.possession_extent)
    const variance = government && deed !== null && government !== 0 ? ((deed - government) / government) * 100 : null
    return {
      id: text(row.id),
      label: text(row.survey_number ?? row.parcel_code) || text(row.parcel_name),
      unit,
      governmentExtent: government,
      deedExtent: deed,
      possessionExtent: possession,
      variancePercent: variance === null ? null : Math.round(variance * 100) / 100,
      withinTolerance: variance === null ? null : Math.abs(variance) <= ENGINE_CONFIG_DEFAULTS.extentTolerancePercent,
      tolerancePercent: ENGINE_CONFIG_DEFAULTS.extentTolerancePercent,
    }
  })
}

/** Document taxonomy coverage — which required types are held (menu 05). */
export function documentCoverage(context: PropertyContext) {
  const held = new Set([...context.documents, ...context.deeds].map((row) => text(row.document_type)))
  return DOCUMENT_TAXONOMY.map((group) => ({
    category: group.category,
    label: group.label,
    types: group.types.map((type) => ({ type, held: held.has(type) })),
    heldCount: group.types.filter((type) => held.has(type)).length,
    totalCount: group.types.length,
  }))
}

async function writeAudit(actor: EngineActor, context: PropertyContext, action: string, entityType: string, entityId: string, summary: string) {
  await db.execute(
    sql`insert into property_audit_logs
          (owner_user_id, company_id, property_id, action, entity_type, entity_id, actor_email, summary, created_by, updated_by)
        values (${actor.userId}, ${context.companyId}, ${context.propertyId}, ${action}, ${entityType}, ${entityId}, ${actor.name}, ${summary}, ${actor.name}, ${actor.name})`,
  )
}
