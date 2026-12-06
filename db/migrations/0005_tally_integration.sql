-- Tally integration (per organisation database). Ledgers and vouchers pulled
-- from TallyPrime or Tally.ERP 9 over its XML/HTTP interface. Idempotent.

CREATE TABLE IF NOT EXISTS tally_connections (
	id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	owner_user_id text NOT NULL,
	name text NOT NULL,
	host text NOT NULL,
	port integer NOT NULL DEFAULT 9000 CHECK (port BETWEEN 1 AND 65535),
	-- Company as named in Tally; empty = the company currently open in Tally.
	tally_company text NOT NULL DEFAULT '',
	-- Linked company of this organisation (organization_master_companies.id), optional.
	company_id uuid,
	-- Filled by "Test connection": TallyPrime / Tally.ERP 9 / Tally (unknown edition).
	product text,
	product_version text,
	request_style text,               -- 'collection' or 'legacy', whichever this Tally answered
	enabled boolean NOT NULL DEFAULT true,
	sync_from date,
	last_tested_at timestamptz,
	last_test_ok boolean,
	last_test_message text,
	last_synced_at timestamptz,
	created_by text NOT NULL,
	created_at timestamptz NOT NULL DEFAULT now(),
	updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS tally_connections_owner_idx ON tally_connections (owner_user_id);

CREATE TABLE IF NOT EXISTS tally_sync_runs (
	id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	connection_id uuid NOT NULL REFERENCES tally_connections(id) ON DELETE CASCADE,
	kind text NOT NULL CHECK (kind IN ('ledgers', 'vouchers', 'all')),
	status text NOT NULL CHECK (status IN ('running', 'success', 'failed')),
	from_date date,
	to_date date,
	ledgers_upserted integer NOT NULL DEFAULT 0,
	vouchers_upserted integer NOT NULL DEFAULT 0,
	error text,
	started_by text NOT NULL,
	started_at timestamptz NOT NULL DEFAULT now(),
	finished_at timestamptz
);
CREATE INDEX IF NOT EXISTS tally_sync_runs_conn_idx ON tally_sync_runs (connection_id, started_at DESC);

CREATE TABLE IF NOT EXISTS tally_ledgers (
	id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	connection_id uuid NOT NULL REFERENCES tally_connections(id) ON DELETE CASCADE,
	guid text NOT NULL,
	name text NOT NULL,
	parent text,
	gstin text,
	opening_balance numeric(18,2),
	closing_balance numeric(18,2),
	alter_id bigint,
	synced_at timestamptz NOT NULL DEFAULT now(),
	UNIQUE (connection_id, guid)
);

CREATE TABLE IF NOT EXISTS tally_vouchers (
	id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	connection_id uuid NOT NULL REFERENCES tally_connections(id) ON DELETE CASCADE,
	guid text NOT NULL,
	voucher_date date,
	voucher_type text,
	voucher_number text,
	party_ledger text,
	amount numeric(18,2),
	narration text,
	-- [{ledger, amount, isDeemedPositive}] as Tally reported them
	entries jsonb NOT NULL DEFAULT '[]'::jsonb,
	is_cancelled boolean NOT NULL DEFAULT false,
	alter_id bigint,
	synced_at timestamptz NOT NULL DEFAULT now(),
	UNIQUE (connection_id, guid)
);
CREATE INDEX IF NOT EXISTS tally_vouchers_date_idx ON tally_vouchers (connection_id, voucher_date DESC);
