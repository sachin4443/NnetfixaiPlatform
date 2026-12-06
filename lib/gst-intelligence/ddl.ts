import { oncePerDatabase } from '@/lib/db/tenant-context'
import { sql } from 'drizzle-orm'
import { db } from '@/lib/db/index'

/**
 * The `gst` schema.
 *
 * The specification mandates a dedicated schema rather than the public one, and
 * that is also what makes the module safe: the public schema already carries
 * `jurisdictions`, `knowledge_entities`, `knowledge_edges`, `case_law` and
 * `audit_events` from the property engine. Keeping GST in its own namespace
 * means the two engines can never collide on a table name or a foreign key.
 *
 * Every table carries `owner_user_id` so the per-user scoping the rest of the
 * project relies on works identically here. Company-scoped tables point at
 * `organization_master_companies(id)`, which is the organisation master the
 * command center already maintains — GST registrations, notices, returns and
 * reconciliations therefore attach to a real company record rather than a
 * free-text name.
 *
 * The DDL is idempotent and runs lazily on first use, matching the pattern the
 * organisation master and property engine already follow.
 */

const ensuredFor = new Map<string, Promise<void>>()

/** Tables created in dependency order so every foreign key resolves on first run. */
const STATEMENTS: ReturnType<typeof sql>[] = [
  sql`CREATE SCHEMA IF NOT EXISTS gst`,

  // pgvector backs the RAG embedding store. Neon ships it; the guard keeps the
  // module usable on a database where the extension has not been enabled.
  sql`DO $$ BEGIN CREATE EXTENSION IF NOT EXISTS vector; EXCEPTION WHEN OTHERS THEN NULL; END $$`,

  // ------------------------------------------------------------- jurisdiction

  sql`CREATE TABLE IF NOT EXISTS gst.jurisdictions (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_user_id text NOT NULL,
    jurisdiction_code text NOT NULL,
    name text NOT NULL,
    jurisdiction_type text NOT NULL,
    gst_state_code text,
    has_legislature boolean NOT NULL DEFAULT false,
    local_tax_head text NOT NULL DEFAULT 'SGST',
    sgst_act text,
    historical_vat_law text,
    official_website text,
    monitoring_enabled boolean NOT NULL DEFAULT false,
    robots_and_terms_reviewed boolean NOT NULL DEFAULT false,
    source_coverage text NOT NULL DEFAULT 'NOT_ASSESSED',
    coverage_notes text,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (owner_user_id, jurisdiction_code)
  )`,
  // Child tables reference jurisdiction_code alone, so PostgreSQL needs a unique
  // key on that column before any REFERENCES gst.jurisdictions(jurisdiction_code).
  sql`CREATE UNIQUE INDEX IF NOT EXISTS gst_jurisdictions_code_uq ON gst.jurisdictions (jurisdiction_code)`,

  sql`CREATE TABLE IF NOT EXISTS gst.legal_sources (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_user_id text NOT NULL,
    source_code text NOT NULL,
    name text NOT NULL,
    authority text NOT NULL,
    jurisdiction_code text NOT NULL REFERENCES gst.jurisdictions(jurisdiction_code) ON DELETE CASCADE,
    source_type text NOT NULL,
    base_url text NOT NULL,
    access_method text NOT NULL,
    monitoring_cadence text,
    reliability text NOT NULL DEFAULT 'PRIMARY',
    robots_txt_permits boolean,
    terms_reviewed boolean NOT NULL DEFAULT false,
    last_checked_at timestamptz,
    last_change_at timestamptz,
    health text NOT NULL DEFAULT 'UNKNOWN',
    notes text,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (owner_user_id, source_code)
  )`,

  // ------------------------------------------------------- document lineage

  sql`CREATE TABLE IF NOT EXISTS gst.source_documents (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_user_id text NOT NULL,
    source_id uuid NOT NULL REFERENCES gst.legal_sources(id) ON DELETE CASCADE,
    jurisdiction_code text NOT NULL REFERENCES gst.jurisdictions(jurisdiction_code) ON DELETE CASCADE,
    external_url text,
    document_hash text,
    content_hash text,
    retrieved_at timestamptz NOT NULL DEFAULT now(),
    http_status integer,
    retrieval_method text,
    raw_text text,
    verification_status text NOT NULL DEFAULT 'UNVERIFIED',
    notes text,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
  )`,

  sql`CREATE TABLE IF NOT EXISTS gst.legal_documents (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_user_id text NOT NULL,
    document_code text NOT NULL,
    title text NOT NULL,
    document_kind text NOT NULL,
    jurisdiction_code text NOT NULL REFERENCES gst.jurisdictions(jurisdiction_code) ON DELETE CASCADE,
    statutory_family text,
    authority_level integer,
    legal_effect text,
    issuing_authority text,
    reference_number text,
    gazette_notification_number text,
    original_date date,
    commencement_date date,
    effective_from date,
    effective_to date,
    current_version_id uuid,
    is_current boolean NOT NULL DEFAULT true,
    publication_status text NOT NULL DEFAULT 'DRAFT',
    verification_status text NOT NULL DEFAULT 'UNVERIFIED',
    source_document_id uuid REFERENCES gst.source_documents(id) ON DELETE SET NULL,
    summary text,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (owner_user_id, document_code)
  )`,

  sql`CREATE TABLE IF NOT EXISTS gst.legal_document_versions (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_user_id text NOT NULL,
    document_id uuid NOT NULL REFERENCES gst.legal_documents(id) ON DELETE CASCADE,
    version_number integer NOT NULL,
    version_label text,
    effective_from date NOT NULL,
    effective_to date,
    source_document_id uuid REFERENCES gst.source_documents(id) ON DELETE SET NULL,
    content_hash text,
    full_text text,
    change_summary text,
    verification_status text NOT NULL DEFAULT 'UNVERIFIED',
    publication_status text NOT NULL DEFAULT 'DRAFT',
    approved_by uuid,
    approved_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (document_id, version_number)
  )`,

  // ------------------------------------------------------------- provisions

  sql`CREATE TABLE IF NOT EXISTS gst.legal_provisions (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_user_id text NOT NULL,
    provision_reference text NOT NULL,
    provision_type text NOT NULL,
    document_id uuid NOT NULL REFERENCES gst.legal_documents(id) ON DELETE CASCADE,
    jurisdiction_code text NOT NULL REFERENCES gst.jurisdictions(jurisdiction_code) ON DELETE CASCADE,
    heading text,
    chapter text,
    parent_provision_id uuid REFERENCES gst.legal_provisions(id) ON DELETE SET NULL,
    ordinal integer,
    current_version_id uuid,
    is_current boolean NOT NULL DEFAULT true,
    source_text_status text NOT NULL DEFAULT 'PENDING_INGESTION',
    provenance text NOT NULL DEFAULT 'CORE_REGISTER',
    notes text,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (owner_user_id, provision_reference, jurisdiction_code)
  )`,

  sql`CREATE TABLE IF NOT EXISTS gst.provision_versions (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_user_id text NOT NULL,
    provision_id uuid NOT NULL REFERENCES gst.legal_provisions(id) ON DELETE CASCADE,
    version_number integer NOT NULL,
    effective_from date NOT NULL,
    effective_to date,
    operative_text text,
    source_document_version_id uuid REFERENCES gst.legal_document_versions(id) ON DELETE SET NULL,
    content_hash text,
    change_type text,
    change_summary text,
    verification_status text NOT NULL DEFAULT 'UNVERIFIED',
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (provision_id, version_number)
  )`,

  sql`CREATE TABLE IF NOT EXISTS gst.amendments (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_user_id text NOT NULL,
    amending_document_id uuid NOT NULL REFERENCES gst.legal_documents(id) ON DELETE CASCADE,
    amended_document_id uuid REFERENCES gst.legal_documents(id) ON DELETE CASCADE,
    amended_provision_id uuid REFERENCES gst.legal_provisions(id) ON DELETE CASCADE,
    jurisdiction_code text NOT NULL REFERENCES gst.jurisdictions(jurisdiction_code) ON DELETE CASCADE,
    amendment_type text NOT NULL,
    effective_from date,
    effective_to date,
    retrospective boolean NOT NULL DEFAULT false,
    before_text text,
    after_text text,
    diff_summary text,
    review_status text NOT NULL DEFAULT 'PENDING',
    reviewed_by uuid,
    reviewed_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
  )`,

  sql`CREATE TABLE IF NOT EXISTS gst.legal_relationships (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_user_id text NOT NULL,
    from_document_id uuid REFERENCES gst.legal_documents(id) ON DELETE CASCADE,
    to_document_id uuid REFERENCES gst.legal_documents(id) ON DELETE CASCADE,
    from_provision_id uuid REFERENCES gst.legal_provisions(id) ON DELETE CASCADE,
    to_provision_id uuid REFERENCES gst.legal_provisions(id) ON DELETE CASCADE,
    relationship_type text NOT NULL,
    jurisdiction_code text REFERENCES gst.jurisdictions(jurisdiction_code) ON DELETE CASCADE,
    confidence numeric(5,4),
    evidence text,
    notes text,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
  )`,

  // --------------------------------------------------------------- case law

  sql`CREATE TABLE IF NOT EXISTS gst.case_law (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_user_id text NOT NULL,
    citation text NOT NULL,
    case_name text NOT NULL,
    court text NOT NULL,
    bench_strength text,
    judgment_date date,
    decision_number text,
    jurisdiction_code text REFERENCES gst.jurisdictions(jurisdiction_code) ON DELETE SET NULL,
    statutory_family text,
    provisions_considered text,
    headnote text,
    ratio text,
    outcome text,
    precedential_value text NOT NULL DEFAULT 'PERSUASIVE',
    treatment text NOT NULL DEFAULT 'GOOD_LAW',
    source_document_id uuid REFERENCES gst.source_documents(id) ON DELETE SET NULL,
    verification_status text NOT NULL DEFAULT 'UNVERIFIED',
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (owner_user_id, citation)
  )`,

  sql`CREATE TABLE IF NOT EXISTS gst.case_law_citations (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_user_id text NOT NULL,
    citing_case_id uuid NOT NULL REFERENCES gst.case_law(id) ON DELETE CASCADE,
    cited_case_id uuid NOT NULL REFERENCES gst.case_law(id) ON DELETE CASCADE,
    cited_provision_id uuid REFERENCES gst.legal_provisions(id) ON DELETE SET NULL,
    citation_context text,
    treatment text NOT NULL DEFAULT 'FOLLOWED',
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (citing_case_id, cited_case_id, treatment)
  )`,

  // ------------------------------------------------------- classification

  sql`CREATE TABLE IF NOT EXISTS gst.hsn_sac_classifications (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_user_id text NOT NULL,
    code text NOT NULL,
    code_type text NOT NULL,
    description text NOT NULL,
    parent_code text,
    chapter text,
    jurisdiction_code text NOT NULL REFERENCES gst.jurisdictions(jurisdiction_code) ON DELETE CASCADE,
    source text,
    notes text,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (owner_user_id, code, code_type, jurisdiction_code)
  )`,

  sql`CREATE TABLE IF NOT EXISTS gst.tax_rates (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_user_id text NOT NULL,
    classification_id uuid NOT NULL REFERENCES gst.hsn_sac_classifications(id) ON DELETE CASCADE,
    jurisdiction_code text NOT NULL REFERENCES gst.jurisdictions(jurisdiction_code) ON DELETE CASCADE,
    supply_type text NOT NULL,
    cgst_rate numeric(9,4) NOT NULL DEFAULT 0,
    sgst_rate numeric(9,4) NOT NULL DEFAULT 0,
    igst_rate numeric(9,4) NOT NULL DEFAULT 0,
    cess_rate numeric(9,4) NOT NULL DEFAULT 0,
    cess_unit text,
    exemption_type text,
    exemption_condition text,
    rate_unit text NOT NULL DEFAULT 'PERCENT',
    effective_from date NOT NULL,
    effective_to date,
    source_document_id uuid REFERENCES gst.legal_documents(id) ON DELETE SET NULL,
    source_reference text,
    verification_status text NOT NULL DEFAULT 'UNVERIFIED',
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    -- One rate per classification, supply type and commencement date. This is
    -- what makes the bitemporal rate lookup deterministic and the seed idempotent.
    UNIQUE (classification_id, supply_type, effective_from)
  )`,

  sql`CREATE TABLE IF NOT EXISTS gst.rate_resolution_log (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_user_id text NOT NULL,
    requested_code text NOT NULL,
    requested_code_type text,
    resolved_classification_id uuid REFERENCES gst.hsn_sac_classifications(id) ON DELETE SET NULL,
    resolved_rate_id uuid REFERENCES gst.tax_rates(id) ON DELETE SET NULL,
    jurisdiction_code text NOT NULL REFERENCES gst.jurisdictions(jurisdiction_code) ON DELETE CASCADE,
    supply_type text NOT NULL,
    as_of_date date NOT NULL,
    resolution_path text,
    resolved boolean NOT NULL DEFAULT false,
    ambiguity text,
    cgst_rate numeric(9,4),
    sgst_rate numeric(9,4),
    igst_rate numeric(9,4),
    cess_rate numeric(9,4),
    created_at timestamptz NOT NULL DEFAULT now()
  )`,

  // ------------------------------------------------- company GST operations

  sql`CREATE TABLE IF NOT EXISTS gst.gst_registrations (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_user_id text NOT NULL,
    company_id uuid NOT NULL REFERENCES organization_master_companies(id) ON DELETE CASCADE,
    gstin text NOT NULL,
    jurisdiction_code text NOT NULL REFERENCES gst.jurisdictions(jurisdiction_code) ON DELETE CASCADE,
    registration_type text NOT NULL DEFAULT 'REGULAR',
    status text NOT NULL DEFAULT 'ACTIVE',
    registration_date date,
    cancellation_date date,
    constitution_of_business text,
    trade_name text,
    principal_place_of_business text,
    is_composition boolean NOT NULL DEFAULT false,
    is_isd boolean NOT NULL DEFAULT false,
    is_ecommerce_operator boolean NOT NULL DEFAULT false,
    notes text,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (owner_user_id, gstin)
  )`,

  // The transaction register the calculation and audit engines read. A GST
  // engine that cannot see the invoices cannot test rate, classification, time
  // of supply or value of supply, so these are first-class records.
  sql`CREATE TABLE IF NOT EXISTS gst.invoices (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_user_id text NOT NULL,
    company_id uuid NOT NULL REFERENCES organization_master_companies(id) ON DELETE CASCADE,
    registration_id uuid REFERENCES gst.gst_registrations(id) ON DELETE SET NULL,
    jurisdiction_code text NOT NULL REFERENCES gst.jurisdictions(jurisdiction_code) ON DELETE CASCADE,
    invoice_number text NOT NULL,
    invoice_date date NOT NULL,
    direction text NOT NULL DEFAULT 'OUTWARD',
    counterparty_name text,
    counterparty_gstin text,
    place_of_supply text,
    supply_type text NOT NULL DEFAULT 'INTRA_STATE',
    hsn_sac_code text,
    hsn_sac_type text,
    description text,
    taxable_value numeric(18,2) NOT NULL DEFAULT 0,
    cgst_rate numeric(9,4) NOT NULL DEFAULT 0,
    sgst_rate numeric(9,4) NOT NULL DEFAULT 0,
    igst_rate numeric(9,4) NOT NULL DEFAULT 0,
    cess_rate numeric(9,4) NOT NULL DEFAULT 0,
    cgst_amount numeric(18,2) NOT NULL DEFAULT 0,
    sgst_amount numeric(18,2) NOT NULL DEFAULT 0,
    igst_amount numeric(18,2) NOT NULL DEFAULT 0,
    cess_amount numeric(18,2) NOT NULL DEFAULT 0,
    total_tax numeric(18,2) NOT NULL DEFAULT 0,
    invoice_total numeric(18,2) NOT NULL DEFAULT 0,
    reverse_charge boolean NOT NULL DEFAULT false,
    is_export boolean NOT NULL DEFAULT false,
    is_sez boolean NOT NULL DEFAULT false,
    e_invoice_required boolean NOT NULL DEFAULT false,
    e_invoice_irn text,
    e_invoice_status text,
    e_way_bill_required boolean NOT NULL DEFAULT false,
    e_way_bill_number text,
    e_way_bill_valid_upto date,
    reported_in_gstr1 boolean NOT NULL DEFAULT false,
    calculation_run_id uuid REFERENCES gst.calculation_runs(id) ON DELETE SET NULL,
    notes text,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (owner_user_id, company_id, invoice_number, invoice_date, direction)
  )`,

  sql`CREATE INDEX IF NOT EXISTS gst_invoices_company_idx ON gst.invoices (owner_user_id, company_id, invoice_date desc)`,
  sql`CREATE INDEX IF NOT EXISTS gst_invoices_hsn_idx ON gst.invoices (owner_user_id, hsn_sac_code)`,

  // The filing register. The return calendar is computed from the notified
  // forms; this table records what was actually filed, with its acknowledgement.
  sql`CREATE TABLE IF NOT EXISTS gst.returns_filed (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_user_id text NOT NULL,
    company_id uuid NOT NULL REFERENCES organization_master_companies(id) ON DELETE CASCADE,
    registration_id uuid REFERENCES gst.gst_registrations(id) ON DELETE SET NULL,
    jurisdiction_code text NOT NULL REFERENCES gst.jurisdictions(jurisdiction_code) ON DELETE CASCADE,
    form text NOT NULL,
    provision text,
    tax_period text NOT NULL,
    due_date date,
    filed_on date,
    acknowledgement_number text,
    status text NOT NULL DEFAULT 'PENDING',
    outward_taxable numeric(18,2) NOT NULL DEFAULT 0,
    outward_zero_rated numeric(18,2) NOT NULL DEFAULT 0,
    outward_exempt numeric(18,2) NOT NULL DEFAULT 0,
    inward_reverse_charge numeric(18,2) NOT NULL DEFAULT 0,
    itc_claimed numeric(18,2) NOT NULL DEFAULT 0,
    itc_reversed numeric(18,2) NOT NULL DEFAULT 0,
    tax_payable numeric(18,2) NOT NULL DEFAULT 0,
    tax_paid_cash numeric(18,2) NOT NULL DEFAULT 0,
    tax_paid_credit numeric(18,2) NOT NULL DEFAULT 0,
    interest_paid numeric(18,2) NOT NULL DEFAULT 0,
    late_fee_paid numeric(18,2) NOT NULL DEFAULT 0,
    is_nil_return boolean NOT NULL DEFAULT false,
    filing_frequency text NOT NULL DEFAULT 'MONTHLY',
    notes text,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (owner_user_id, company_id, form, tax_period)
  )`,

  sql`CREATE INDEX IF NOT EXISTS gst_returns_company_idx ON gst.returns_filed (owner_user_id, company_id, tax_period desc)`,

  // Menu 10 — the appeal tracker. Forum, pre-deposit, hearing and outcome.
  sql`CREATE TABLE IF NOT EXISTS gst.appeals (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_user_id text NOT NULL,
    company_id uuid NOT NULL REFERENCES organization_master_companies(id) ON DELETE CASCADE,
    registration_id uuid REFERENCES gst.gst_registrations(id) ON DELETE SET NULL,
    jurisdiction_code text NOT NULL REFERENCES gst.jurisdictions(jurisdiction_code) ON DELETE CASCADE,
    notice_id uuid REFERENCES gst.notices(id) ON DELETE SET NULL,
    appeal_reference text NOT NULL,
    forum text NOT NULL,
    provision text,
    impugned_order_reference text,
    impugned_order_date date,
    order_communicated_date date,
    filed_on date,
    limitation_deadline date,
    limitation_computed boolean NOT NULL DEFAULT false,
    condonation_of_delay boolean NOT NULL DEFAULT false,
    status text NOT NULL DEFAULT 'DRAFT',
    disputed_tax numeric(18,2) NOT NULL DEFAULT 0,
    disputed_interest numeric(18,2) NOT NULL DEFAULT 0,
    disputed_penalty numeric(18,2) NOT NULL DEFAULT 0,
    disputed_fee numeric(18,2) NOT NULL DEFAULT 0,
    pre_deposit_required numeric(18,2) NOT NULL DEFAULT 0,
    pre_deposit_paid numeric(18,2) NOT NULL DEFAULT 0,
    pre_deposit_provision text,
    admitted_tax_paid numeric(18,2) NOT NULL DEFAULT 0,
    grounds_of_appeal jsonb NOT NULL DEFAULT '[]'::jsonb,
    next_hearing_date date,
    outcome text,
    outcome_date date,
    further_forum text,
    review_status text NOT NULL DEFAULT 'PENDING',
    notes text,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (owner_user_id, appeal_reference, forum)
  )`,

  sql`CREATE INDEX IF NOT EXISTS gst_appeals_company_idx ON gst.appeals (owner_user_id, company_id, status)`,

  sql`CREATE TABLE IF NOT EXISTS gst.compliance_tasks (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_user_id text NOT NULL,
    company_id uuid NOT NULL REFERENCES organization_master_companies(id) ON DELETE CASCADE,
    registration_id uuid REFERENCES gst.gst_registrations(id) ON DELETE SET NULL,
    jurisdiction_code text NOT NULL REFERENCES gst.jurisdictions(jurisdiction_code) ON DELETE CASCADE,
    task_type text NOT NULL,
    form text,
    provision text,
    tax_period text,
    due_date date NOT NULL,
    status text NOT NULL DEFAULT 'OPEN',
    filed_on date,
    acknowledgement_number text,
    amount_payable numeric(18,2),
    late_fee numeric(18,2),
    interest numeric(18,2),
    assigned_to text,
    notes text,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
  )`,

  sql`CREATE TABLE IF NOT EXISTS gst.reconciliation_runs (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_user_id text NOT NULL,
    company_id uuid NOT NULL REFERENCES organization_master_companies(id) ON DELETE CASCADE,
    registration_id uuid REFERENCES gst.gst_registrations(id) ON DELETE SET NULL,
    jurisdiction_code text NOT NULL REFERENCES gst.jurisdictions(jurisdiction_code) ON DELETE CASCADE,
    tax_period text NOT NULL,
    primary_source text NOT NULL DEFAULT 'GSTR-2B',
    comparison_source text NOT NULL DEFAULT 'BOOKS_PURCHASE_REGISTER',
    status text NOT NULL DEFAULT 'OPEN',
    total_invoices integer NOT NULL DEFAULT 0,
    matched_count integer NOT NULL DEFAULT 0,
    mismatch_count integer NOT NULL DEFAULT 0,
    missing_in_2b_count integer NOT NULL DEFAULT 0,
    missing_in_books_count integer NOT NULL DEFAULT 0,
    itc_per_books numeric(18,2) NOT NULL DEFAULT 0,
    itc_per_2b numeric(18,2) NOT NULL DEFAULT 0,
    itc_difference numeric(18,2) NOT NULL DEFAULT 0,
    run_at timestamptz NOT NULL DEFAULT now(),
    notes text,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
  )`,

  sql`CREATE TABLE IF NOT EXISTS gst.reconciliation_items (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_user_id text NOT NULL,
    run_id uuid NOT NULL REFERENCES gst.reconciliation_runs(id) ON DELETE CASCADE,
    supplier_name text,
    supplier_gstin text,
    invoice_number text,
    invoice_date date,
    invoice_value numeric(18,2),
    taxable_value_books numeric(18,2),
    taxable_value_2b numeric(18,2),
    tax_books numeric(18,2),
    tax_2b numeric(18,2),
    rate_books numeric(9,4),
    rate_2b numeric(9,4),
    hsn_books text,
    hsn_2b text,
    status text NOT NULL DEFAULT 'MATCHED',
    difference numeric(18,2) NOT NULL DEFAULT 0,
    resolution text,
    resolved_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
  )`,

  sql`CREATE TABLE IF NOT EXISTS gst.itc_analyses (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_user_id text NOT NULL,
    company_id uuid NOT NULL REFERENCES organization_master_companies(id) ON DELETE CASCADE,
    registration_id uuid REFERENCES gst.gst_registrations(id) ON DELETE SET NULL,
    jurisdiction_code text NOT NULL REFERENCES gst.jurisdictions(jurisdiction_code) ON DELETE CASCADE,
    tax_period text,
    invoice_reference text,
    supplier_gstin text,
    claimed_credit numeric(18,2) NOT NULL DEFAULT 0,
    eligible_credit numeric(18,2) NOT NULL DEFAULT 0,
    blocked_credit numeric(18,2) NOT NULL DEFAULT 0,
    reversal_required numeric(18,2) NOT NULL DEFAULT 0,
    conditions_satisfied integer NOT NULL DEFAULT 0,
    conditions_total integer NOT NULL DEFAULT 0,
    blocked_category text,
    blocked_clause text,
    eligibility text NOT NULL DEFAULT 'REQUIRES_REVIEW',
    condition_matrix jsonb NOT NULL DEFAULT '[]'::jsonb,
    evidence_gaps jsonb NOT NULL DEFAULT '[]'::jsonb,
    interest_if_reversed numeric(18,2) NOT NULL DEFAULT 0,
    provisions_applied jsonb NOT NULL DEFAULT '[]'::jsonb,
    confidence numeric(5,4),
    review_status text NOT NULL DEFAULT 'PENDING',
    analysed_at timestamptz NOT NULL DEFAULT now(),
    notes text,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
  )`,

  // --------------------------------------------------------- notices

  sql`CREATE TABLE IF NOT EXISTS gst.notices (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_user_id text NOT NULL,
    company_id uuid NOT NULL REFERENCES organization_master_companies(id) ON DELETE CASCADE,
    registration_id uuid REFERENCES gst.gst_registrations(id) ON DELETE SET NULL,
    jurisdiction_code text NOT NULL REFERENCES gst.jurisdictions(jurisdiction_code) ON DELETE CASCADE,
    notice_reference text NOT NULL,
    notice_type text NOT NULL,
    issuing_authority text,
    issuing_officer_designation text,
    notice_date date,
    served_date date,
    tax_period_from date,
    tax_period_to date,
    primary_provision text,
    response_due_date date,
    hearing_date date,
    status text NOT NULL DEFAULT 'RECEIVED',
    demand_tax numeric(18,2) NOT NULL DEFAULT 0,
    demand_interest numeric(18,2) NOT NULL DEFAULT 0,
    demand_penalty numeric(18,2) NOT NULL DEFAULT 0,
    total_exposure numeric(18,2) NOT NULL DEFAULT 0,
    limitation_rule text,
    limitation_expiry date,
    limitation_computed boolean NOT NULL DEFAULT false,
    source_document_id uuid REFERENCES gst.source_documents(id) ON DELETE SET NULL,
    extracted_text text,
    ocr_confidence numeric(5,4),
    reply_draft text,
    review_status text NOT NULL DEFAULT 'PENDING',
    notes text,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (owner_user_id, notice_reference)
  )`,

  sql`CREATE TABLE IF NOT EXISTS gst.notice_allegations (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_user_id text NOT NULL,
    notice_id uuid NOT NULL REFERENCES gst.notices(id) ON DELETE CASCADE,
    allegation_number integer NOT NULL DEFAULT 1,
    provision text,
    rule text,
    notification text,
    allegation_summary text NOT NULL,
    disputed_tax numeric(18,2) NOT NULL DEFAULT 0,
    disputed_interest numeric(18,2) NOT NULL DEFAULT 0,
    disputed_penalty numeric(18,2) NOT NULL DEFAULT 0,
    tax_period text,
    department_position text,
    assessee_position text,
    evidence_required jsonb NOT NULL DEFAULT '[]'::jsonb,
    defence_strength text NOT NULL DEFAULT 'REQUIRES_REVIEW',
    remedy_key text,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (notice_id, allegation_number)
  )`,

  sql`CREATE TABLE IF NOT EXISTS gst.remedy_analyses (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_user_id text NOT NULL,
    company_id uuid REFERENCES organization_master_companies(id) ON DELETE CASCADE,
    notice_id uuid REFERENCES gst.notices(id) ON DELETE CASCADE,
    jurisdiction_code text NOT NULL REFERENCES gst.jurisdictions(jurisdiction_code) ON DELETE CASCADE,
    problem text NOT NULL,
    remedy_category text NOT NULL,
    applicable_provisions jsonb NOT NULL DEFAULT '[]'::jsonb,
    applicable_rules jsonb NOT NULL DEFAULT '[]'::jsonb,
    notifications jsonb NOT NULL DEFAULT '[]'::jsonb,
    circulars jsonb NOT NULL DEFAULT '[]'::jsonb,
    judgments jsonb NOT NULL DEFAULT '[]'::jsonb,
    facts_established text,
    missing_evidence jsonb NOT NULL DEFAULT '[]'::jsonb,
    available_remedy text,
    eligibility_conditions jsonb NOT NULL DEFAULT '[]'::jsonb,
    limitation_rule text,
    limitation_period text,
    limitation_expiry date,
    estimated_exposure numeric(18,2) NOT NULL DEFAULT 0,
    pre_deposit numeric(18,2) NOT NULL DEFAULT 0,
    risks_and_counterarguments jsonb NOT NULL DEFAULT '[]'::jsonb,
    required_documents jsonb NOT NULL DEFAULT '[]'::jsonb,
    draft_response text,
    forum text,
    confidence numeric(5,4),
    review_status text NOT NULL DEFAULT 'PENDING',
    reviewed_by uuid,
    reviewed_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
  )`,

  // --------------------------------------------------------- research

  sql`CREATE TABLE IF NOT EXISTS gst.research_runs (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_user_id text NOT NULL,
    company_id uuid REFERENCES organization_master_companies(id) ON DELETE CASCADE,
    jurisdiction_code text NOT NULL REFERENCES gst.jurisdictions(jurisdiction_code) ON DELETE CASCADE,
    question text NOT NULL,
    as_of_date date,
    status text NOT NULL DEFAULT 'QUEUED',
    answer text,
    answer_parts jsonb NOT NULL DEFAULT '{}'::jsonb,
    retrieved_chunks integer NOT NULL DEFAULT 0,
    citations_count integer NOT NULL DEFAULT 0,
    confidence numeric(5,4),
    unresolved_conflicts jsonb NOT NULL DEFAULT '[]'::jsonb,
    model_id text,
    correlation_id text,
    error text,
    started_at timestamptz NOT NULL DEFAULT now(),
    completed_at timestamptz,
    review_status text NOT NULL DEFAULT 'PENDING',
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
  )`,

  sql`CREATE TABLE IF NOT EXISTS gst.research_citations (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_user_id text NOT NULL,
    run_id uuid NOT NULL REFERENCES gst.research_runs(id) ON DELETE CASCADE,
    ordinal integer NOT NULL DEFAULT 1,
    citation_type text NOT NULL,
    citation_text text NOT NULL,
    document_id uuid REFERENCES gst.legal_documents(id) ON DELETE SET NULL,
    provision_id uuid REFERENCES gst.legal_provisions(id) ON DELETE SET NULL,
    case_law_id uuid REFERENCES gst.case_law(id) ON DELETE SET NULL,
    chunk_id uuid,
    authority_level integer,
    legal_effect text,
    relevance numeric(5,4),
    verified boolean NOT NULL DEFAULT false,
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (run_id, ordinal)
  )`,

  // --------------------------------------------------------- updates

  sql`CREATE TABLE IF NOT EXISTS gst.update_queue (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_user_id text NOT NULL,
    source_id uuid NOT NULL REFERENCES gst.legal_sources(id) ON DELETE CASCADE,
    jurisdiction_code text NOT NULL REFERENCES gst.jurisdictions(jurisdiction_code) ON DELETE CASCADE,
    external_url text NOT NULL,
    content_hash text,
    previous_content_hash text,
    detected_at timestamptz NOT NULL DEFAULT now(),
    state text NOT NULL DEFAULT 'DISCOVERED',
    event_type text NOT NULL DEFAULT 'DISCOVERED',
    priority text NOT NULL DEFAULT 'MEDIUM',
    document_kind text,
    title text,
    reference_number text,
    original_date date,
    effective_from date,
    parser_status text,
    parser_error text,
    target_document_id uuid REFERENCES gst.legal_documents(id) ON DELETE SET NULL,
    target_version_id uuid REFERENCES gst.legal_document_versions(id) ON DELETE SET NULL,
    diff_summary text,
    impact_summary text,
    impacted_provisions jsonb NOT NULL DEFAULT '[]'::jsonb,
    impacted_companies jsonb NOT NULL DEFAULT '[]'::jsonb,
    review_case_id uuid,
    reviewed_by uuid,
    reviewed_at timestamptz,
    published_at timestamptz,
    notes text,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (owner_user_id, source_id, external_url, content_hash)
  )`,

  sql`CREATE TABLE IF NOT EXISTS gst.update_events (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_user_id text NOT NULL,
    queue_id uuid NOT NULL REFERENCES gst.update_queue(id) ON DELETE CASCADE,
    from_state text,
    to_state text NOT NULL,
    event_type text NOT NULL,
    actor text,
    detail text,
    occurred_at timestamptz NOT NULL DEFAULT now()
  )`,

  // --------------------------------------------------------- expert review

  sql`CREATE TABLE IF NOT EXISTS gst.expert_profiles (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_user_id text NOT NULL,
    display_name text NOT NULL,
    category text NOT NULL,
    membership_number text,
    bar_council_number text,
    jurisdiction_codes jsonb NOT NULL DEFAULT '[]'::jsonb,
    specialisations jsonb NOT NULL DEFAULT '[]'::jsonb,
    years_of_practice integer,
    verification_status text NOT NULL DEFAULT 'PENDING',
    verified_at timestamptz,
    conflict_declarations jsonb NOT NULL DEFAULT '[]'::jsonb,
    active boolean NOT NULL DEFAULT true,
    notes text,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
  )`,

  sql`CREATE TABLE IF NOT EXISTS gst.review_cases (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_user_id text NOT NULL,
    review_type text NOT NULL,
    title text NOT NULL,
    subject_id uuid,
    subject_table text,
    jurisdiction_code text REFERENCES gst.jurisdictions(jurisdiction_code) ON DELETE SET NULL,
    company_id uuid REFERENCES organization_master_companies(id) ON DELETE CASCADE,
    priority text NOT NULL DEFAULT 'MEDIUM',
    status text NOT NULL DEFAULT 'PENDING',
    assigned_expert_id uuid REFERENCES gst.expert_profiles(id) ON DELETE SET NULL,
    requested_by text,
    requested_at timestamptz NOT NULL DEFAULT now(),
    due_at timestamptz,
    decided_at timestamptz,
    decision text,
    decision_notes text,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
  )`,

  sql`CREATE TABLE IF NOT EXISTS gst.expert_reviews (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_user_id text NOT NULL,
    review_case_id uuid NOT NULL REFERENCES gst.review_cases(id) ON DELETE CASCADE,
    expert_id uuid NOT NULL REFERENCES gst.expert_profiles(id) ON DELETE CASCADE,
    decision text NOT NULL,
    comments text,
    conditions jsonb NOT NULL DEFAULT '[]'::jsonb,
    conflict_declared boolean NOT NULL DEFAULT false,
    conflict_detail text,
    certification_reference text,
    reviewed_at timestamptz NOT NULL DEFAULT now(),
    created_at timestamptz NOT NULL DEFAULT now()
  )`,

  // --------------------------------------------------------- audit

  sql`CREATE TABLE IF NOT EXISTS gst.audit_runs (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_user_id text NOT NULL,
    company_id uuid REFERENCES organization_master_companies(id) ON DELETE CASCADE,
    jurisdiction_code text REFERENCES gst.jurisdictions(jurisdiction_code) ON DELETE SET NULL,
    audit_profile text NOT NULL,
    scope text,
    tax_period_from date,
    tax_period_to date,
    status text NOT NULL DEFAULT 'OPEN',
    checks_run integer NOT NULL DEFAULT 0,
    findings_open integer NOT NULL DEFAULT 0,
    findings_high integer NOT NULL DEFAULT 0,
    started_at timestamptz NOT NULL DEFAULT now(),
    completed_at timestamptz,
    notes text,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
  )`,

  sql`CREATE TABLE IF NOT EXISTS gst.audit_findings (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_user_id text NOT NULL,
    run_id uuid NOT NULL REFERENCES gst.audit_runs(id) ON DELETE CASCADE,
    dimension_group text,
    dimension text,
    check_key text NOT NULL,
    check_label text NOT NULL,
    severity text NOT NULL DEFAULT 'INFO',
    status text NOT NULL DEFAULT 'OPEN',
    provision text,
    rule text,
    notification text,
    observation text,
    quantified_amount numeric(18,2),
    evidence jsonb NOT NULL DEFAULT '[]'::jsonb,
    recommendation text,
    confidence numeric(5,4),
    review_case_id uuid REFERENCES gst.review_cases(id) ON DELETE SET NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
  )`,

  sql`CREATE TABLE IF NOT EXISTS gst.audit_events (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_user_id text NOT NULL,
    actor text NOT NULL,
    action text NOT NULL,
    entity_type text,
    entity_id uuid,
    company_id uuid REFERENCES organization_master_companies(id) ON DELETE SET NULL,
    jurisdiction_code text,
    correlation_id text,
    arguments_hash text,
    result_status text NOT NULL DEFAULT 'SUCCESS',
    detail jsonb NOT NULL DEFAULT '{}'::jsonb,
    occurred_at timestamptz NOT NULL DEFAULT now()
  )`,

  // --------------------------------------------------------- knowledge graph

  sql`CREATE TABLE IF NOT EXISTS gst.knowledge_entities (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_user_id text NOT NULL,
    entity_type text NOT NULL,
    entity_key text NOT NULL,
    label text NOT NULL,
    jurisdiction_code text REFERENCES gst.jurisdictions(jurisdiction_code) ON DELETE SET NULL,
    document_id uuid REFERENCES gst.legal_documents(id) ON DELETE CASCADE,
    provision_id uuid REFERENCES gst.legal_provisions(id) ON DELETE CASCADE,
    case_law_id uuid REFERENCES gst.case_law(id) ON DELETE CASCADE,
    classification_id uuid REFERENCES gst.hsn_sac_classifications(id) ON DELETE CASCADE,
    rate_id uuid REFERENCES gst.tax_rates(id) ON DELETE CASCADE,
    attributes jsonb NOT NULL DEFAULT '{}'::jsonb,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (owner_user_id, entity_type, entity_key)
  )`,

  sql`CREATE TABLE IF NOT EXISTS gst.knowledge_edges (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_user_id text NOT NULL,
    from_entity_id uuid NOT NULL REFERENCES gst.knowledge_entities(id) ON DELETE CASCADE,
    to_entity_id uuid NOT NULL REFERENCES gst.knowledge_entities(id) ON DELETE CASCADE,
    relation_type text NOT NULL,
    weight numeric(5,4) NOT NULL DEFAULT 1,
    evidence text,
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (from_entity_id, to_entity_id, relation_type)
  )`,

  // --------------------------------------------------------- RAG

  sql`CREATE TABLE IF NOT EXISTS gst.rag_documents (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_user_id text NOT NULL,
    document_class text NOT NULL,
    jurisdiction_code text REFERENCES gst.jurisdictions(jurisdiction_code) ON DELETE SET NULL,
    company_id uuid REFERENCES organization_master_companies(id) ON DELETE CASCADE,
    legal_document_id uuid REFERENCES gst.legal_documents(id) ON DELETE CASCADE,
    provision_id uuid REFERENCES gst.legal_provisions(id) ON DELETE CASCADE,
    case_law_id uuid REFERENCES gst.case_law(id) ON DELETE CASCADE,
    title text NOT NULL,
    citation text,
    authority_level integer,
    legal_effect text,
    publication_status text NOT NULL DEFAULT 'DRAFT',
    verification_status text NOT NULL DEFAULT 'UNVERIFIED',
    as_of_date date,
    chunk_count integer NOT NULL DEFAULT 0,
    embedding_status text NOT NULL DEFAULT 'PENDING',
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
  )`,

  sql`CREATE TABLE IF NOT EXISTS gst.rag_chunks (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_user_id text NOT NULL,
    rag_document_id uuid NOT NULL REFERENCES gst.rag_documents(id) ON DELETE CASCADE,
    ordinal integer NOT NULL DEFAULT 1,
    heading text,
    content text NOT NULL,
    token_count integer,
    content_hash text,
    metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (rag_document_id, ordinal)
  )`,

  sql`CREATE TABLE IF NOT EXISTS gst.rag_embeddings (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_user_id text NOT NULL,
    chunk_id uuid NOT NULL REFERENCES gst.rag_chunks(id) ON DELETE CASCADE,
    model_id text NOT NULL,
    embedding vector(1024),
    dimensions integer NOT NULL DEFAULT 1024,
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (chunk_id, model_id)
  )`,

  sql`CREATE TABLE IF NOT EXISTS gst.rag_retrieval_log (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_user_id text NOT NULL,
    query_text text NOT NULL,
    document_class_filter text,
    jurisdiction_filter text,
    as_of_date date,
    top_k integer NOT NULL DEFAULT 12,
    returned_chunks integer NOT NULL DEFAULT 0,
    min_relevance numeric(5,4),
    hybrid boolean NOT NULL DEFAULT true,
    correlation_id text,
    latency_ms integer,
    created_at timestamptz NOT NULL DEFAULT now()
  )`,

  // --------------------------------------------------------- MCP + config

  sql`CREATE TABLE IF NOT EXISTS gst.mcp_tool_invocations (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_user_id text NOT NULL,
    tool_name text NOT NULL,
    actor text NOT NULL,
    company_id uuid REFERENCES organization_master_companies(id) ON DELETE SET NULL,
    jurisdiction_code text,
    arguments_hash text,
    arguments_summary text,
    result_status text NOT NULL DEFAULT 'SUCCESS',
    side_effect text,
    guarded boolean NOT NULL DEFAULT false,
    dual_control_applied boolean NOT NULL DEFAULT false,
    correlation_id text,
    latency_ms integer,
    error text,
    invoked_at timestamptz NOT NULL DEFAULT now()
  )`,

  sql`CREATE TABLE IF NOT EXISTS gst.engine_config (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_user_id text NOT NULL UNIQUE,
    engine_version text NOT NULL DEFAULT '1.0.0',
    default_jurisdiction_code text NOT NULL DEFAULT 'IN-CENTRAL',
    rounding_policy text NOT NULL DEFAULT 'ROUND_HALF_UP_TO_RUPEE',
    rate_decimal_places integer NOT NULL DEFAULT 4,
    amount_decimal_places integer NOT NULL DEFAULT 2,
    interest_rate_percent numeric(6,3) NOT NULL DEFAULT 18,
    undue_refund_interest_percent numeric(6,3) NOT NULL DEFAULT 24,
    itc_time_limit_months integer NOT NULL DEFAULT 24,
    require_expert_approval boolean NOT NULL DEFAULT true,
    surface_agent_disagreement boolean NOT NULL DEFAULT true,
    publish_only_approved boolean NOT NULL DEFAULT true,
    rag_top_k integer NOT NULL DEFAULT 12,
    rag_min_relevance numeric(5,4) NOT NULL DEFAULT 0.35,
    embedding_dimension integer NOT NULL DEFAULT 1024,
    mcp_guarded_dual_control boolean NOT NULL DEFAULT true,
    historical_law_shown_as_current boolean NOT NULL DEFAULT false,
    updated_at timestamptz NOT NULL DEFAULT now(),
    created_at timestamptz NOT NULL DEFAULT now()
  )`,

  sql`CREATE TABLE IF NOT EXISTS gst.calculation_runs (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_user_id text NOT NULL,
    company_id uuid REFERENCES organization_master_companies(id) ON DELETE CASCADE,
    registration_id uuid REFERENCES gst.gst_registrations(id) ON DELETE SET NULL,
    jurisdiction_code text NOT NULL REFERENCES gst.jurisdictions(jurisdiction_code) ON DELETE CASCADE,
    calculation_type text NOT NULL DEFAULT 'TAX',
    supply_type text NOT NULL,
    as_of_date date NOT NULL,
    hsn_sac_code text,
    classification_id uuid REFERENCES gst.hsn_sac_classifications(id) ON DELETE SET NULL,
    rate_id uuid REFERENCES gst.tax_rates(id) ON DELETE SET NULL,
    input_snapshot jsonb NOT NULL DEFAULT '{}'::jsonb,
    rule_version text NOT NULL,
    rounding_policy text NOT NULL,
    taxable_value numeric(18,2) NOT NULL DEFAULT 0,
    cgst_rate numeric(9,4) NOT NULL DEFAULT 0,
    sgst_rate numeric(9,4) NOT NULL DEFAULT 0,
    igst_rate numeric(9,4) NOT NULL DEFAULT 0,
    cess_rate numeric(9,4) NOT NULL DEFAULT 0,
    cgst_amount numeric(18,2) NOT NULL DEFAULT 0,
    sgst_amount numeric(18,2) NOT NULL DEFAULT 0,
    igst_amount numeric(18,2) NOT NULL DEFAULT 0,
    cess_amount numeric(18,2) NOT NULL DEFAULT 0,
    total_tax numeric(18,2) NOT NULL DEFAULT 0,
    invoice_total numeric(18,2) NOT NULL DEFAULT 0,
    interest_amount numeric(18,2) NOT NULL DEFAULT 0,
    late_fee_amount numeric(18,2) NOT NULL DEFAULT 0,
    pre_deposit_amount numeric(18,2) NOT NULL DEFAULT 0,
    steps jsonb NOT NULL DEFAULT '[]'::jsonb,
    warnings jsonb NOT NULL DEFAULT '[]'::jsonb,
    correlation_id text,
    calculated_at timestamptz NOT NULL DEFAULT now(),
    created_at timestamptz NOT NULL DEFAULT now()
  )`,

  sql`CREATE TABLE IF NOT EXISTS gst.requirement_traceability (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_user_id text NOT NULL,
    requirement_id text NOT NULL,
    main_menu text NOT NULL,
    submenu text NOT NULL,
    heading text NOT NULL,
    parameter text,
    database_table text,
    api_endpoint text,
    validation_rule text,
    ai_integration text,
    test_case text,
    priority text NOT NULL DEFAULT 'High',
    status text NOT NULL DEFAULT 'Complete',
    reviewer text,
    evidence text,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (owner_user_id, requirement_id)
  )`,

  sql`CREATE INDEX IF NOT EXISTS gst_requirement_traceability_idx ON gst.requirement_traceability (owner_user_id, main_menu)`,

  // ------------------------------------------------------------- indexes

  sql`CREATE INDEX IF NOT EXISTS gst_jurisdictions_owner_idx ON gst.jurisdictions (owner_user_id, jurisdiction_type)`,
  sql`CREATE INDEX IF NOT EXISTS gst_legal_sources_owner_idx ON gst.legal_sources (owner_user_id, jurisdiction_code)`,

  // ---------------------------------------------- source monitoring (§10.1–10.3, §10.7)
  sql`ALTER TABLE gst.legal_sources ADD COLUMN IF NOT EXISTS listing_url text`,
  sql`ALTER TABLE gst.legal_sources ADD COLUMN IF NOT EXISTS monitor_enabled boolean NOT NULL DEFAULT false`,
  sql`ALTER TABLE gst.legal_sources ADD COLUMN IF NOT EXISTS poll_minutes integer`,
  sql`ALTER TABLE gst.legal_sources ADD COLUMN IF NOT EXISTS link_pattern text`,
  sql`ALTER TABLE gst.legal_sources ADD COLUMN IF NOT EXISTS auto_ingest boolean NOT NULL DEFAULT true`,
  sql`ALTER TABLE gst.legal_sources ADD COLUMN IF NOT EXISTS last_success_at timestamptz`,
  sql`ALTER TABLE gst.legal_sources ADD COLUMN IF NOT EXISTS failure_reason text`,
  sql`ALTER TABLE gst.legal_sources ADD COLUMN IF NOT EXISTS consecutive_failures integer NOT NULL DEFAULT 0`,
  sql`ALTER TABLE gst.legal_sources ADD COLUMN IF NOT EXISTS parser_version text`,
  sql`ALTER TABLE gst.legal_sources ADD COLUMN IF NOT EXISTS official_owner text`,
  sql`CREATE TABLE IF NOT EXISTS gst.source_items (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_user_id text NOT NULL,
    source_id uuid NOT NULL REFERENCES gst.legal_sources(id) ON DELETE CASCADE,
    url text NOT NULL,
    title text,
    first_seen_at timestamptz NOT NULL DEFAULT now(),
    last_seen_at timestamptz NOT NULL DEFAULT now(),
    content_hash text,
    status text NOT NULL DEFAULT 'NEW',
    queue_id uuid REFERENCES gst.update_queue(id) ON DELETE SET NULL,
    error text,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (source_id, url)
  )`,
  sql`CREATE INDEX IF NOT EXISTS gst_source_items_owner_idx ON gst.source_items (owner_user_id, status, first_seen_at DESC)`,
  sql`CREATE TABLE IF NOT EXISTS gst.source_scan_runs (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_user_id text NOT NULL,
    source_id uuid NOT NULL REFERENCES gst.legal_sources(id) ON DELETE CASCADE,
    trigger text NOT NULL DEFAULT 'SCHEDULE',
    started_at timestamptz NOT NULL DEFAULT now(),
    finished_at timestamptz,
    status text NOT NULL DEFAULT 'RUNNING',
    http_status integer,
    links_found integer NOT NULL DEFAULT 0,
    new_items integer NOT NULL DEFAULT 0,
    ingested integer NOT NULL DEFAULT 0,
    error text
  )`,
  // Evidence of returns filed and tax paid on the GST portal by a person (the engine never files or pays).
  sql`CREATE TABLE IF NOT EXISTS gst.filing_evidence (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_user_id text NOT NULL,
    company_id uuid NOT NULL,
    return_filed_id uuid REFERENCES gst.returns_filed(id) ON DELETE SET NULL,
    evidence_type text NOT NULL,
    form text,
    tax_period text,
    arn text,
    challan_cin text,
    cpin text,
    amount numeric(18,2),
    filed_on date,
    file_name text,
    file_path text,
    file_sha256 text,
    file_bytes integer,
    text_arn text,
    arn_matches boolean,
    filed_by text,
    recorded_by text NOT NULL,
    notes text,
    created_at timestamptz NOT NULL DEFAULT now()
  )`,
  sql`CREATE INDEX IF NOT EXISTS gst_filing_evidence_idx ON gst.filing_evidence (owner_user_id, company_id, created_at DESC)`,
  sql`CREATE INDEX IF NOT EXISTS gst_source_scan_runs_idx ON gst.source_scan_runs (owner_user_id, source_id, started_at DESC)`,
  sql`CREATE INDEX IF NOT EXISTS gst_source_documents_hash_idx ON gst.source_documents (owner_user_id, content_hash)`,
  sql`CREATE INDEX IF NOT EXISTS gst_legal_documents_owner_idx ON gst.legal_documents (owner_user_id, jurisdiction_code, document_kind)`,
  sql`CREATE INDEX IF NOT EXISTS gst_legal_documents_effective_idx ON gst.legal_documents (owner_user_id, effective_from, effective_to)`,
  sql`CREATE INDEX IF NOT EXISTS gst_document_versions_effective_idx ON gst.legal_document_versions (document_id, effective_from, effective_to)`,
  sql`CREATE INDEX IF NOT EXISTS gst_provisions_owner_idx ON gst.legal_provisions (owner_user_id, jurisdiction_code, provision_type)`,
  sql`CREATE INDEX IF NOT EXISTS gst_provision_versions_effective_idx ON gst.provision_versions (provision_id, effective_from, effective_to)`,
  sql`CREATE INDEX IF NOT EXISTS gst_amendments_owner_idx ON gst.amendments (owner_user_id, jurisdiction_code, amendment_type)`,
  sql`CREATE INDEX IF NOT EXISTS gst_case_law_owner_idx ON gst.case_law (owner_user_id, court, judgment_date)`,
  sql`CREATE INDEX IF NOT EXISTS gst_classifications_owner_idx ON gst.hsn_sac_classifications (owner_user_id, code_type, code)`,
  sql`CREATE INDEX IF NOT EXISTS gst_tax_rates_effective_idx ON gst.tax_rates (classification_id, jurisdiction_code, supply_type, effective_from, effective_to)`,
  sql`CREATE INDEX IF NOT EXISTS gst_rate_log_owner_idx ON gst.rate_resolution_log (owner_user_id, as_of_date)`,
  sql`CREATE INDEX IF NOT EXISTS gst_registrations_company_idx ON gst.gst_registrations (owner_user_id, company_id)`,
  sql`CREATE INDEX IF NOT EXISTS gst_compliance_tasks_due_idx ON gst.compliance_tasks (owner_user_id, company_id, due_date, status)`,
  sql`CREATE INDEX IF NOT EXISTS gst_reconciliation_runs_idx ON gst.reconciliation_runs (owner_user_id, company_id, tax_period)`,
  sql`CREATE INDEX IF NOT EXISTS gst_reconciliation_items_status_idx ON gst.reconciliation_items (run_id, status)`,
  sql`CREATE INDEX IF NOT EXISTS gst_itc_analyses_idx ON gst.itc_analyses (owner_user_id, company_id, tax_period)`,
  sql`CREATE INDEX IF NOT EXISTS gst_notices_owner_idx ON gst.notices (owner_user_id, company_id, status)`,
  sql`CREATE INDEX IF NOT EXISTS gst_notices_limitation_idx ON gst.notices (owner_user_id, limitation_expiry)`,
  sql`CREATE INDEX IF NOT EXISTS gst_remedy_analyses_idx ON gst.remedy_analyses (owner_user_id, jurisdiction_code, remedy_category)`,
  sql`CREATE INDEX IF NOT EXISTS gst_research_runs_idx ON gst.research_runs (owner_user_id, status, started_at)`,
  sql`CREATE INDEX IF NOT EXISTS gst_update_queue_state_idx ON gst.update_queue (owner_user_id, state, priority)`,
  sql`CREATE INDEX IF NOT EXISTS gst_update_queue_source_idx ON gst.update_queue (source_id, detected_at)`,
  sql`CREATE INDEX IF NOT EXISTS gst_review_cases_status_idx ON gst.review_cases (owner_user_id, status, priority)`,
  sql`CREATE INDEX IF NOT EXISTS gst_expert_reviews_case_idx ON gst.expert_reviews (review_case_id)`,
  sql`CREATE INDEX IF NOT EXISTS gst_audit_runs_idx ON gst.audit_runs (owner_user_id, company_id, status)`,
  sql`CREATE INDEX IF NOT EXISTS gst_audit_findings_severity_idx ON gst.audit_findings (run_id, severity, status)`,
  sql`CREATE INDEX IF NOT EXISTS gst_audit_events_actor_idx ON gst.audit_events (owner_user_id, actor, occurred_at)`,
  sql`CREATE INDEX IF NOT EXISTS gst_knowledge_entities_idx ON gst.knowledge_entities (owner_user_id, entity_type)`,
  sql`CREATE INDEX IF NOT EXISTS gst_knowledge_edges_from_idx ON gst.knowledge_edges (from_entity_id, relation_type)`,
  sql`CREATE INDEX IF NOT EXISTS gst_knowledge_edges_to_idx ON gst.knowledge_edges (to_entity_id, relation_type)`,
  sql`CREATE INDEX IF NOT EXISTS gst_rag_documents_class_idx ON gst.rag_documents (owner_user_id, document_class, publication_status)`,
  sql`CREATE INDEX IF NOT EXISTS gst_rag_chunks_doc_idx ON gst.rag_chunks (rag_document_id, ordinal)`,
  sql`CREATE INDEX IF NOT EXISTS gst_mcp_invocations_idx ON gst.mcp_tool_invocations (owner_user_id, tool_name, invoked_at)`,
  sql`CREATE INDEX IF NOT EXISTS gst_calculation_runs_idx ON gst.calculation_runs (owner_user_id, company_id, as_of_date)`,

  // The bitemporal queries the "law as of date" tool runs are the hottest path
  // in the engine, so the version tables get a covering index on the window.
  sql`CREATE INDEX IF NOT EXISTS gst_provision_versions_window_idx ON gst.provision_versions (owner_user_id, provision_id, effective_from DESC)`,
  sql`CREATE INDEX IF NOT EXISTS gst_document_versions_window_idx ON gst.legal_document_versions (owner_user_id, document_id, effective_from DESC)`,

  // Vector similarity search only makes sense once the extension is present.
  sql`DO $$ BEGIN
    IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'vector') THEN
      CREATE INDEX IF NOT EXISTS gst_rag_embeddings_cosine_idx
        ON gst.rag_embeddings USING hnsw (embedding vector_cosine_ops);
    END IF;
  EXCEPTION WHEN OTHERS THEN NULL; END $$`,

  // Foreign keys that would otherwise create a cycle at creation time.
  sql`DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'gst_legal_documents_current_version_fk') THEN
      ALTER TABLE gst.legal_documents
        ADD CONSTRAINT gst_legal_documents_current_version_fk
        FOREIGN KEY (current_version_id) REFERENCES gst.legal_document_versions(id) ON DELETE SET NULL;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'gst_legal_provisions_current_version_fk') THEN
      ALTER TABLE gst.legal_provisions
        ADD CONSTRAINT gst_legal_provisions_current_version_fk
        FOREIGN KEY (current_version_id) REFERENCES gst.provision_versions(id) ON DELETE SET NULL;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'gst_update_queue_review_case_fk') THEN
      ALTER TABLE gst.update_queue
        ADD CONSTRAINT gst_update_queue_review_case_fk
        FOREIGN KEY (review_case_id) REFERENCES gst.review_cases(id) ON DELETE SET NULL;
    END IF;
  EXCEPTION WHEN OTHERS THEN NULL; END $$`,

  // research_citations.chunk_id points at rag_chunks; added late for the same reason.
  sql`DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'gst_research_citations_chunk_fk') THEN
      ALTER TABLE gst.research_citations
        ADD CONSTRAINT gst_research_citations_chunk_fk
        FOREIGN KEY (chunk_id) REFERENCES gst.rag_chunks(id) ON DELETE SET NULL;
    END IF;
  EXCEPTION WHEN OTHERS THEN NULL; END $$`,
]

/**
 * Creates the `gst` schema on first use.
 *
 * The promise is cached per server instance and reset on failure, so a
 * transient connection error retries on the next request instead of leaving the
 * module permanently broken.
 */
export function ensureGstSchema(): Promise<void> {
  {
    return oncePerDatabase(ensuredFor, async () => {
      // Some tables reference tables declared later in STATEMENTS. Statements that
      // fail only because a referenced relation does not exist yet (42P01) are
      // retried after the others, until a pass makes no progress.
      let pending = [...STATEMENTS]
      while (pending.length) {
        const deferred: typeof pending = []
        let lastError: unknown = null
        for (const statement of pending) {
          try {
            await db.execute(statement)
          } catch (error) {
            const code = (error as { cause?: { code?: string }; code?: string })?.cause?.code ?? (error as { code?: string })?.code
            if (code !== '42P01') throw error
            deferred.push(statement)
            lastError = error
          }
        }
        if (deferred.length === pending.length) throw lastError
        pending = deferred
      }
    })
  }
}
