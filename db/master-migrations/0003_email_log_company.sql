-- Email log: which company of the organisation a mail was sent for
-- (company ids live in the organisation database, so there is no foreign key).
ALTER TABLE email_log ADD COLUMN IF NOT EXISTS company_id uuid;
CREATE INDEX IF NOT EXISTS email_log_company_idx ON email_log (organization_id, company_id, created_at DESC);
