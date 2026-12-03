import { sql, type SQL } from 'drizzle-orm'
import { db } from '@/lib/db/index'

/**
 * Loads every record that belongs to one property in a single pass.
 *
 * The rules engine, the 100-dimensional analysis, contradiction detection, the
 * timeline and report generation all read from this one snapshot, so every
 * analytical surface reasons over exactly the same evidence and no engine can
 * silently disagree with another about what data existed.
 */

export type Row = Record<string, unknown>

export type PropertyContext = {
  propertyId: string
  companyId: string | null
  property: Row | null
  parcels: Row[]
  surveys: Row[]
  subdivisions: Row[]
  boundaries: Row[]
  gisFeatures: Row[]
  owners: Row[]
  interests: Row[]
  ownershipEvents: Row[]
  chains: Row[]
  deeds: Row[]
  deedParties: Row[]
  deedSchedules: Row[]
  documents: Row[]
  extractions: Row[]
  knowledgeEntities: Row[]
  patta: Row[]
  chitta: Row[]
  adangal: Row[]
  fmb: Row[]
  ec: Row[]
  governmentRecords: Row[]
  verifications: Row[]
  planningApprovals: Row[]
  buildingApprovals: Row[]
  drawings: Row[]
  approvalConditions: Row[]
  approvalEvents: Row[]
  drawingComparisons: Row[]
  reraProjects: Row[]
  reraRegistrations: Row[]
  reraDisclosures: Row[]
  reraComplaints: Row[]
  guidelineValues: Row[]
  valuations: Row[]
  comparableSales: Row[]
  transactions: Row[]
  cases: Row[]
  courtOrders: Row[]
  claims: Row[]
  complianceChecks: Row[]
  renewalTasks: Row[]
  leases: Row[]
  rentReceipts: Row[]
  charges: Row[]
  taxes: Row[]
  insurance: Row[]
  inspections: Row[]
  specialChecks: Row[]
  riskAssessments: Row[]
  dimensionFindings: Row[]
  complianceEvaluations: Row[]
  complianceFindings: Row[]
  reports: Row[]
  professionalReviews: Row[]
  statusHistory: Row[]
  auditLogs: Row[]
}

/** Tables loaded per property, keyed by the PropertyContext field they fill. */
const PROPERTY_SCOPED: [keyof PropertyContext, string, string][] = [
  ['parcels', 'land_parcels', 'parcel_code'],
  ['surveys', 'survey_numbers', 'survey_number'],
  ['subdivisions', 'survey_subdivisions', 'subdivision_number'],
  ['boundaries', 'parcel_boundaries', 'side'],
  ['gisFeatures', 'gis_features', 'feature_name'],
  ['interests', 'ownership_interests', 'owner_name'],
  ['ownershipEvents', 'ownership_events', 'event_date desc'],
  ['chains', 'title_chains', 'chain_name'],
  ['deeds', 'title_chain_links', 'sequence_number'],
  ['deedParties', 'deed_parties', 'party_name'],
  ['deedSchedules', 'deed_schedules', 'schedule_label'],
  ['documents', 'property_documents', 'document_date desc'],
  ['extractions', 'document_extractions', 'field_name'],
  ['knowledgeEntities', 'knowledge_entities', 'entity_name'],
  ['patta', 'patta_records', 'issue_date desc'],
  ['chitta', 'chitta_records', 'issue_date desc'],
  ['adangal', 'adangal_records', 'issue_date desc'],
  ['fmb', 'fmb_records', 'issue_date desc'],
  ['ec', 'ec_records', 'period_to desc'],
  ['governmentRecords', 'government_records', 'issue_date desc'],
  ['verifications', 'government_verifications', 'date_checked desc'],
  ['planningApprovals', 'planning_approvals', 'approval_date desc'],
  ['buildingApprovals', 'building_approvals', 'permit_date desc'],
  ['drawings', 'approved_drawings', 'drawing_date desc'],
  ['approvalConditions', 'approval_conditions', 'due_date'],
  ['approvalEvents', 'approval_lifecycle_events', 'stage_sequence'],
  ['drawingComparisons', 'drawing_comparisons', 'comparison_date desc'],
  ['reraProjects', 'rera_projects', 'registration_date desc'],
  ['reraRegistrations', 'rera_registrations', 'registration_date desc'],
  ['reraDisclosures', 'rera_disclosures', 'disclosure_date desc'],
  ['reraComplaints', 'rera_complaints', 'filed_on desc'],
  ['guidelineValues', 'guideline_values', 'effective_date desc'],
  ['valuations', 'market_valuations', 'valuation_date desc'],
  ['comparableSales', 'comparable_sales', 'sale_date desc'],
  ['transactions', 'property_transactions', 'transaction_date desc'],
  ['cases', 'property_cases', 'filed_on desc'],
  ['courtOrders', 'court_orders', 'order_date desc'],
  ['claims', 'property_claims', 'claim_date desc'],
  ['complianceChecks', 'compliance_checks', 'due_date'],
  ['renewalTasks', 'renewal_tasks', 'due_date'],
  ['leases', 'lease_agreements', 'commencement_date desc'],
  ['rentReceipts', 'rent_receipts', 'received_on desc'],
  ['charges', 'mortgages_charges', 'sanction_date desc'],
  ['taxes', 'property_taxes', 'period_to desc'],
  ['insurance', 'property_insurance', 'policy_start_date desc'],
  ['inspections', 'site_inspections', 'inspection_date desc'],
  ['specialChecks', 'property_special_checks', 'check_label'],
  ['riskAssessments', 'risk_assessments', 'assessment_date desc'],
  ['dimensionFindings', 'dimension_findings', 'dimension_code'],
  ['complianceEvaluations', 'compliance_evaluations', 'evaluation_date desc'],
  ['complianceFindings', 'compliance_findings', 'rule_code'],
  ['reports', 'property_reports', 'report_date desc'],
  ['professionalReviews', 'professional_reviews', 'workflow_step'],
  ['statusHistory', 'property_status_history', 'valid_from desc'],
  ['auditLogs', 'property_audit_logs', 'created_at desc'],
]

/** Tables scoped to the company rather than a single property. */
const COMPANY_SCOPED: [keyof PropertyContext, string, string][] = [
  ['owners', 'property_owners', 'owner_name'],
]

async function selectWhere(table: string, order: string, condition: SQL, limit = 500): Promise<Row[]> {
  const result = await db.execute(
    sql`select * from ${sql.identifier(table)} where ${condition} order by ${sql.raw(order)} limit ${limit}`,
  )
  return result.rows as Row[]
}

export async function loadPropertyContext(propertyId: string, ownerUserId: string): Promise<PropertyContext> {
  const propertyRows = await selectWhere(
    'property_master',
    'created_at desc',
    sql`id = ${propertyId} and owner_user_id = ${ownerUserId}`,
    1,
  )
  const property = propertyRows[0] ?? null
  const companyId = (property?.company_id as string | null) ?? null

  const context = { propertyId, companyId, property } as PropertyContext

  const [propertyScoped, companyScoped] = await Promise.all([
    Promise.all(
      PROPERTY_SCOPED.map(async ([key, table, order]) => {
        const rows = await selectWhere(table, order, sql`property_id = ${propertyId} and owner_user_id = ${ownerUserId}`)
        return [key, rows] as const
      }),
    ),
    Promise.all(
      COMPANY_SCOPED.map(async ([key, table, order]) => {
        const rows = companyId
          ? await selectWhere(table, order, sql`company_id = ${companyId} and owner_user_id = ${ownerUserId}`)
          : []
        return [key, rows] as const
      }),
    ),
  ])

  for (const [key, rows] of [...propertyScoped, ...companyScoped]) {
    ;(context as unknown as Record<string, Row[]>)[key as string] = rows
  }

  return context
}

/** Table name → the loaded rows for that table, so engines address data by table. */
function tableMap(context: PropertyContext): Record<string, Row[] | Row | null> {
  return {
    property_master: context.property,
    land_parcels: context.parcels,
    survey_numbers: context.surveys,
    survey_subdivisions: context.subdivisions,
    parcel_boundaries: context.boundaries,
    gis_features: context.gisFeatures,
    property_owners: context.owners,
    ownership_interests: context.interests,
    ownership_events: context.ownershipEvents,
    title_chains: context.chains,
    title_chain_links: context.deeds,
    deed_parties: context.deedParties,
    deed_schedules: context.deedSchedules,
    property_documents: context.documents,
    document_extractions: context.extractions,
    knowledge_entities: context.knowledgeEntities,
    patta_records: context.patta,
    chitta_records: context.chitta,
    adangal_records: context.adangal,
    fmb_records: context.fmb,
    ec_records: context.ec,
    government_records: context.governmentRecords,
    government_verifications: context.verifications,
    planning_approvals: context.planningApprovals,
    building_approvals: context.buildingApprovals,
    approved_drawings: context.drawings,
    approval_conditions: context.approvalConditions,
    approval_lifecycle_events: context.approvalEvents,
    drawing_comparisons: context.drawingComparisons,
    rera_projects: context.reraProjects,
    rera_registrations: context.reraRegistrations,
    rera_disclosures: context.reraDisclosures,
    rera_complaints: context.reraComplaints,
    guideline_values: context.guidelineValues,
    market_valuations: context.valuations,
    comparable_sales: context.comparableSales,
    property_transactions: context.transactions,
    property_cases: context.cases,
    court_orders: context.courtOrders,
    property_claims: context.claims,
    compliance_checks: context.complianceChecks,
    renewal_tasks: context.renewalTasks,
    lease_agreements: context.leases,
    rent_receipts: context.rentReceipts,
    mortgages_charges: context.charges,
    property_taxes: context.taxes,
    property_insurance: context.insurance,
    site_inspections: context.inspections,
    property_special_checks: context.specialChecks,
    risk_assessments: context.riskAssessments,
    dimension_findings: context.dimensionFindings,
    compliance_evaluations: context.complianceEvaluations,
    compliance_findings: context.complianceFindings,
    property_reports: context.reports,
    professional_reviews: context.professionalReviews,
    property_status_history: context.statusHistory,
    property_audit_logs: context.auditLogs,
  }
}

/** The single row a rule or dimension reads for a given source table. */
export function primaryRow(context: PropertyContext, table: string): Row | null {
  const value = tableMap(context)[table]
  if (value === undefined) return null
  if (Array.isArray(value)) return value[0] ?? null
  return value
}

/** Every loaded row for a table, used for counts, coverage and reconciliation. */
export function rowsFor(context: PropertyContext, table: string): Row[] {
  const value = tableMap(context)[table]
  if (value === undefined || value === null) return []
  return Array.isArray(value) ? value : [value]
}

export function text(value: unknown): string {
  if (value === null || value === undefined) return ''
  if (value instanceof Date) return value.toISOString().slice(0, 10)
  return String(value)
}

export function numeric(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : null
}

export function boolean(value: unknown): boolean | null {
  if (value === null || value === undefined) return null
  return value === true || value === 't' || value === 'true' || value === 1
}
