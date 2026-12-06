-- SaaS_MasterDB: central registry only (no business data).
-- Logins (better-auth), organisations, plans, memberships, provisioning,
-- support sessions, SMTP settings, platform billing and audit. Idempotent.

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ---------------------------------------------------------------- logins
CREATE TABLE IF NOT EXISTS "user" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"email" text NOT NULL,
	"emailVerified" boolean DEFAULT false NOT NULL,
	"image" text,
	"createdAt" timestamp DEFAULT now() NOT NULL,
	"updatedAt" timestamp DEFAULT now() NOT NULL,
	"isRootAdmin" boolean DEFAULT false NOT NULL,
	"mustChangePassword" boolean DEFAULT false NOT NULL,
	CONSTRAINT "user_email_unique" UNIQUE("email")
);
CREATE TABLE IF NOT EXISTS "account" (
	"id" text PRIMARY KEY NOT NULL,
	"accountId" text NOT NULL,
	"providerId" text NOT NULL,
	"userId" text NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
	"accessToken" text,
	"refreshToken" text,
	"idToken" text,
	"accessTokenExpiresAt" timestamp,
	"refreshTokenExpiresAt" timestamp,
	"scope" text,
	"password" text,
	"createdAt" timestamp DEFAULT now() NOT NULL,
	"updatedAt" timestamp DEFAULT now() NOT NULL
);
CREATE TABLE IF NOT EXISTS "session" (
	"id" text PRIMARY KEY NOT NULL,
	"expiresAt" timestamp NOT NULL,
	"token" text NOT NULL,
	"createdAt" timestamp DEFAULT now() NOT NULL,
	"updatedAt" timestamp DEFAULT now() NOT NULL,
	"ipAddress" text,
	"userAgent" text,
	"userId" text NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
	CONSTRAINT "session_token_unique" UNIQUE("token")
);
CREATE TABLE IF NOT EXISTS "verification" (
	"id" text PRIMARY KEY NOT NULL,
	"identifier" text NOT NULL,
	"value" text NOT NULL,
	"expiresAt" timestamp NOT NULL,
	"createdAt" timestamp DEFAULT now(),
	"updatedAt" timestamp DEFAULT now()
);

-- Every sign-in attempt (success and failure), for login history and failed-login monitoring.
CREATE TABLE IF NOT EXISTS login_events (
	id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	email text NOT NULL,
	user_id text,
	success boolean NOT NULL,
	ip text,
	user_agent text,
	created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS login_events_created_idx ON login_events (created_at DESC);

-- ---------------------------------------------------------------- plans
CREATE TABLE IF NOT EXISTS subscription_plans (
	id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	code text NOT NULL UNIQUE,
	name text NOT NULL,
	description text NOT NULL DEFAULT '',
	is_free boolean NOT NULL DEFAULT false,
	price_monthly numeric(12,2) NOT NULL DEFAULT 0,
	price_yearly numeric(12,2) NOT NULL DEFAULT 0,
	currency text NOT NULL DEFAULT 'INR',
	tax_percent numeric(5,2) NOT NULL DEFAULT 18,
	trial_days integer NOT NULL DEFAULT 0,
	max_companies integer,            -- NULL = unlimited
	max_users integer,                -- NULL = unlimited
	storage_mb integer,               -- NULL = unlimited
	modules jsonb NOT NULL DEFAULT '[]'::jsonb,  -- [] = all modules
	is_active boolean NOT NULL DEFAULT true,
	sort_order integer NOT NULL DEFAULT 0,
	created_at timestamptz NOT NULL DEFAULT now(),
	updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO subscription_plans (code, name, description, is_free, price_monthly, price_yearly, trial_days, max_companies, max_users, storage_mb, sort_order) VALUES
	('free', 'Free', 'Free plan for small teams and evaluation.', true, 0, 0, 0, 1, 3, 1024, 1),
	('starter', 'Starter', 'For a single business with a few companies.', false, 4999, 49990, 14, 3, 10, 10240, 2),
	('professional', 'Professional', 'Growing groups with many companies and users.', false, 14999, 149990, 14, 15, 50, 102400, 3),
	('enterprise', 'Enterprise', 'Unlimited companies and users.', false, 39999, 399990, 30, NULL, NULL, NULL, 4)
ON CONFLICT (code) DO NOTHING;

-- ---------------------------------------------------------------- organisations
CREATE SEQUENCE IF NOT EXISTS organization_number_seq START 1001;

CREATE TABLE IF NOT EXISTS organizations (
	id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	org_number integer NOT NULL UNIQUE DEFAULT nextval('organization_number_seq'),
	code text NOT NULL UNIQUE,
	name text NOT NULL,
	logo_path text,
	registration_number text,
	gstin text,
	pan text,
	address text,
	country text NOT NULL DEFAULT 'India',
	state text,
	city text,
	pin_code text,
	contact_person text,
	email text,
	mobile text,
	website text,
	plan_id uuid REFERENCES subscription_plans(id),
	billing_cycle text NOT NULL DEFAULT 'yearly' CHECK (billing_cycle IN ('monthly', 'yearly', 'free')),
	subscription_start date,
	subscription_expiry date,
	status text NOT NULL DEFAULT 'Pending activation'
		CHECK (status IN ('Pending activation', 'Active', 'Suspended', 'Inactive', 'Archived')),
	database_name text NOT NULL UNIQUE,
	provisioning_status text NOT NULL DEFAULT 'Pending'
		CHECK (provisioning_status IN ('Pending', 'Provisioning', 'Ready', 'Failed')),
	provisioning_error text,
	schema_version text,
	created_by text,
	activated_at timestamptz,
	activated_by text,
	created_at timestamptz NOT NULL DEFAULT now(),
	updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS organization_members (
	id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
	user_id text NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
	-- The owner is the Organisation Administrator: the org's records belong to this user id.
	is_owner boolean NOT NULL DEFAULT false,
	role text NOT NULL DEFAULT 'Member',
	status text NOT NULL DEFAULT 'Active' CHECK (status IN ('Active', 'Suspended', 'Pending')),
	created_at timestamptz NOT NULL DEFAULT now(),
	UNIQUE (organization_id, user_id)
);
CREATE UNIQUE INDEX IF NOT EXISTS organization_one_owner ON organization_members (organization_id) WHERE is_owner;

CREATE TABLE IF NOT EXISTS provisioning_events (
	id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
	step text NOT NULL,
	status text NOT NULL CHECK (status IN ('started', 'done', 'failed')),
	message text,
	created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS provisioning_events_org_idx ON provisioning_events (organization_id, created_at);

-- Root Administrator working inside an organisation. Always with a reason, time-boxed, audited.
CREATE TABLE IF NOT EXISTS support_sessions (
	id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	root_user_id text NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
	organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
	reason text NOT NULL,
	started_at timestamptz NOT NULL DEFAULT now(),
	expires_at timestamptz NOT NULL DEFAULT now() + interval '8 hours',
	ended_at timestamptz
);

CREATE TABLE IF NOT EXISTS platform_audit_log (
	id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	actor_user_id text,
	actor_email text NOT NULL,
	action text NOT NULL,
	organization_id uuid,
	target text,
	detail jsonb,
	ip text,
	created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS platform_audit_created_idx ON platform_audit_log (created_at DESC);
CREATE INDEX IF NOT EXISTS platform_audit_org_idx ON platform_audit_log (organization_id, created_at DESC);

-- ---------------------------------------------------------------- email (SMTP)
-- scope 'platform' = default for everyone; 'organization' = one organisation's own server.
CREATE TABLE IF NOT EXISTS smtp_settings (
	id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	scope text NOT NULL CHECK (scope IN ('platform', 'organization')),
	organization_id uuid REFERENCES organizations(id) ON DELETE CASCADE,
	host text NOT NULL,
	port integer NOT NULL,
	security text NOT NULL DEFAULT 'starttls' CHECK (security IN ('none', 'starttls', 'ssl')),
	username text,
	password_enc text,               -- AES-256-GCM, never returned by any API
	from_name text NOT NULL,
	from_email text NOT NULL,
	reply_to text,
	enabled boolean NOT NULL DEFAULT true,
	last_test_at timestamptz,
	last_test_ok boolean,
	last_test_error text,
	updated_by text,
	updated_at timestamptz NOT NULL DEFAULT now(),
	CHECK ((scope = 'platform') = (organization_id IS NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS smtp_settings_platform_unique ON smtp_settings (scope) WHERE scope = 'platform';
CREATE UNIQUE INDEX IF NOT EXISTS smtp_settings_org_unique ON smtp_settings (organization_id) WHERE organization_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS email_templates (
	id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	organization_id uuid REFERENCES organizations(id) ON DELETE CASCADE,
	code text NOT NULL,
	subject text NOT NULL,
	body text NOT NULL,
	updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS email_templates_unique ON email_templates (COALESCE(organization_id::text, 'platform'), code);
INSERT INTO email_templates (organization_id, code, subject, body) VALUES
	(NULL, 'welcome', 'Welcome to {{organization}}', 'Hello {{name}},\n\nYour login for {{organization}} is ready.\nSign in at {{url}} with {{email}}.\n\nRegards,\n{{organization}}'),
	(NULL, 'test', 'Test email from {{organization}}', 'This is a test email. If you can read it, the email settings work.'),
	(NULL, 'renewal', 'Subscription renewal for {{organization}}', 'Hello,\n\nThe {{plan}} subscription of {{organization}} expires on {{expiry}}. Please renew to continue without interruption.')
ON CONFLICT DO NOTHING;

CREATE TABLE IF NOT EXISTS email_log (
	id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	organization_id uuid,
	settings_scope text,
	to_address text NOT NULL,
	subject text NOT NULL,
	template text,
	status text NOT NULL CHECK (status IN ('sent', 'failed')),
	error text,
	attempts integer NOT NULL DEFAULT 1,
	message_id text,
	created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS email_log_org_idx ON email_log (organization_id, created_at DESC);

-- ---------------------------------------------------------------- platform billing
-- Separate from each organisation's own accounting.
CREATE SEQUENCE IF NOT EXISTS platform_invoice_seq START 1;
CREATE TABLE IF NOT EXISTS platform_invoices (
	id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	invoice_number text NOT NULL UNIQUE,
	organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
	plan_id uuid REFERENCES subscription_plans(id),
	billing_cycle text NOT NULL,
	period_start date NOT NULL,
	period_end date NOT NULL,
	amount numeric(12,2) NOT NULL,
	tax_percent numeric(5,2) NOT NULL,
	tax_amount numeric(12,2) NOT NULL,
	total numeric(12,2) NOT NULL,
	currency text NOT NULL DEFAULT 'INR',
	status text NOT NULL DEFAULT 'Pending' CHECK (status IN ('Pending', 'Paid', 'Overdue', 'Cancelled')),
	issued_at date NOT NULL DEFAULT current_date,
	due_at date NOT NULL,
	paid_at timestamptz,
	notes text,
	created_by text,
	created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS platform_payments (
	id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	invoice_id uuid NOT NULL REFERENCES platform_invoices(id) ON DELETE CASCADE,
	amount numeric(12,2) NOT NULL,
	method text NOT NULL,
	reference text,
	-- Only 'Confirmed' payments mark an invoice paid.
	status text NOT NULL CHECK (status IN ('Confirmed', 'Pending', 'Failed')),
	recorded_by text NOT NULL,
	recorded_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS platform_settings (
	key text PRIMARY KEY,
	value jsonb NOT NULL,
	updated_by text,
	updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO platform_settings (key, value) VALUES
	('billing', '{"sellerName": "VantaCore AI", "gstin": "", "address": "", "invoicePrefix": "VC", "dueDays": 15}'::jsonb)
ON CONFLICT (key) DO NOTHING;
