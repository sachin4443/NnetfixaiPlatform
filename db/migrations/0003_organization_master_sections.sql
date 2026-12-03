-- NETFIX AI: per-section tables of the Organisation Master (lib/db/schema.ts organizationMasterSectionTables).
-- Idempotent.

CREATE TABLE IF NOT EXISTS organization_master_addresses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_user_id text NOT NULL,
  organization_id uuid NOT NULL,
  title text NOT NULL,
  status text NOT NULL DEFAULT 'Active',
  data jsonb NOT NULL DEFAULT '{}'::jsonb,
  search_text text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS organization_master_addresses_lookup_idx ON organization_master_addresses (owner_user_id, organization_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS organization_master_registrations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_user_id text NOT NULL,
  organization_id uuid NOT NULL,
  title text NOT NULL,
  status text NOT NULL DEFAULT 'Active',
  data jsonb NOT NULL DEFAULT '{}'::jsonb,
  search_text text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS organization_master_registrations_lookup_idx ON organization_master_registrations (owner_user_id, organization_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS organization_master_income_tax (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_user_id text NOT NULL,
  organization_id uuid NOT NULL,
  title text NOT NULL,
  status text NOT NULL DEFAULT 'Active',
  data jsonb NOT NULL DEFAULT '{}'::jsonb,
  search_text text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS organization_master_income_tax_lookup_idx ON organization_master_income_tax (owner_user_id, organization_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS organization_master_roc_verification (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_user_id text NOT NULL,
  organization_id uuid NOT NULL,
  title text NOT NULL,
  status text NOT NULL DEFAULT 'Active',
  data jsonb NOT NULL DEFAULT '{}'::jsonb,
  search_text text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS organization_master_roc_verification_lookup_idx ON organization_master_roc_verification (owner_user_id, organization_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS organization_master_incorporation (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_user_id text NOT NULL,
  organization_id uuid NOT NULL,
  title text NOT NULL,
  status text NOT NULL DEFAULT 'Active',
  data jsonb NOT NULL DEFAULT '{}'::jsonb,
  search_text text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS organization_master_incorporation_lookup_idx ON organization_master_incorporation (owner_user_id, organization_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS organization_master_msme (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_user_id text NOT NULL,
  organization_id uuid NOT NULL,
  title text NOT NULL,
  status text NOT NULL DEFAULT 'Active',
  data jsonb NOT NULL DEFAULT '{}'::jsonb,
  search_text text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS organization_master_msme_lookup_idx ON organization_master_msme (owner_user_id, organization_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS organization_master_governance (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_user_id text NOT NULL,
  organization_id uuid NOT NULL,
  title text NOT NULL,
  status text NOT NULL DEFAULT 'Active',
  data jsonb NOT NULL DEFAULT '{}'::jsonb,
  search_text text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS organization_master_governance_lookup_idx ON organization_master_governance (owner_user_id, organization_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS organization_master_people (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_user_id text NOT NULL,
  organization_id uuid NOT NULL,
  title text NOT NULL,
  status text NOT NULL DEFAULT 'Active',
  data jsonb NOT NULL DEFAULT '{}'::jsonb,
  search_text text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS organization_master_people_lookup_idx ON organization_master_people (owner_user_id, organization_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS organization_master_banking (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_user_id text NOT NULL,
  organization_id uuid NOT NULL,
  title text NOT NULL,
  status text NOT NULL DEFAULT 'Active',
  data jsonb NOT NULL DEFAULT '{}'::jsonb,
  search_text text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS organization_master_banking_lookup_idx ON organization_master_banking (owner_user_id, organization_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS organization_master_licenses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_user_id text NOT NULL,
  organization_id uuid NOT NULL,
  title text NOT NULL,
  status text NOT NULL DEFAULT 'Active',
  data jsonb NOT NULL DEFAULT '{}'::jsonb,
  search_text text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS organization_master_licenses_lookup_idx ON organization_master_licenses (owner_user_id, organization_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS organization_master_documents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_user_id text NOT NULL,
  organization_id uuid NOT NULL,
  title text NOT NULL,
  status text NOT NULL DEFAULT 'Active',
  data jsonb NOT NULL DEFAULT '{}'::jsonb,
  search_text text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS organization_master_documents_lookup_idx ON organization_master_documents (owner_user_id, organization_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS organization_master_additional_documents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_user_id text NOT NULL,
  organization_id uuid NOT NULL,
  title text NOT NULL,
  status text NOT NULL DEFAULT 'Active',
  data jsonb NOT NULL DEFAULT '{}'::jsonb,
  search_text text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS organization_master_additional_documents_lookup_idx ON organization_master_additional_documents (owner_user_id, organization_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS organization_master_compliance (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_user_id text NOT NULL,
  organization_id uuid NOT NULL,
  title text NOT NULL,
  status text NOT NULL DEFAULT 'Active',
  data jsonb NOT NULL DEFAULT '{}'::jsonb,
  search_text text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS organization_master_compliance_lookup_idx ON organization_master_compliance (owner_user_id, organization_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS organization_master_ai_intelligence (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_user_id text NOT NULL,
  organization_id uuid NOT NULL,
  title text NOT NULL,
  status text NOT NULL DEFAULT 'Active',
  data jsonb NOT NULL DEFAULT '{}'::jsonb,
  search_text text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS organization_master_ai_intelligence_lookup_idx ON organization_master_ai_intelligence (owner_user_id, organization_id, updated_at DESC);

