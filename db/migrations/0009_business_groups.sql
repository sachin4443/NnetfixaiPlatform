-- Business groups ("Group" in the portal, e.g. "MARG Group"): a set of
-- companies of the organisation. Every company belongs to at most one group;
-- choosing a group at the top of the portal limits company lists to it.
-- (Different from group_company_master, the per-company "group company" record.)
CREATE TABLE IF NOT EXISTS business_groups (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_user_id text NOT NULL,
  code text NOT NULL,
  name text NOT NULL,
  description text,
  created_by text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS business_groups_name_uq ON business_groups (owner_user_id, lower(name));
CREATE UNIQUE INDEX IF NOT EXISTS business_groups_code_uq ON business_groups (owner_user_id, code);

ALTER TABLE organization_master_companies ADD COLUMN IF NOT EXISTS business_group_id uuid;
DO $$ BEGIN
  ALTER TABLE organization_master_companies ADD CONSTRAINT organization_master_companies_business_group_fk
    FOREIGN KEY (business_group_id) REFERENCES business_groups(id) ON DELETE SET NULL;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
CREATE INDEX IF NOT EXISTS organization_master_companies_business_group_idx ON organization_master_companies (owner_user_id, business_group_id);
