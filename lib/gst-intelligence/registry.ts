import {
  AMENDMENT_TYPES,
  APPEAL_FORUMS,
  APPEAL_STATUSES,
  AUDIT_PROFILES,
  COURT_TIERS,
  DOCUMENT_KINDS,
  EXEMPTION_TYPES,
  EXPERT_CATEGORIES,
  EXPERT_VERIFICATION,
  FINDING_SEVERITIES,
  FINDING_STATUSES,
  GST_STATUTORY_FAMILIES,
  HISTORICAL_LAW_FAMILIES,
  KNOWLEDGE_ENTITY_TYPES,
  KNOWLEDGE_RELATION_TYPES,
  LEGAL_EFFECTS,
  NOTICE_STATUSES,
  NOTICE_TYPES,
  PRE_DEPOSIT,
  PROVISION_TYPES,
  PUBLICATION_STATUSES,
  RAG_DOCUMENT_CLASSES,
  RATE_UNITS,
  RECONCILIATION_SOURCES,
  RECONCILIATION_STATUSES,
  REGISTRATION_STATUSES,
  RELATIONSHIP_TYPES,
  REMEDY_CATEGORIES,
  REMEDY_CATALOGUE,
  RESEARCH_STATUSES,
  REVIEW_DECISIONS,
  REVIEW_STATUSES,
  REVIEW_TYPES,
  RISK_LEVELS,
  ROUNDING_POLICIES,
  SOURCE_TEXT_STATUS,
  SUPPLY_TYPES,
  TASK_STATUSES,
  TASK_TYPES,
  UPDATE_EVENT_TYPES,
  UPDATE_PRIORITIES,
  UPDATE_STATES,
  VERIFICATION_STATUSES,
} from './constants'

/**
 * The GST Intelligence field dictionary.
 *
 * One declaration per database entity: which of the 15 menus owns it, how it is
 * scoped (national legal library / jurisdiction / company), and every field with
 * its data type, allowed values, mandatory flag and fieldset group. The generic
 * CRUD engine, the dynamic record forms, CSV export, validation and the
 * requirement traceability matrix all read from this single source, so a column
 * can never exist in the `gst` schema without appearing in the UI or vice versa.
 */

export type FieldType = 'text' | 'textarea' | 'number' | 'date' | 'select' | 'boolean' | 'reference' | 'json'

export type FieldSpec = {
  column: string
  key: string
  label: string
  type: FieldType
  options?: string[]
  group?: string
  required?: boolean
  hint?: string
  /** Target lookup for `reference` fields: an entity key or a named lookup list. */
  ref?: string
  step?: string
}

/**
 * `national` records belong to the shared legal library and are not tied to a
 * company. `jurisdiction` records are keyed by state or UT. `company` records
 * attach to an organisation-master company and are filtered by it.
 */
export type EntityScope = 'national' | 'jurisdiction' | 'company'

export type EntitySpec = {
  key: string
  /** Schema-qualified table name, e.g. `gst.legal_documents`. */
  table: string
  label: string
  singular: string
  menu: string
  submenu: string
  scope: EntityScope
  titleField: string
  codeField?: string
  codePrefix?: string
  searchFields: string[]
  /** Engine-written records: readable and annotatable, but not hand-created. */
  systemManaged?: string
  readOnly?: boolean
  columns: FieldSpec[]
}

const FAMILIES = GST_STATUTORY_FAMILIES.map((family) => family.family)
const HISTORICAL_FAMILIES = HISTORICAL_LAW_FAMILIES.map((family) => family.family)
const REMEDIES = REMEDY_CATALOGUE.map((remedy) => remedy.problem)
const ACCESS_METHODS = ['RSS', 'SITEMAP', 'LISTING_PAGE', 'DOCUMENT_INDEX', 'PAGE_DIFF', 'MANUAL_UPLOAD']
const SOURCE_TYPES = ['LEGISLATION', 'NOTIFICATIONS_CIRCULARS', 'GAZETTE', 'JUDGMENT', 'TRIBUNAL_DECISION', 'COUNCIL_RECOMMENDATION', 'ADVISORY', 'STATE_NOTIFICATION', 'ORDER', 'FORM', 'MANUAL_UPLOAD']
const SOURCE_HEALTH = ['HEALTHY', 'DEGRADED', 'UNREACHABLE', 'BLOCKED_BY_ROBOTS', 'UNKNOWN']
const COVERAGE = ['FULL', 'PARTIAL', 'NOT_ASSESSED', 'UNAVAILABLE']
const PRECEDENTIAL = ['BINDING_NATIONWIDE', 'BINDING_IN_JURISDICTION', 'PERSUASIVE', 'OBSOLETE']
const TREATMENT = ['GOOD_LAW', 'FOLLOWED', 'DISTINGUISHED', 'OVERRULED', 'PER_INCURIAM', 'PENDING']
const REGISTRATION_TYPES = ['REGULAR', 'COMPOSITION', 'UNREGISTERED', 'INPUT_SERVICE_DISTRIBUTOR', 'NON_RESIDENT', 'ECOMMERCE_OPERATOR', 'CASUAL']
const DEFENCE_STRENGTH = ['STRONG', 'MODERATE', 'WEAK', 'REQUIRES_REVIEW']
const ELIGIBILITY = ['ELIGIBLE', 'PARTIALLY_ELIGIBLE', 'INELIGIBLE', 'BLOCKED', 'REQUIRES_REVIEW']
const FREQUENCIES = ['MONTHLY', 'QUARTERLY', 'MONTHLY_OR_QUARTERLY', 'ANNUAL', 'AUTO_DRAFTED', 'AS_APPLICABLE', 'TRANSITIONAL', 'FINAL']
const CALCULATION_TYPES = ['TAX', 'INTEREST', 'LATE_FEE', 'PRE_DEPOSIT', 'ITC_REVERSAL', 'REFUND', 'EXPOSURE']
const EMBEDDING_STATUS = ['PENDING', 'EMBEDDED', 'FAILED', 'STALE']
const RESULT_STATUS = ['SUCCESS', 'FAILURE', 'PARTIAL', 'DENIED']
const SIDE_EFFECTS = ['Read', 'Read/calculation', 'Calculation', 'Analysis', 'Draft', 'Draft analysis', 'Write draft', 'Workflow write', 'Publication write', 'Statutory filing', 'Payment', 'Ledger write']

function toCamel(column: string): string {
  return column.replace(/_([a-z0-9])/g, (_match, character: string) => character.toUpperCase())
}

function humanize(column: string): string {
  return column.replaceAll('_', ' ').replace(/\b\w/g, (character) => character.toUpperCase())
}

function col(column: string, type: FieldType = 'text', extra: Partial<FieldSpec> = {}): FieldSpec {
  return { column, key: toCamel(column), label: humanize(column), type, ...extra }
}

/** Compact builders so the dictionary stays readable across 41 entities. */
const text = (column: string, label?: string, group?: string) => col(column, 'text', { label, group })
const area = (column: string, label?: string, group?: string) => col(column, 'textarea', { label, group })
const num = (column: string, label?: string, group?: string, step = 'any') => col(column, 'number', { label, group, step })
const date = (column: string, label?: string, group?: string) => col(column, 'date', { label, group })
const pick = (column: string, options: readonly string[], label?: string, group?: string, required?: boolean) =>
  col(column, 'select', { options: [...options], label, group, required })
const flag = (column: string, label?: string, group?: string) => col(column, 'boolean', { label, group })
const ref = (column: string, target: string, label?: string, group?: string, required?: boolean) =>
  col(column, 'reference', { ref: target, label, group, required })
const json = (column: string, label?: string, group?: string) => col(column, 'json', { label, group })

const IDENTITY = 'Identification'
const JURISDICTION = 'Jurisdiction'
const TEMPORAL = 'Temporal validity'
const AUTHORITY = 'Authority & effect'
const SOURCE = 'Source & provenance'
const CONTENT = 'Content'
const CLASSIFICATION = 'Classification'
const RATES = 'Rates'
const COMPANY = 'Company & registration'
const PERIOD = 'Tax period'
const AMOUNTS = 'Amounts'
const WORKFLOW = 'Workflow'
const ANALYSIS = 'Analysis'
const EVIDENCE = 'Evidence'
const REVIEW = 'Expert review'
const GRAPH = 'Knowledge graph'
const RAG = 'Retrieval'
const CONFIG = 'Engine configuration'

export const ENTITIES: EntitySpec[] = [
  // ------------------------------------------------------- 01 National Engine
  {
    key: 'jurisdiction', table: 'gst.jurisdictions', label: 'Jurisdictions', singular: 'Jurisdiction',
    menu: 'State GST Intelligence', submenu: 'Jurisdiction master', scope: 'national',
    titleField: 'name', codeField: 'jurisdiction_code', codePrefix: 'IN',
    searchFields: ['name', 'jurisdiction_code', 'gst_state_code', 'sgst_act'],
    columns: [
      text('jurisdiction_code', 'Jurisdiction code', IDENTITY),
      text('name', 'Name', IDENTITY),
      pick('jurisdiction_type', ['CENTRAL', 'STATE', 'UNION_TERRITORY'], 'Type', IDENTITY, true),
      text('gst_state_code', 'GST state code', JURISDICTION),
      flag('has_legislature', 'Has legislature', JURISDICTION),
      pick('local_tax_head', ['SGST', 'UTGST', 'CGST+IGST'], 'Local tax head', JURISDICTION),
      text('sgst_act', 'SGST / UTGST Act', JURISDICTION),
      area('historical_vat_law', 'Historical VAT / sales tax law', JURISDICTION),
      text('official_website', 'Official website', SOURCE),
      flag('monitoring_enabled', 'Monitoring enabled', SOURCE),
      flag('robots_and_terms_reviewed', 'robots.txt and terms reviewed', SOURCE),
      pick('source_coverage', COVERAGE, 'Source coverage', SOURCE),
      area('coverage_notes', 'Coverage notes', SOURCE),
    ],
  },
  {
    key: 'legal_source', table: 'gst.legal_sources', label: 'Legal sources', singular: 'Legal source',
    menu: 'National Engine', submenu: 'Legal source registry', scope: 'jurisdiction',
    titleField: 'name', codeField: 'source_code', codePrefix: 'SRC',
    searchFields: ['name', 'source_code', 'authority', 'base_url'],
    columns: [
      text('source_code', 'Source code', IDENTITY),
      text('name', 'Name', IDENTITY),
      text('authority', 'Issuing authority', AUTHORITY),
      pick('jurisdiction_code', ['IN-CENTRAL'], 'Jurisdiction', JURISDICTION, true),
      pick('source_type', SOURCE_TYPES, 'Source type', IDENTITY, true),
      text('base_url', 'Base URL', SOURCE),
      pick('access_method', ACCESS_METHODS, 'Access method', SOURCE, true),
      text('monitoring_cadence', 'Monitoring cadence', SOURCE),
      pick('reliability', ['PRIMARY', 'SECONDARY'], 'Reliability', AUTHORITY),
      flag('robots_txt_permits', 'robots.txt permits access', SOURCE),
      flag('terms_reviewed', 'Terms of use reviewed', SOURCE),
      pick('health', SOURCE_HEALTH, 'Health', SOURCE),
      area('notes', 'Notes', SOURCE),
    ],
  },
  {
    key: 'source_document', table: 'gst.source_documents', label: 'Source documents', singular: 'Source document',
    menu: 'National Engine', submenu: 'Source health', scope: 'jurisdiction',
    titleField: 'external_url',
    searchFields: ['external_url', 'document_hash', 'content_hash'],
    systemManaged: 'Captured by the update pipeline when an official source is retrieved.',
    columns: [
      ref('source_id', 'legal_source', 'Legal source', SOURCE, true),
      pick('jurisdiction_code', ['IN-CENTRAL'], 'Jurisdiction', JURISDICTION, true),
      text('external_url', 'External URL', SOURCE),
      text('document_hash', 'Document hash', SOURCE),
      text('content_hash', 'Content hash', SOURCE),
      num('http_status', 'HTTP status', SOURCE, '1'),
      text('retrieval_method', 'Retrieval method', SOURCE),
      pick('verification_status', VERIFICATION_STATUSES, 'Verification status', WORKFLOW),
      area('raw_text', 'Retrieved raw text', CONTENT),
      area('notes', 'Notes', SOURCE),
    ],
  },

  // ------------------------------------------------- 03 Legal Knowledge Library
  {
    key: 'legal_document', table: 'gst.legal_documents', label: 'Legal documents', singular: 'Legal document',
    menu: 'Legal Knowledge Library', submenu: 'Legal documents', scope: 'jurisdiction',
    titleField: 'title', codeField: 'document_code', codePrefix: 'DOC',
    searchFields: ['title', 'document_code', 'reference_number', 'issuing_authority', 'summary'],
    columns: [
      text('document_code', 'Document code', IDENTITY),
      text('title', 'Title', IDENTITY),
      pick('document_kind', DOCUMENT_KINDS, 'Document kind', IDENTITY, true),
      pick('jurisdiction_code', ['IN-CENTRAL'], 'Jurisdiction', JURISDICTION, true),
      pick('statutory_family', FAMILIES, 'Statutory family', AUTHORITY),
      num('authority_level', 'Authority level', AUTHORITY, '1'),
      pick('legal_effect', LEGAL_EFFECTS, 'Legal effect', AUTHORITY),
      text('issuing_authority', 'Issuing authority', AUTHORITY),
      text('reference_number', 'Reference number', IDENTITY),
      text('gazette_notification_number', 'Gazette notification number', IDENTITY),
      date('original_date', 'Original date', TEMPORAL),
      date('commencement_date', 'Commencement date', TEMPORAL),
      date('effective_from', 'Effective from', TEMPORAL),
      date('effective_to', 'Effective to', TEMPORAL),
      flag('is_current', 'Is current version', TEMPORAL),
      pick('publication_status', PUBLICATION_STATUSES, 'Publication status', WORKFLOW),
      pick('verification_status', VERIFICATION_STATUSES, 'Verification status', WORKFLOW),
      ref('source_document_id', 'source_document', 'Source document', SOURCE),
      area('summary', 'Summary', CONTENT),
    ],
  },
  {
    key: 'legal_document_version', table: 'gst.legal_document_versions', label: 'Document versions', singular: 'Document version',
    menu: 'Legal Knowledge Library', submenu: 'Document versions', scope: 'national',
    titleField: 'version_label',
    searchFields: ['version_label', 'change_summary'],
    columns: [
      ref('document_id', 'legal_document', 'Legal document', IDENTITY, true),
      num('version_number', 'Version number', IDENTITY, '1'),
      text('version_label', 'Version label', IDENTITY),
      date('effective_from', 'Effective from', TEMPORAL),
      date('effective_to', 'Effective to', TEMPORAL),
      ref('source_document_id', 'source_document', 'Source document', SOURCE),
      text('content_hash', 'Content hash', SOURCE),
      area('full_text', 'Full text', CONTENT),
      area('change_summary', 'Change summary', CONTENT),
      pick('verification_status', VERIFICATION_STATUSES, 'Verification status', WORKFLOW),
      pick('publication_status', PUBLICATION_STATUSES, 'Publication status', WORKFLOW),
    ],
  },
  {
    key: 'legal_provision', table: 'gst.legal_provisions', label: 'Provisions', singular: 'Provision',
    menu: 'Legal Knowledge Library', submenu: 'Provisions', scope: 'jurisdiction',
    titleField: 'provision_reference',
    searchFields: ['provision_reference', 'heading', 'chapter'],
    columns: [
      text('provision_reference', 'Provision reference', IDENTITY),
      pick('provision_type', PROVISION_TYPES, 'Provision type', IDENTITY, true),
      ref('document_id', 'legal_document', 'Parent document', IDENTITY, true),
      pick('jurisdiction_code', ['IN-CENTRAL'], 'Jurisdiction', JURISDICTION, true),
      area('heading', 'Heading', CONTENT),
      text('chapter', 'Chapter', CONTENT),
      ref('parent_provision_id', 'legal_provision', 'Parent provision', CONTENT),
      num('ordinal', 'Ordinal', CONTENT, '1'),
      flag('is_current', 'Is current version', TEMPORAL),
      pick('source_text_status', SOURCE_TEXT_STATUS, 'Source text status', SOURCE),
      pick('provenance', ['BLUEPRINT_NAMED', 'CORE_REGISTER', 'INGESTED'], 'Provenance', SOURCE),
      area('notes', 'Notes', CONTENT),
    ],
  },
  {
    key: 'provision_version', table: 'gst.provision_versions', label: 'Provision versions', singular: 'Provision version',
    menu: 'Legal Knowledge Library', submenu: 'Provisions', scope: 'national',
    titleField: 'change_summary',
    searchFields: ['change_summary', 'operative_text'],
    columns: [
      ref('provision_id', 'legal_provision', 'Provision', IDENTITY, true),
      num('version_number', 'Version number', IDENTITY, '1'),
      date('effective_from', 'Effective from', TEMPORAL),
      date('effective_to', 'Effective to', TEMPORAL),
      area('operative_text', 'Operative statutory text', CONTENT),
      ref('source_document_version_id', 'legal_document_version', 'Source document version', SOURCE),
      text('content_hash', 'Content hash', SOURCE),
      pick('change_type', AMENDMENT_TYPES, 'Change type', CONTENT),
      area('change_summary', 'Change summary', CONTENT),
      pick('verification_status', VERIFICATION_STATUSES, 'Verification status', WORKFLOW),
    ],
  },
  {
    key: 'amendment', table: 'gst.amendments', label: 'Amendments', singular: 'Amendment',
    menu: 'Legal Knowledge Library', submenu: 'Amendments', scope: 'jurisdiction',
    titleField: 'diff_summary',
    searchFields: ['diff_summary', 'amendment_type'],
    columns: [
      ref('amending_document_id', 'legal_document', 'Amending document', IDENTITY, true),
      ref('amended_document_id', 'legal_document', 'Amended document', IDENTITY),
      ref('amended_provision_id', 'legal_provision', 'Amended provision', IDENTITY),
      pick('jurisdiction_code', ['IN-CENTRAL'], 'Jurisdiction', JURISDICTION, true),
      pick('amendment_type', AMENDMENT_TYPES, 'Amendment type', IDENTITY, true),
      date('effective_from', 'Effective from', TEMPORAL),
      date('effective_to', 'Effective to', TEMPORAL),
      flag('retrospective', 'Retrospective', TEMPORAL),
      area('before_text', 'Text before amendment', CONTENT),
      area('after_text', 'Text after amendment', CONTENT),
      area('diff_summary', 'Diff summary', CONTENT),
      pick('review_status', REVIEW_STATUSES, 'Review status', REVIEW),
    ],
  },
  {
    key: 'legal_relationship', table: 'gst.legal_relationships', label: 'Legal relationships', singular: 'Legal relationship',
    menu: 'Legal Knowledge Library', submenu: 'Legal relationships', scope: 'national',
    titleField: 'relationship_type',
    searchFields: ['relationship_type', 'evidence', 'notes'],
    columns: [
      ref('from_document_id', 'legal_document', 'From document', IDENTITY),
      ref('to_document_id', 'legal_document', 'To document', IDENTITY),
      ref('from_provision_id', 'legal_provision', 'From provision', IDENTITY),
      ref('to_provision_id', 'legal_provision', 'To provision', IDENTITY),
      pick('relationship_type', RELATIONSHIP_TYPES, 'Relationship type', IDENTITY, true),
      num('confidence', 'Confidence', ANALYSIS, '0.0001'),
      area('evidence', 'Evidence', EVIDENCE),
      area('notes', 'Notes', CONTENT),
    ],
  },
  {
    key: 'case_law', table: 'gst.case_law', label: 'Case law', singular: 'Judgment',
    menu: 'Litigation & Appeals', submenu: 'Judgment library', scope: 'jurisdiction',
    titleField: 'case_name',
    searchFields: ['case_name', 'citation', 'court', 'headnote', 'ratio', 'provisions_considered'],
    columns: [
      text('citation', 'Citation', IDENTITY),
      text('case_name', 'Case name', IDENTITY),
      pick('court', COURT_TIERS, 'Court / forum', AUTHORITY, true),
      text('bench_strength', 'Bench strength', AUTHORITY),
      date('judgment_date', 'Judgment date', TEMPORAL),
      text('decision_number', 'Decision number', IDENTITY),
      pick('statutory_family', [...FAMILIES, ...HISTORICAL_FAMILIES], 'Statutory family', AUTHORITY),
      area('provisions_considered', 'Provisions considered', CONTENT),
      area('headnote', 'Headnote', CONTENT),
      area('ratio', 'Ratio decidendi', CONTENT),
      text('outcome', 'Outcome', CONTENT),
      pick('precedential_value', PRECEDENTIAL, 'Precedential value', AUTHORITY),
      pick('treatment', TREATMENT, 'Precedent treatment', AUTHORITY),
      ref('source_document_id', 'source_document', 'Source document', SOURCE),
      pick('verification_status', VERIFICATION_STATUSES, 'Verification status', WORKFLOW),
    ],
  },
  {
    key: 'case_law_citation', table: 'gst.case_law_citations', label: 'Citation network', singular: 'Citation link',
    menu: 'Litigation & Appeals', submenu: 'Precedent treatment', scope: 'national',
    titleField: 'treatment',
    searchFields: ['citation_context', 'treatment'],
    columns: [
      ref('citing_case_id', 'case_law', 'Citing judgment', IDENTITY, true),
      ref('cited_case_id', 'case_law', 'Cited judgment', IDENTITY, true),
      ref('cited_provision_id', 'legal_provision', 'Cited provision', IDENTITY),
      area('citation_context', 'Citation context', CONTENT),
      pick('treatment', TREATMENT, 'Treatment', AUTHORITY, true),
    ],
  },

  // ------------------------------------------------- 07 GST Calculation Engine
  {
    key: 'classification', table: 'gst.hsn_sac_classifications', label: 'HSN / SAC classifications', singular: 'Classification',
    menu: 'GST Calculation Engine', submenu: 'HSN / SAC classifications', scope: 'jurisdiction',
    titleField: 'description', codeField: 'code', codePrefix: 'HSN',
    searchFields: ['code', 'description', 'parent_code', 'chapter'],
    columns: [
      text('code', 'HSN / SAC code', CLASSIFICATION),
      pick('code_type', ['HSN', 'SAC'], 'Code type', CLASSIFICATION, true),
      area('description', 'Description', CLASSIFICATION),
      text('parent_code', 'Parent code', CLASSIFICATION),
      text('chapter', 'Chapter / heading', CLASSIFICATION),
      pick('jurisdiction_code', ['IN-CENTRAL'], 'Jurisdiction', JURISDICTION, true),
      text('source', 'Source instrument', SOURCE),
      area('notes', 'Notes', CONTENT),
    ],
  },
  {
    key: 'tax_rate', table: 'gst.tax_rates', label: 'Tax rates', singular: 'Tax rate',
    menu: 'GST Calculation Engine', submenu: 'Tax rates', scope: 'jurisdiction',
    titleField: 'source_reference',
    searchFields: ['source_reference', 'exemption_condition'],
    columns: [
      ref('classification_id', 'classification', 'Classification', CLASSIFICATION, true),
      pick('jurisdiction_code', ['IN-CENTRAL'], 'Jurisdiction', JURISDICTION, true),
      pick('supply_type', SUPPLY_TYPES, 'Supply type', RATES, true),
      num('cgst_rate', 'CGST rate %', RATES, '0.0001'),
      num('sgst_rate', 'SGST / UTGST rate %', RATES, '0.0001'),
      num('igst_rate', 'IGST rate %', RATES, '0.0001'),
      num('cess_rate', 'Compensation cess %', RATES, '0.0001'),
      text('cess_unit', 'Cess unit (per-unit cess)', RATES),
      pick('exemption_type', EXEMPTION_TYPES, 'Exemption type', RATES),
      area('exemption_condition', 'Exemption condition', RATES),
      pick('rate_unit', RATE_UNITS, 'Rate unit', RATES),
      date('effective_from', 'Effective from', TEMPORAL),
      date('effective_to', 'Effective to', TEMPORAL),
      ref('source_document_id', 'legal_document', 'Source notification', SOURCE),
      text('source_reference', 'Source reference', SOURCE),
      pick('verification_status', VERIFICATION_STATUSES, 'Verification status', WORKFLOW),
    ],
  },
  {
    key: 'rate_resolution_log', table: 'gst.rate_resolution_log', label: 'Rate resolution log', singular: 'Resolution',
    menu: 'GST Calculation Engine', submenu: 'Rate resolution log', scope: 'jurisdiction',
    titleField: 'requested_code',
    searchFields: ['requested_code', 'resolution_path', 'ambiguity'],
    systemManaged: 'Written by the rate resolution engine on every lookup.',
    readOnly: true,
    columns: [
      text('requested_code', 'Requested code', CLASSIFICATION),
      pick('requested_code_type', ['HSN', 'SAC'], 'Requested code type', CLASSIFICATION),
      ref('resolved_classification_id', 'classification', 'Resolved classification', CLASSIFICATION),
      ref('resolved_rate_id', 'tax_rate', 'Resolved rate', RATES),
      pick('jurisdiction_code', ['IN-CENTRAL'], 'Jurisdiction', JURISDICTION, true),
      pick('supply_type', SUPPLY_TYPES, 'Supply type', RATES, true),
      date('as_of_date', 'As of date', TEMPORAL),
      area('resolution_path', 'Resolution path', ANALYSIS),
      flag('resolved', 'Resolved', ANALYSIS),
      area('ambiguity', 'Ambiguity or conflict', ANALYSIS),
      num('cgst_rate', 'CGST rate %', RATES, '0.0001'),
      num('sgst_rate', 'SGST rate %', RATES, '0.0001'),
      num('igst_rate', 'IGST rate %', RATES, '0.0001'),
      num('cess_rate', 'Cess rate %', RATES, '0.0001'),
    ],
  },
  {
    key: 'calculation_run', table: 'gst.calculation_runs', label: 'Calculation runs', singular: 'Calculation',
    menu: 'GST Calculation Engine', submenu: 'Calculation runs', scope: 'company',
    titleField: 'calculation_type',
    searchFields: ['calculation_type', 'hsn_sac_code', 'correlation_id'],
    systemManaged: 'Every calculation is stored with its input snapshot, rule version and rounding policy so it can be reproduced exactly.',
    readOnly: true,
    columns: [
      ref('company_id', 'company', 'Company', COMPANY, true),
      ref('registration_id', 'registration', 'GST registration', COMPANY),
      pick('jurisdiction_code', ['IN-CENTRAL'], 'Jurisdiction', JURISDICTION, true),
      pick('calculation_type', CALCULATION_TYPES, 'Calculation type', IDENTITY, true),
      pick('supply_type', SUPPLY_TYPES, 'Supply type', RATES, true),
      date('as_of_date', 'As of date', TEMPORAL),
      text('hsn_sac_code', 'HSN / SAC code', CLASSIFICATION),
      ref('classification_id', 'classification', 'Classification', CLASSIFICATION),
      ref('rate_id', 'tax_rate', 'Rate', RATES),
      json('input_snapshot', 'Input snapshot', EVIDENCE),
      text('rule_version', 'Rule version', SOURCE),
      pick('rounding_policy', ROUNDING_POLICIES, 'Rounding policy', CONFIG),
      num('taxable_value', 'Taxable value', AMOUNTS, '0.01'),
      num('cgst_rate', 'CGST rate %', RATES, '0.0001'),
      num('sgst_rate', 'SGST rate %', RATES, '0.0001'),
      num('igst_rate', 'IGST rate %', RATES, '0.0001'),
      num('cess_rate', 'Cess rate %', RATES, '0.0001'),
      num('cgst_amount', 'CGST amount', AMOUNTS, '0.01'),
      num('sgst_amount', 'SGST amount', AMOUNTS, '0.01'),
      num('igst_amount', 'IGST amount', AMOUNTS, '0.01'),
      num('cess_amount', 'Cess amount', AMOUNTS, '0.01'),
      num('total_tax', 'Total tax', AMOUNTS, '0.01'),
      num('invoice_total', 'Invoice total', AMOUNTS, '0.01'),
      num('interest_amount', 'Interest', AMOUNTS, '0.01'),
      num('late_fee_amount', 'Late fee', AMOUNTS, '0.01'),
      num('pre_deposit_amount', 'Pre-deposit', AMOUNTS, '0.01'),
      json('steps', 'Calculation steps', ANALYSIS),
      json('warnings', 'Warnings', ANALYSIS),
      text('correlation_id', 'Correlation ID', SOURCE),
    ],
  },

  // --------------------------------------------- 08 Returns & Reconciliation
  {
    key: 'registration', table: 'gst.gst_registrations', label: 'GST registrations', singular: 'Registration',
    menu: 'Returns & Reconciliation', submenu: 'Return calendar', scope: 'company',
    titleField: 'gstin',
    searchFields: ['gstin', 'trade_name', 'principal_place_of_business'],
    columns: [
      ref('company_id', 'company', 'Company', COMPANY, true),
      text('gstin', 'GSTIN', IDENTITY),
      pick('jurisdiction_code', ['IN-CENTRAL'], 'Jurisdiction', JURISDICTION, true),
      pick('registration_type', REGISTRATION_TYPES, 'Registration type', IDENTITY, true),
      pick('status', REGISTRATION_STATUSES, 'Status', WORKFLOW, true),
      date('registration_date', 'Registration date', TEMPORAL),
      date('cancellation_date', 'Cancellation date', TEMPORAL),
      text('constitution_of_business', 'Constitution of business', COMPANY),
      text('trade_name', 'Trade name', COMPANY),
      area('principal_place_of_business', 'Principal place of business', COMPANY),
      flag('is_composition', 'Composition scheme', COMPANY),
      flag('is_isd', 'Input Service Distributor', COMPANY),
      flag('is_ecommerce_operator', 'E-commerce operator', COMPANY),
      area('notes', 'Notes', CONTENT),
    ],
  },
  {
    key: 'return_filed', table: 'gst.returns_filed', label: 'Returns filed', singular: 'Return',
    menu: 'Returns & Reconciliation', submenu: 'Return calendar', scope: 'company',
    titleField: 'form',
    searchFields: ['form', 'tax_period', 'acknowledgement_number', 'status'],
    columns: [
      ref('company_id', 'company', 'Company', COMPANY, true),
      ref('registration_id', 'registration', 'GST registration', COMPANY),
      pick('jurisdiction_code', ['IN-CENTRAL'], 'Jurisdiction', JURISDICTION, true),
      pick('form', ['GSTR-1', 'GSTR-1A', 'GSTR-3B', 'GSTR-4', 'CMP-08', 'GSTR-5', 'GSTR-6', 'GSTR-7', 'GSTR-8', 'GSTR-9', 'GSTR-9C', 'GSTR-10', 'ITC-04'], 'Form', IDENTITY, true),
      text('provision', 'Statutory provision', AUTHORITY),
      text('tax_period', 'Tax period (YYYY-MM or FY)', PERIOD),
      pick('filing_frequency', ['MONTHLY', 'QUARTERLY', 'ANNUAL'], 'Filing frequency', PERIOD),
      date('due_date', 'Due date', PERIOD),
      date('filed_on', 'Filed on', WORKFLOW),
      text('acknowledgement_number', 'ARN / acknowledgement', WORKFLOW),
      pick('status', ['NOT_FILED', 'FILED', 'FILED_LATE', 'AMENDMENT_REQUIRED', 'NOTICE_RECEIVED'], 'Status', WORKFLOW),
      flag('is_nil_return', 'Nil return', WORKFLOW),
      num('outward_taxable', 'Outward taxable supplies', AMOUNTS, '0.01'),
      num('outward_zero_rated', 'Zero-rated supplies', AMOUNTS, '0.01'),
      num('outward_exempt', 'Exempt / nil supplies', AMOUNTS, '0.01'),
      num('inward_reverse_charge', 'Inward reverse charge', AMOUNTS, '0.01'),
      num('itc_claimed', 'ITC claimed', AMOUNTS, '0.01'),
      num('itc_reversed', 'ITC reversed', AMOUNTS, '0.01'),
      num('tax_payable', 'Tax payable', AMOUNTS, '0.01'),
      num('tax_paid_cash', 'Paid in cash', AMOUNTS, '0.01'),
      num('tax_paid_credit', 'Paid through credit', AMOUNTS, '0.01'),
      num('interest_paid', 'Interest paid', AMOUNTS, '0.01'),
      num('late_fee_paid', 'Late fee paid', AMOUNTS, '0.01'),
      area('notes', 'Notes', CONTENT),
    ],
  },
  {
    key: 'invoice', table: 'gst.invoices', label: 'Invoice register', singular: 'Invoice',
    menu: 'GST Calculation Engine', submenu: 'Invoice register', scope: 'company',
    titleField: 'invoice_number',
    searchFields: ['invoice_number', 'counterparty_name', 'counterparty_gstin', 'hsn_sac_code', 'e_invoice_irn', 'e_way_bill_number'],
    columns: [
      ref('company_id', 'company', 'Company', COMPANY, true),
      ref('registration_id', 'registration', 'GST registration', COMPANY),
      pick('jurisdiction_code', ['IN-CENTRAL'], 'Jurisdiction', JURISDICTION, true),
      text('invoice_number', 'Invoice number', IDENTITY),
      date('invoice_date', 'Invoice date', IDENTITY),
      pick('direction', ['OUTWARD', 'INWARD'], 'Direction', IDENTITY),
      text('counterparty_name', 'Counterparty', IDENTITY),
      text('counterparty_gstin', 'Counterparty GSTIN', IDENTITY),
      text('place_of_supply', 'Place of supply', CLASSIFICATION),
      pick('supply_type', SUPPLY_TYPES, 'Supply type', CLASSIFICATION),
      text('hsn_sac_code', 'HSN / SAC', CLASSIFICATION),
      pick('hsn_sac_type', ['HSN', 'SAC'], 'Code type', CLASSIFICATION),
      area('description', 'Description', CONTENT),
      num('taxable_value', 'Taxable value', AMOUNTS, '0.01'),
      num('cgst_rate', 'CGST %', RATES, '0.01'),
      num('sgst_rate', 'SGST / UTGST %', RATES, '0.01'),
      num('igst_rate', 'IGST %', RATES, '0.01'),
      num('cess_rate', 'Cess %', RATES, '0.01'),
      num('cgst_amount', 'CGST', AMOUNTS, '0.01'),
      num('sgst_amount', 'SGST / UTGST', AMOUNTS, '0.01'),
      num('igst_amount', 'IGST', AMOUNTS, '0.01'),
      num('cess_amount', 'Cess', AMOUNTS, '0.01'),
      num('total_tax', 'Total tax', AMOUNTS, '0.01'),
      num('invoice_total', 'Invoice total', AMOUNTS, '0.01'),
      flag('reverse_charge', 'Reverse charge', CLASSIFICATION),
      flag('is_export', 'Export', CLASSIFICATION),
      flag('is_sez', 'SEZ', CLASSIFICATION),
      flag('e_invoice_required', 'E-invoice required', WORKFLOW),
      text('e_invoice_irn', 'IRN', WORKFLOW),
      pick('e_invoice_status', ['NOT_REQUIRED', 'PENDING', 'GENERATED', 'CANCELLED'], 'E-invoice status', WORKFLOW),
      flag('e_way_bill_required', 'E-way bill required', WORKFLOW),
      text('e_way_bill_number', 'E-way bill number', WORKFLOW),
      date('e_way_bill_valid_upto', 'E-way bill valid up to', WORKFLOW),
      flag('reported_in_gstr1', 'Reported in GSTR-1', WORKFLOW),
      ref('calculation_run_id', 'calculation_run', 'Calculation run', ANALYSIS),
      area('notes', 'Notes', CONTENT),
    ],
  },
  {
    key: 'appeal', table: 'gst.appeals', label: 'Appeals', singular: 'Appeal',
    menu: 'Litigation & Appeals', submenu: 'Appeal tracker', scope: 'company',
    titleField: 'appeal_reference',
    searchFields: ['appeal_reference', 'impugned_order_reference', 'forum', 'status', 'outcome'],
    columns: [
      ref('company_id', 'company', 'Company', COMPANY, true),
      ref('registration_id', 'registration', 'GST registration', COMPANY),
      pick('jurisdiction_code', ['IN-CENTRAL'], 'Jurisdiction', JURISDICTION, true),
      ref('notice_id', 'notice', 'Arising from notice', IDENTITY),
      text('appeal_reference', 'Appeal reference', IDENTITY),
      pick('forum', APPEAL_FORUMS, 'Forum', IDENTITY, true),
      text('provision', 'Provision', AUTHORITY),
      text('impugned_order_reference', 'Impugned order', IDENTITY),
      date('impugned_order_date', 'Order date', TEMPORAL),
      date('order_communicated_date', 'Order communicated on', TEMPORAL),
      date('filed_on', 'Filed on', WORKFLOW),
      date('limitation_deadline', 'Limitation deadline', TEMPORAL),
      flag('limitation_computed', 'Limitation computed by engine', TEMPORAL),
      flag('condonation_of_delay', 'Condonation of delay sought', TEMPORAL),
      pick('status', APPEAL_STATUSES, 'Status', WORKFLOW, true),
      num('disputed_tax', 'Disputed tax', AMOUNTS, '0.01'),
      num('disputed_interest', 'Disputed interest', AMOUNTS, '0.01'),
      num('disputed_penalty', 'Disputed penalty', AMOUNTS, '0.01'),
      num('disputed_fee', 'Disputed fee', AMOUNTS, '0.01'),
      num('pre_deposit_required', 'Pre-deposit required', AMOUNTS, '0.01'),
      num('pre_deposit_paid', 'Pre-deposit paid', AMOUNTS, '0.01'),
      text('pre_deposit_provision', 'Pre-deposit provision', AUTHORITY),
      num('admitted_tax_paid', 'Admitted tax paid', AMOUNTS, '0.01'),
      json('grounds_of_appeal', 'Grounds of appeal', CONTENT),
      date('next_hearing_date', 'Next hearing', WORKFLOW),
      text('outcome', 'Outcome', WORKFLOW),
      date('outcome_date', 'Outcome date', WORKFLOW),
      pick('further_forum', APPEAL_FORUMS, 'Further forum', WORKFLOW),
      pick('review_status', REVIEW_STATUSES, 'Review status', REVIEW),
      area('notes', 'Notes', CONTENT),
    ],
  },
  {
    key: 'compliance_task', table: 'gst.compliance_tasks', label: 'Compliance tasks', singular: 'Compliance task',
    menu: 'Returns & Reconciliation', submenu: 'Compliance tasks', scope: 'company',
    titleField: 'task_type',
    searchFields: ['task_type', 'form', 'tax_period', 'acknowledgement_number'],
    columns: [
      ref('company_id', 'company', 'Company', COMPANY, true),
      ref('registration_id', 'registration', 'GST registration', COMPANY),
      pick('jurisdiction_code', ['IN-CENTRAL'], 'Jurisdiction', JURISDICTION, true),
      pick('task_type', TASK_TYPES, 'Task type', IDENTITY, true),
      text('form', 'Form', IDENTITY),
      text('provision', 'Statutory provision', AUTHORITY),
      text('tax_period', 'Tax period', PERIOD),
      date('due_date', 'Due date', PERIOD),
      pick('status', TASK_STATUSES, 'Status', WORKFLOW, true),
      date('filed_on', 'Filed on', WORKFLOW),
      text('acknowledgement_number', 'Acknowledgement number', WORKFLOW),
      num('amount_payable', 'Amount payable', AMOUNTS, '0.01'),
      num('late_fee', 'Late fee', AMOUNTS, '0.01'),
      num('interest', 'Interest', AMOUNTS, '0.01'),
      text('assigned_to', 'Assigned to', WORKFLOW),
      area('notes', 'Notes', CONTENT),
    ],
  },
  {
    key: 'reconciliation_run', table: 'gst.reconciliation_runs', label: 'Reconciliation runs', singular: 'Reconciliation',
    menu: 'Returns & Reconciliation', submenu: 'GSTR-2B reconciliation', scope: 'company',
    titleField: 'tax_period',
    searchFields: ['tax_period', 'primary_source', 'comparison_source'],
    columns: [
      ref('company_id', 'company', 'Company', COMPANY, true),
      ref('registration_id', 'registration', 'GST registration', COMPANY),
      pick('jurisdiction_code', ['IN-CENTRAL'], 'Jurisdiction', JURISDICTION, true),
      text('tax_period', 'Tax period', PERIOD),
      pick('primary_source', RECONCILIATION_SOURCES, 'Primary source', IDENTITY, true),
      pick('comparison_source', RECONCILIATION_SOURCES, 'Comparison source', IDENTITY, true),
      pick('status', ['OPEN', 'IN_PROGRESS', 'COMPLETED', 'ESCALATED'], 'Status', WORKFLOW),
      num('total_invoices', 'Total invoices', ANALYSIS, '1'),
      num('matched_count', 'Matched', ANALYSIS, '1'),
      num('mismatch_count', 'Mismatched', ANALYSIS, '1'),
      num('missing_in_2b_count', 'Missing in 2B', ANALYSIS, '1'),
      num('missing_in_books_count', 'Missing in books', ANALYSIS, '1'),
      num('itc_per_books', 'ITC per books', AMOUNTS, '0.01'),
      num('itc_per_2b', 'ITC per GSTR-2B', AMOUNTS, '0.01'),
      num('itc_difference', 'ITC difference', AMOUNTS, '0.01'),
      area('notes', 'Notes', CONTENT),
    ],
  },
  {
    key: 'reconciliation_item', table: 'gst.reconciliation_items', label: 'Reconciliation items', singular: 'Reconciliation line',
    menu: 'Returns & Reconciliation', submenu: 'GSTR-2B reconciliation', scope: 'company',
    titleField: 'invoice_number',
    searchFields: ['invoice_number', 'supplier_name', 'supplier_gstin'],
    columns: [
      ref('run_id', 'reconciliation_run', 'Reconciliation run', IDENTITY, true),
      text('supplier_name', 'Supplier name', COMPANY),
      text('supplier_gstin', 'Supplier GSTIN', COMPANY),
      text('invoice_number', 'Invoice number', IDENTITY),
      date('invoice_date', 'Invoice date', PERIOD),
      num('invoice_value', 'Invoice value', AMOUNTS, '0.01'),
      num('taxable_value_books', 'Taxable value (books)', AMOUNTS, '0.01'),
      num('taxable_value_2b', 'Taxable value (2B)', AMOUNTS, '0.01'),
      num('tax_books', 'Tax (books)', AMOUNTS, '0.01'),
      num('tax_2b', 'Tax (2B)', AMOUNTS, '0.01'),
      num('rate_books', 'Rate (books) %', RATES, '0.0001'),
      num('rate_2b', 'Rate (2B) %', RATES, '0.0001'),
      text('hsn_books', 'HSN (books)', CLASSIFICATION),
      text('hsn_2b', 'HSN (2B)', CLASSIFICATION),
      pick('status', RECONCILIATION_STATUSES, 'Status', WORKFLOW, true),
      num('difference', 'Difference', AMOUNTS, '0.01'),
      area('resolution', 'Resolution', WORKFLOW),
    ],
  },
  {
    key: 'itc_analysis', table: 'gst.itc_analyses', label: 'ITC analyses', singular: 'ITC analysis',
    menu: 'Returns & Reconciliation', submenu: 'ITC analysis', scope: 'company',
    titleField: 'invoice_reference',
    searchFields: ['invoice_reference', 'supplier_gstin', 'tax_period', 'blocked_category'],
    systemManaged: 'Produced by the Section 16 / Section 17(5) ITC engine.',
    columns: [
      ref('company_id', 'company', 'Company', COMPANY, true),
      ref('registration_id', 'registration', 'GST registration', COMPANY),
      pick('jurisdiction_code', ['IN-CENTRAL'], 'Jurisdiction', JURISDICTION, true),
      text('tax_period', 'Tax period', PERIOD),
      text('invoice_reference', 'Invoice reference', IDENTITY),
      text('supplier_gstin', 'Supplier GSTIN', COMPANY),
      num('claimed_credit', 'Claimed credit', AMOUNTS, '0.01'),
      num('eligible_credit', 'Eligible credit', AMOUNTS, '0.01'),
      num('blocked_credit', 'Blocked credit', AMOUNTS, '0.01'),
      num('reversal_required', 'Reversal required', AMOUNTS, '0.01'),
      num('conditions_satisfied', 'Conditions satisfied', ANALYSIS, '1'),
      num('conditions_total', 'Conditions tested', ANALYSIS, '1'),
      text('blocked_category', 'Blocked category', ANALYSIS),
      text('blocked_clause', 'Blocked clause', AUTHORITY),
      pick('eligibility', ELIGIBILITY, 'Eligibility', ANALYSIS, true),
      json('condition_matrix', 'Section 16(2) condition matrix', EVIDENCE),
      json('evidence_gaps', 'Evidence gaps', EVIDENCE),
      num('interest_if_reversed', 'Interest if reversed', AMOUNTS, '0.01'),
      json('provisions_applied', 'Provisions applied', AUTHORITY),
      num('confidence', 'Confidence', ANALYSIS, '0.0001'),
      pick('review_status', REVIEW_STATUSES, 'Review status', REVIEW),
      area('notes', 'Notes', CONTENT),
    ],
  },

  // ------------------------------------------------------- 09 Notice Intelligence
  {
    key: 'notice', table: 'gst.notices', label: 'Notices', singular: 'Notice',
    menu: 'Notice Intelligence', submenu: 'Notice register', scope: 'company',
    titleField: 'notice_reference',
    searchFields: ['notice_reference', 'notice_type', 'issuing_authority', 'primary_provision', 'extracted_text'],
    columns: [
      ref('company_id', 'company', 'Company', COMPANY, true),
      ref('registration_id', 'registration', 'GST registration', COMPANY),
      pick('jurisdiction_code', ['IN-CENTRAL'], 'Jurisdiction', JURISDICTION, true),
      text('notice_reference', 'Notice reference', IDENTITY),
      pick('notice_type', NOTICE_TYPES, 'Notice type', IDENTITY, true),
      text('issuing_authority', 'Issuing authority', AUTHORITY),
      text('issuing_officer_designation', 'Officer designation', AUTHORITY),
      date('notice_date', 'Notice date', TEMPORAL),
      date('served_date', 'Served date', TEMPORAL),
      date('tax_period_from', 'Tax period from', PERIOD),
      date('tax_period_to', 'Tax period to', PERIOD),
      text('primary_provision', 'Primary provision', AUTHORITY),
      date('response_due_date', 'Response due date', WORKFLOW),
      date('hearing_date', 'Hearing date', WORKFLOW),
      pick('status', NOTICE_STATUSES, 'Status', WORKFLOW, true),
      num('demand_tax', 'Demand — tax', AMOUNTS, '0.01'),
      num('demand_interest', 'Demand — interest', AMOUNTS, '0.01'),
      num('demand_penalty', 'Demand — penalty', AMOUNTS, '0.01'),
      num('total_exposure', 'Total exposure', AMOUNTS, '0.01'),
      text('limitation_rule', 'Limitation rule', AUTHORITY),
      date('limitation_expiry', 'Limitation expiry', TEMPORAL),
      flag('limitation_computed', 'Limitation computed by engine', TEMPORAL),
      ref('source_document_id', 'source_document', 'Uploaded source document', SOURCE),
      area('extracted_text', 'Extracted text', CONTENT),
      num('ocr_confidence', 'OCR confidence', ANALYSIS, '0.0001'),
      area('reply_draft', 'Draft reply', CONTENT),
      pick('review_status', REVIEW_STATUSES, 'Review status', REVIEW),
      area('notes', 'Notes', CONTENT),
    ],
  },
  {
    key: 'notice_allegation', table: 'gst.notice_allegations', label: 'Allegations', singular: 'Allegation',
    menu: 'Notice Intelligence', submenu: 'Allegation matrix', scope: 'company',
    titleField: 'allegation_summary',
    searchFields: ['allegation_summary', 'provision', 'department_position', 'assessee_position'],
    columns: [
      ref('notice_id', 'notice', 'Notice', IDENTITY, true),
      num('allegation_number', 'Allegation number', IDENTITY, '1'),
      text('provision', 'Provision', AUTHORITY),
      text('rule', 'Rule', AUTHORITY),
      text('notification', 'Notification', AUTHORITY),
      area('allegation_summary', 'Allegation', CONTENT),
      num('disputed_tax', 'Disputed tax', AMOUNTS, '0.01'),
      num('disputed_interest', 'Disputed interest', AMOUNTS, '0.01'),
      num('disputed_penalty', 'Disputed penalty', AMOUNTS, '0.01'),
      text('tax_period', 'Tax period', PERIOD),
      area('department_position', 'Department position', ANALYSIS),
      area('assessee_position', 'Assessee position', ANALYSIS),
      json('evidence_required', 'Evidence required', EVIDENCE),
      pick('defence_strength', DEFENCE_STRENGTH, 'Defence strength', ANALYSIS),
      pick('remedy_key', REMEDIES, 'Matched remedy', ANALYSIS),
    ],
  },
  {
    key: 'remedy_analysis', table: 'gst.remedy_analyses', label: 'Remedy analyses', singular: 'Remedy analysis',
    menu: 'Legal Research & Remedies', submenu: 'Remedy analyses', scope: 'company',
    titleField: 'problem',
    searchFields: ['problem', 'available_remedy', 'draft_response', 'facts_established'],
    systemManaged: 'Produced by the remedy research engine; every part of the specification output is stored.',
    columns: [
      ref('company_id', 'company', 'Company', COMPANY),
      ref('notice_id', 'notice', 'Related notice', IDENTITY),
      pick('jurisdiction_code', ['IN-CENTRAL'], 'Jurisdiction', JURISDICTION, true),
      pick('problem', REMEDIES, 'Problem', IDENTITY, true),
      pick('remedy_category', REMEDY_CATEGORIES, 'Remedy category', IDENTITY, true),
      json('applicable_provisions', 'Applicable provisions', AUTHORITY),
      json('applicable_rules', 'Applicable rules', AUTHORITY),
      json('notifications', 'Notifications', AUTHORITY),
      json('circulars', 'Circulars', AUTHORITY),
      json('judgments', 'Relevant judgments', AUTHORITY),
      area('facts_established', 'Facts established', ANALYSIS),
      json('missing_evidence', 'Missing evidence', EVIDENCE),
      area('available_remedy', 'Available remedy', ANALYSIS),
      json('eligibility_conditions', 'Eligibility conditions', ANALYSIS),
      text('limitation_rule', 'Limitation rule', AUTHORITY),
      text('limitation_period', 'Limitation period', TEMPORAL),
      date('limitation_expiry', 'Limitation expiry', TEMPORAL),
      num('estimated_exposure', 'Estimated exposure', AMOUNTS, '0.01'),
      num('pre_deposit', 'Pre-deposit', AMOUNTS, '0.01'),
      json('risks_and_counterarguments', 'Risks and counterarguments', ANALYSIS),
      json('required_documents', 'Required documents', EVIDENCE),
      area('draft_response', 'Draft response', CONTENT),
      pick('forum', APPEAL_FORUMS, 'Forum', AUTHORITY),
      num('confidence', 'Confidence', ANALYSIS, '0.0001'),
      pick('review_status', REVIEW_STATUSES, 'Review status', REVIEW),
    ],
  },

  // ------------------------------------------------- 06 Legal Research & Remedies
  {
    key: 'research_run', table: 'gst.research_runs', label: 'Research runs', singular: 'Research run',
    menu: 'Legal Research & Remedies', submenu: 'Research runs', scope: 'jurisdiction',
    titleField: 'question',
    searchFields: ['question', 'answer', 'correlation_id'],
    systemManaged: 'Created by the AI GST research engine.',
    columns: [
      ref('company_id', 'company', 'Company', COMPANY),
      pick('jurisdiction_code', ['IN-CENTRAL'], 'Jurisdiction', JURISDICTION, true),
      area('question', 'Research question', IDENTITY),
      date('as_of_date', 'Law as of date', TEMPORAL),
      pick('status', RESEARCH_STATUSES, 'Status', WORKFLOW, true),
      area('answer', 'Answer', CONTENT),
      json('answer_parts', 'Structured answer parts', CONTENT),
      num('retrieved_chunks', 'Retrieved chunks', RAG, '1'),
      num('citations_count', 'Citations', RAG, '1'),
      num('confidence', 'Confidence', ANALYSIS, '0.0001'),
      json('unresolved_conflicts', 'Unresolved conflicts', ANALYSIS),
      text('model_id', 'Model', SOURCE),
      text('correlation_id', 'Correlation ID', SOURCE),
      area('error', 'Error', WORKFLOW),
      pick('review_status', REVIEW_STATUSES, 'Review status', REVIEW),
    ],
  },
  {
    key: 'research_citation', table: 'gst.research_citations', label: 'Research citations', singular: 'Citation',
    menu: 'Legal Research & Remedies', submenu: 'Research citations', scope: 'national',
    titleField: 'citation_text',
    searchFields: ['citation_text', 'citation_type'],
    systemManaged: 'Every citation the research engine relied on, with its authority level and verification flag.',
    readOnly: true,
    columns: [
      ref('run_id', 'research_run', 'Research run', IDENTITY, true),
      num('ordinal', 'Ordinal', IDENTITY, '1'),
      pick('citation_type', ['ACT', 'SECTION', 'RULE', 'NOTIFICATION', 'CIRCULAR', 'JUDGMENT', 'TRIBUNAL_DECISION', 'ADVANCE_RULING', 'GAZETTE', 'PUBLISHED_PASSAGE', 'ORGANISATION_DOCUMENT'], 'Citation type', IDENTITY, true),
      area('citation_text', 'Citation', CONTENT),
      ref('document_id', 'legal_document', 'Legal document', SOURCE),
      ref('provision_id', 'legal_provision', 'Provision', SOURCE),
      ref('case_law_id', 'case_law', 'Judgment', SOURCE),
      num('authority_level', 'Authority level', AUTHORITY, '1'),
      pick('legal_effect', LEGAL_EFFECTS, 'Legal effect', AUTHORITY),
      num('relevance', 'Relevance', RAG, '0.0001'),
      flag('verified', 'Verified against source', WORKFLOW),
    ],
  },

  // ------------------------------------------------- 11 Automatic Legal Updates
  {
    key: 'update_queue', table: 'gst.update_queue', label: 'Update queue', singular: 'Update',
    menu: 'Automatic Legal Updates', submenu: 'Update queue', scope: 'jurisdiction',
    titleField: 'title',
    searchFields: ['title', 'external_url', 'reference_number', 'diff_summary', 'impact_summary'],
    systemManaged: 'Populated by the source monitor; state transitions are recorded in update events.',
    columns: [
      ref('source_id', 'legal_source', 'Legal source', SOURCE, true),
      pick('jurisdiction_code', ['IN-CENTRAL'], 'Jurisdiction', JURISDICTION, true),
      text('external_url', 'External URL', SOURCE),
      text('content_hash', 'Content hash', SOURCE),
      text('previous_content_hash', 'Previous content hash', SOURCE),
      pick('state', UPDATE_STATES, 'State', WORKFLOW, true),
      pick('event_type', UPDATE_EVENT_TYPES, 'Event type', WORKFLOW, true),
      pick('priority', UPDATE_PRIORITIES, 'Priority', WORKFLOW, true),
      pick('document_kind', DOCUMENT_KINDS, 'Document kind', IDENTITY),
      text('title', 'Title', IDENTITY),
      text('reference_number', 'Reference number', IDENTITY),
      date('original_date', 'Original date', TEMPORAL),
      date('effective_from', 'Effective from', TEMPORAL),
      text('parser_status', 'Parser status', WORKFLOW),
      area('parser_error', 'Parser error', WORKFLOW),
      ref('target_document_id', 'legal_document', 'Target legal document', IDENTITY),
      ref('target_version_id', 'legal_document_version', 'Target version', IDENTITY),
      area('diff_summary', 'Diff summary', CONTENT),
      area('impact_summary', 'Impact summary', ANALYSIS),
      json('impacted_provisions', 'Impacted provisions', ANALYSIS),
      json('impacted_companies', 'Impacted companies', ANALYSIS),
      ref('review_case_id', 'review_case', 'Review case', REVIEW),
      area('notes', 'Notes', CONTENT),
    ],
  },
  {
    key: 'update_event', table: 'gst.update_events', label: 'Update events', singular: 'Update event',
    menu: 'Automatic Legal Updates', submenu: 'Publication states', scope: 'national',
    titleField: 'to_state',
    searchFields: ['to_state', 'from_state', 'actor', 'detail'],
    systemManaged: 'Append-only state machine history.',
    readOnly: true,
    columns: [
      ref('queue_id', 'update_queue', 'Update', IDENTITY, true),
      pick('from_state', UPDATE_STATES, 'From state', WORKFLOW),
      pick('to_state', UPDATE_STATES, 'To state', WORKFLOW, true),
      pick('event_type', UPDATE_EVENT_TYPES, 'Event type', WORKFLOW, true),
      text('actor', 'Actor', WORKFLOW),
      area('detail', 'Detail', CONTENT),
    ],
  },

  // ------------------------------------------------- 12 Auditor & Expert Panel
  {
    key: 'expert_profile', table: 'gst.expert_profiles', label: 'Expert profiles', singular: 'Expert',
    menu: 'Auditor & Expert Panel', submenu: 'Expert profiles', scope: 'national',
    titleField: 'display_name',
    searchFields: ['display_name', 'membership_number', 'bar_council_number', 'category'],
    columns: [
      text('display_name', 'Name', IDENTITY),
      pick('category', EXPERT_CATEGORIES, 'Category', IDENTITY, true),
      text('membership_number', 'Membership number', IDENTITY),
      text('bar_council_number', 'Bar council number', IDENTITY),
      json('jurisdiction_codes', 'Jurisdictions of practice', JURISDICTION),
      json('specialisations', 'Specialisations', IDENTITY),
      num('years_of_practice', 'Years of practice', IDENTITY, '1'),
      pick('verification_status', EXPERT_VERIFICATION, 'Verification status', WORKFLOW, true),
      json('conflict_declarations', 'Conflict declarations', REVIEW),
      flag('active', 'Active', WORKFLOW),
      area('notes', 'Notes', CONTENT),
    ],
  },
  {
    key: 'review_case', table: 'gst.review_cases', label: 'Review cases', singular: 'Review case',
    menu: 'Auditor & Expert Panel', submenu: 'Review cases', scope: 'company',
    titleField: 'title',
    searchFields: ['title', 'review_type', 'decision_notes'],
    columns: [
      pick('review_type', REVIEW_TYPES, 'Review type', IDENTITY, true),
      text('title', 'Title', IDENTITY),
      text('subject_table', 'Subject table', IDENTITY),
      text('subject_id', 'Subject record ID', IDENTITY),
      ref('company_id', 'company', 'Company', COMPANY),
      num('priority', 'Priority', WORKFLOW, '1'),
      pick('status', REVIEW_STATUSES, 'Status', WORKFLOW, true),
      ref('assigned_expert_id', 'expert_profile', 'Assigned expert', REVIEW),
      text('requested_by', 'Requested by', WORKFLOW),
      text('decision', 'Decision', REVIEW),
      area('decision_notes', 'Decision notes', REVIEW),
    ],
  },
  {
    key: 'expert_review', table: 'gst.expert_reviews', label: 'Expert reviews', singular: 'Expert review',
    menu: 'Auditor & Expert Panel', submenu: 'Expert reviews', scope: 'national',
    titleField: 'decision',
    searchFields: ['decision', 'comments', 'certification_reference'],
    columns: [
      ref('review_case_id', 'review_case', 'Review case', IDENTITY, true),
      ref('expert_id', 'expert_profile', 'Expert', REVIEW, true),
      pick('decision', REVIEW_DECISIONS, 'Decision', REVIEW, true),
      area('comments', 'Comments', REVIEW),
      json('conditions', 'Conditions', REVIEW),
      flag('conflict_declared', 'Conflict declared', REVIEW),
      area('conflict_detail', 'Conflict detail', REVIEW),
      text('certification_reference', 'Certification reference', REVIEW),
    ],
  },

  // --------------------------------------------- 14 Audit & Validation Reports
  {
    key: 'audit_run', table: 'gst.audit_runs', label: 'Audit runs', singular: 'Audit run',
    menu: 'Audit & Validation Reports', submenu: 'Audit runs', scope: 'company',
    titleField: 'audit_profile',
    searchFields: ['audit_profile', 'scope'],
    columns: [
      ref('company_id', 'company', 'Company', COMPANY),
      pick('audit_profile', AUDIT_PROFILES, 'Audit profile', IDENTITY, true),
      area('scope', 'Scope', IDENTITY),
      date('tax_period_from', 'Tax period from', PERIOD),
      date('tax_period_to', 'Tax period to', PERIOD),
      pick('status', ['OPEN', 'RUNNING', 'COMPLETED', 'FAILED'], 'Status', WORKFLOW, true),
      num('checks_run', 'Checks run', ANALYSIS, '1'),
      num('findings_open', 'Open findings', ANALYSIS, '1'),
      num('findings_high', 'High or critical findings', ANALYSIS, '1'),
      area('notes', 'Notes', CONTENT),
    ],
  },
  {
    key: 'audit_finding', table: 'gst.audit_findings', label: 'Audit findings', singular: 'Finding',
    menu: 'Audit & Validation Reports', submenu: 'Audit findings', scope: 'company',
    titleField: 'check_label',
    searchFields: ['check_label', 'check_key', 'observation', 'recommendation', 'dimension'],
    systemManaged: 'Produced by the 100-dimension audit engine.',
    columns: [
      ref('run_id', 'audit_run', 'Audit run', IDENTITY, true),
      text('dimension_group', 'Dimension group', ANALYSIS),
      text('dimension', 'Dimension', ANALYSIS),
      text('check_key', 'Check key', IDENTITY),
      area('check_label', 'Check', IDENTITY),
      pick('severity', FINDING_SEVERITIES, 'Severity', WORKFLOW, true),
      pick('status', FINDING_STATUSES, 'Status', WORKFLOW, true),
      text('provision', 'Provision', AUTHORITY),
      text('rule', 'Rule', AUTHORITY),
      text('notification', 'Notification', AUTHORITY),
      area('observation', 'Observation', ANALYSIS),
      num('quantified_amount', 'Quantified amount', AMOUNTS, '0.01'),
      json('evidence', 'Evidence', EVIDENCE),
      area('recommendation', 'Recommendation', ANALYSIS),
      num('confidence', 'Confidence', ANALYSIS, '0.0001'),
      ref('review_case_id', 'review_case', 'Review case', REVIEW),
    ],
  },
  {
    key: 'audit_event', table: 'gst.audit_events', label: 'Audit event log', singular: 'Audit event',
    menu: 'Audit & Validation Reports', submenu: 'Audit event log', scope: 'company',
    titleField: 'action',
    searchFields: ['action', 'actor', 'entity_type', 'correlation_id'],
    systemManaged: 'Append-only. Every tool call records tool name, actor, company scope, arguments hash, result status and correlation ID.',
    readOnly: true,
    columns: [
      text('actor', 'Actor', WORKFLOW),
      text('action', 'Action', WORKFLOW),
      text('entity_type', 'Entity type', IDENTITY),
      text('entity_id', 'Entity ID', IDENTITY),
      ref('company_id', 'company', 'Company', COMPANY),
      text('jurisdiction_code', 'Jurisdiction', JURISDICTION),
      text('correlation_id', 'Correlation ID', SOURCE),
      text('arguments_hash', 'Arguments hash', SOURCE),
      pick('result_status', RESULT_STATUS, 'Result status', WORKFLOW),
      json('detail', 'Detail', CONTENT),
    ],
  },

  // ------------------------------------------------- 15 Engine Configuration
  {
    key: 'knowledge_entity', table: 'gst.knowledge_entities', label: 'Knowledge entities', singular: 'Knowledge entity',
    menu: 'Engine Configuration', submenu: 'Knowledge graph', scope: 'national',
    titleField: 'label',
    searchFields: ['label', 'entity_key', 'entity_type'],
    columns: [
      pick('entity_type', KNOWLEDGE_ENTITY_TYPES, 'Entity type', GRAPH, true),
      text('entity_key', 'Entity key', GRAPH),
      text('label', 'Label', GRAPH),
      ref('document_id', 'legal_document', 'Legal document', GRAPH),
      ref('provision_id', 'legal_provision', 'Provision', GRAPH),
      ref('case_law_id', 'case_law', 'Judgment', GRAPH),
      ref('classification_id', 'classification', 'Classification', GRAPH),
      ref('rate_id', 'tax_rate', 'Rate', GRAPH),
      json('attributes', 'Attributes', GRAPH),
    ],
  },
  {
    key: 'knowledge_edge', table: 'gst.knowledge_edges', label: 'Knowledge edges', singular: 'Knowledge edge',
    menu: 'Engine Configuration', submenu: 'Knowledge graph', scope: 'national',
    titleField: 'relation_type',
    searchFields: ['relation_type', 'evidence'],
    columns: [
      ref('from_entity_id', 'knowledge_entity', 'From entity', GRAPH, true),
      ref('to_entity_id', 'knowledge_entity', 'To entity', GRAPH, true),
      pick('relation_type', KNOWLEDGE_RELATION_TYPES, 'Relation', GRAPH, true),
      num('weight', 'Weight', GRAPH, '0.0001'),
      area('evidence', 'Evidence', EVIDENCE),
    ],
  },
  {
    key: 'rag_document', table: 'gst.rag_documents', label: 'RAG documents', singular: 'RAG document',
    menu: 'Engine Configuration', submenu: 'RAG configuration', scope: 'national',
    titleField: 'title',
    searchFields: ['title', 'citation', 'document_class'],
    columns: [
      pick('document_class', RAG_DOCUMENT_CLASSES, 'Document class', RAG, true),
      ref('legal_document_id', 'legal_document', 'Legal document', RAG),
      ref('provision_id', 'legal_provision', 'Provision', RAG),
      ref('case_law_id', 'case_law', 'Judgment', RAG),
      ref('company_id', 'company', 'Company (tenant-private class only)', COMPANY),
      text('title', 'Title', RAG),
      text('citation', 'Citation', RAG),
      num('authority_level', 'Authority level', AUTHORITY, '1'),
      pick('legal_effect', LEGAL_EFFECTS, 'Legal effect', AUTHORITY),
      pick('publication_status', PUBLICATION_STATUSES, 'Publication status', WORKFLOW),
      pick('verification_status', VERIFICATION_STATUSES, 'Verification status', WORKFLOW),
      date('as_of_date', 'Law as of date', TEMPORAL),
      num('chunk_count', 'Chunks', RAG, '1'),
      pick('embedding_status', EMBEDDING_STATUS, 'Embedding status', RAG),
    ],
  },
  {
    key: 'rag_chunk', table: 'gst.rag_chunks', label: 'RAG chunks', singular: 'Chunk',
    menu: 'Engine Configuration', submenu: 'RAG configuration', scope: 'national',
    titleField: 'heading',
    searchFields: ['heading', 'content'],
    columns: [
      ref('rag_document_id', 'rag_document', 'RAG document', RAG, true),
      num('ordinal', 'Ordinal', RAG, '1'),
      text('heading', 'Heading', RAG),
      area('content', 'Content', RAG),
      num('token_count', 'Token count', RAG, '1'),
      text('content_hash', 'Content hash', SOURCE),
      json('metadata', 'Metadata', RAG),
    ],
  },
  {
    key: 'rag_retrieval_log', table: 'gst.rag_retrieval_log', label: 'Retrieval log', singular: 'Retrieval',
    menu: 'Engine Configuration', submenu: 'RAG configuration', scope: 'national',
    titleField: 'query_text',
    searchFields: ['query_text', 'correlation_id'],
    systemManaged: 'Every hybrid retrieval, with its filters and relevance threshold.',
    readOnly: true,
    columns: [
      area('query_text', 'Query', RAG),
      pick('document_class_filter', RAG_DOCUMENT_CLASSES, 'Document class filter', RAG),
      text('jurisdiction_filter', 'Jurisdiction filter', JURISDICTION),
      date('as_of_date', 'Law as of date', TEMPORAL),
      num('top_k', 'Top K', RAG, '1'),
      num('returned_chunks', 'Returned chunks', RAG, '1'),
      num('min_relevance', 'Minimum relevance', RAG, '0.0001'),
      flag('hybrid', 'Hybrid retrieval', RAG),
      text('correlation_id', 'Correlation ID', SOURCE),
      num('latency_ms', 'Latency (ms)', RAG, '1'),
    ],
  },
  {
    key: 'mcp_invocation', table: 'gst.mcp_tool_invocations', label: 'MCP invocations', singular: 'Invocation',
    menu: 'MCP Integrations', submenu: 'Invocation log', scope: 'company',
    titleField: 'tool_name',
    searchFields: ['tool_name', 'actor', 'correlation_id', 'arguments_summary'],
    systemManaged: 'Every tool call records tool name, actor, company scope, arguments hash, result status and correlation ID.',
    readOnly: true,
    columns: [
      text('tool_name', 'Tool name', IDENTITY),
      text('actor', 'Actor', WORKFLOW),
      ref('company_id', 'company', 'Company scope', COMPANY),
      text('jurisdiction_code', 'Jurisdiction', JURISDICTION),
      text('arguments_hash', 'Arguments hash', SOURCE),
      area('arguments_summary', 'Arguments summary', SOURCE),
      pick('result_status', RESULT_STATUS, 'Result status', WORKFLOW),
      pick('side_effect', SIDE_EFFECTS, 'Side effect', WORKFLOW),
      flag('guarded', 'Guarded tool', WORKFLOW),
      flag('dual_control_applied', 'Dual control applied', WORKFLOW),
      text('correlation_id', 'Correlation ID', SOURCE),
      num('latency_ms', 'Latency (ms)', WORKFLOW, '1'),
      area('error', 'Error', WORKFLOW),
    ],
  },
  {
    key: 'requirement', table: 'gst.requirement_traceability', label: 'Requirement traceability', singular: 'Requirement',
    menu: 'Engine Configuration', submenu: 'Requirement traceability', scope: 'national',
    titleField: 'requirement_id',
    searchFields: ['requirement_id', 'main_menu', 'submenu', 'heading', 'parameter', 'database_table', 'api_endpoint', 'validation_rule', 'test_case'],
    systemManaged: 'Derived from the 15 menus and the field dictionary, so every declared field traces to a table, an endpoint and a test.',
    readOnly: true,
    columns: [
      text('requirement_id', 'Requirement ID', IDENTITY),
      text('main_menu', 'Main menu', IDENTITY),
      text('submenu', 'Submenu', IDENTITY),
      text('heading', 'Heading', IDENTITY),
      area('parameter', 'Parameters / fields', CONTENT),
      text('database_table', 'Database table', SOURCE),
      text('api_endpoint', 'API endpoint', SOURCE),
      area('validation_rule', 'Validation rule', WORKFLOW),
      area('ai_integration', 'AI integration', ANALYSIS),
      area('test_case', 'Test case', WORKFLOW),
      pick('priority', ['Critical', 'High', 'Medium'], 'Priority', WORKFLOW),
      pick('status', ['Complete', 'In progress', 'Planned'], 'Status', WORKFLOW),
      text('reviewer', 'Reviewer', REVIEW),
      area('evidence', 'Evidence', EVIDENCE),
    ],
  },
  {
    key: 'engine_config', table: 'gst.engine_config', label: 'Engine configuration', singular: 'Configuration',
    menu: 'Engine Configuration', submenu: 'Engine settings', scope: 'national',
    titleField: 'engine_version',
    searchFields: ['engine_version', 'rounding_policy'],
    columns: [
      text('engine_version', 'Engine version', CONFIG),
      text('default_jurisdiction_code', 'Default jurisdiction', CONFIG),
      pick('rounding_policy', ROUNDING_POLICIES, 'Rounding policy', CONFIG, true),
      num('rate_decimal_places', 'Rate decimal places', CONFIG, '1'),
      num('amount_decimal_places', 'Amount decimal places', CONFIG, '1'),
      num('interest_rate_percent', 'Interest rate % (Section 50)', CONFIG, '0.001'),
      num('undue_refund_interest_percent', 'Undue refund interest % (Section 50 proviso)', CONFIG, '0.001'),
      num('itc_time_limit_months', 'ITC time limit (months)', CONFIG, '1'),
      flag('require_expert_approval', 'Require expert approval before advice', CONFIG),
      flag('surface_agent_disagreement', 'Surface agent disagreement', CONFIG),
      flag('publish_only_approved', 'Publish only approved versions', CONFIG),
      num('rag_top_k', 'RAG top K', CONFIG, '1'),
      num('rag_min_relevance', 'RAG minimum relevance', CONFIG, '0.0001'),
      num('embedding_dimension', 'Embedding dimension', CONFIG, '1'),
      flag('mcp_guarded_dual_control', 'Guarded MCP tools require dual control', CONFIG),
      flag('historical_law_shown_as_current', 'Historical law shown as current', CONFIG),
    ],
  },
]

const BY_KEY = new Map(ENTITIES.map((entity) => [entity.key, entity]))

export function getEntity(key: string): EntitySpec | undefined {
  return BY_KEY.get(key)
}

export function entitiesForMenu(menu: string): EntitySpec[] {
  return ENTITIES.filter((entity) => entity.menu === menu)
}

export function fieldsByColumn(entity: EntitySpec): Record<string, FieldSpec> {
  return Object.fromEntries(entity.columns.map((field) => [field.column, field]))
}

/** Pre-deposit percentages exposed to the litigation views. */
export const PRE_DEPOSIT_BY_FORUM: Record<string, number> = {
  APPELLATE_AUTHORITY_S107: PRE_DEPOSIT.appellateAuthorityPercent,
  APPELLATE_TRIBUNAL_S112: PRE_DEPOSIT.appellateTribunalPercent,
  HIGH_COURT_S117: PRE_DEPOSIT.highCourtPercent,
  SUPREME_COURT_S118: PRE_DEPOSIT.supremeCourtPercent,
}

export { APPEAL_STATUSES, RISK_LEVELS }
