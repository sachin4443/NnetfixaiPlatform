-- NETFIX AI: tables that were created directly in Neon (no definition in the
-- ORM schema) plus the unique keys the finance module's ON CONFLICT clauses need.
-- Idempotent: safe on an empty database and on one restored from Neon.

-- Legacy company registry used by /api/companies, /api/company-*, /api/income-tax-documents
CREATE TABLE IF NOT EXISTS companies (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  legal_name text NOT NULL UNIQUE,
  trade_name text,
  cin text,
  pan text,
  tan text,
  gstin text,
  pf_number text,
  esi_number text,
  website text,
  email text,
  phone text,
  address_line_1 text,
  branch_address text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS company_bank_accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid,
  bank_name text NOT NULL,
  account_type text NOT NULL,
  account_number_last4 text,
  ifsc_code text,
  branch_name text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS company_bank_accounts_company_idx ON company_bank_accounts (company_id);

CREATE TABLE IF NOT EXISTS company_documents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid,
  title text NOT NULL,
  related_to text,
  file_name text NOT NULL,
  file_url text,
  notes text,
  document_type text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS company_gst_filings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid,
  gstin text NOT NULL,
  filing_period text NOT NULL,
  filing_frequency text NOT NULL,
  return_type text NOT NULL,
  filing_date date,
  status text NOT NULL,
  taxable_turnover numeric(18, 2),
  tax_liability numeric(18, 2),
  itc_claimed numeric(18, 2),
  reference_number text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS company_gst_documents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid,
  gstin text,
  document_type text NOT NULL,
  file_name text NOT NULL,
  file_url text,
  document_date date,
  description text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS company_income_tax_documents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid,
  assessment_year text NOT NULL,
  document_type text NOT NULL,
  file_name text NOT NULL,
  file_url text,
  description text,
  uploaded_at timestamptz NOT NULL DEFAULT now()
);

-- Finance: unique keys backing onConflictDoUpdate / onConflictDoNothing (dedupe on re-import).
DO $$ BEGIN
  CREATE UNIQUE INDEX IF NOT EXISTS finance_profiles_scope_provider_uq ON netfix_finance.profiles (owner_id, company_id, provider);
EXCEPTION WHEN unique_violation THEN RAISE NOTICE 'skipped a finance unique index: existing rows are not unique';
END $$;
DO $$ BEGIN
  CREATE UNIQUE INDEX IF NOT EXISTS finance_statements_digest_uq ON netfix_finance.statements (owner_id, company_id, digest);
EXCEPTION WHEN unique_violation THEN RAISE NOTICE 'skipped a finance unique index: existing rows are not unique';
END $$;
DO $$ BEGIN
  CREATE UNIQUE INDEX IF NOT EXISTS finance_vouchers_no_uq ON netfix_finance.vouchers (owner_id, company_id, fy, vno);
EXCEPTION WHEN unique_violation THEN RAISE NOTICE 'skipped a finance unique index: existing rows are not unique';
END $$;
DO $$ BEGIN
  CREATE UNIQUE INDEX IF NOT EXISTS finance_invoices_no_uq ON netfix_finance.invoices (owner_id, company_id, fy, source, gstin, inv_no);
EXCEPTION WHEN unique_violation THEN RAISE NOTICE 'skipped a finance unique index: existing rows are not unique';
END $$;
DO $$ BEGIN
  CREATE UNIQUE INDEX IF NOT EXISTS finance_matches_line_uq ON netfix_finance.matches (line_id);
EXCEPTION WHEN unique_violation THEN RAISE NOTICE 'skipped a finance unique index: existing rows are not unique';
END $$;
DO $$ BEGIN
  CREATE UNIQUE INDEX IF NOT EXISTS finance_matches_voucher_uq ON netfix_finance.matches (voucher_id);
EXCEPTION WHEN unique_violation THEN RAISE NOTICE 'skipped a finance unique index: existing rows are not unique';
END $$;
CREATE INDEX IF NOT EXISTS finance_lines_scope_idx ON netfix_finance.lines (owner_id, company_id, statement_id);
