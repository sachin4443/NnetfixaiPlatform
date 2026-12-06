-- Outgoing email per company: each company of the organisation can send its
-- mails (alerts, notices) from its own address, through its own SMTP server
-- or through a mailbox already connected in Email Intelligence.
-- Without a row (or when disabled) the organisation server, then the platform
-- server, is used. password_enc is AES-256-GCM and is never returned by any API.
CREATE TABLE IF NOT EXISTS company_email_settings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_user_id text NOT NULL,
  company_id uuid NOT NULL REFERENCES organization_master_companies(id) ON DELETE CASCADE,
  mode text NOT NULL CHECK (mode IN ('smtp', 'mailbox')),
  mailbox_id uuid REFERENCES email_accounts(id) ON DELETE SET NULL,
  host text,
  port integer,
  security text CHECK (security IS NULL OR security IN ('none', 'starttls', 'ssl')),
  username text,
  password_enc text,
  from_name text NOT NULL DEFAULT '',
  from_email text NOT NULL DEFAULT '',
  reply_to text,
  enabled boolean NOT NULL DEFAULT true,
  last_test_at timestamptz,
  last_test_ok boolean,
  last_test_error text,
  updated_by text,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS company_email_settings_company_uq ON company_email_settings (owner_user_id, company_id);
