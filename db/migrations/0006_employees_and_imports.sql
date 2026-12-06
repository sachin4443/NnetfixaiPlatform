-- Employees (per organisation database), departments, designations, documents,
-- activity history, and the reusable Excel import history. Idempotent.

CREATE TABLE IF NOT EXISTS hr_departments (
	id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	owner_user_id text NOT NULL,
	code text NOT NULL,
	name text NOT NULL,
	description text,
	is_active boolean NOT NULL DEFAULT true,
	created_by text NOT NULL,
	created_at timestamptz NOT NULL DEFAULT now(),
	updated_at timestamptz NOT NULL DEFAULT now(),
	UNIQUE (owner_user_id, code)
);
CREATE UNIQUE INDEX IF NOT EXISTS hr_departments_name_idx ON hr_departments (owner_user_id, lower(name));

CREATE TABLE IF NOT EXISTS hr_designations (
	id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	owner_user_id text NOT NULL,
	code text NOT NULL,
	name text NOT NULL,
	level integer,
	is_active boolean NOT NULL DEFAULT true,
	created_by text NOT NULL,
	created_at timestamptz NOT NULL DEFAULT now(),
	updated_at timestamptz NOT NULL DEFAULT now(),
	UNIQUE (owner_user_id, code)
);
CREATE UNIQUE INDEX IF NOT EXISTS hr_designations_name_idx ON hr_designations (owner_user_id, lower(name));

CREATE TABLE IF NOT EXISTS hr_employees (
	id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	owner_user_id text NOT NULL,
	-- Every employee belongs to one company of the organisation.
	company_id uuid NOT NULL REFERENCES organization_master_companies(id) ON DELETE RESTRICT,
	employee_code text NOT NULL,
	full_name text NOT NULL,
	photo_path text,
	email text,
	mobile text,
	department_id uuid REFERENCES hr_departments(id) ON DELETE SET NULL,
	designation_id uuid REFERENCES hr_designations(id) ON DELETE SET NULL,
	joining_date date,
	leaving_date date,
	employment_type text NOT NULL DEFAULT 'Full-time'
		CHECK (employment_type IN ('Full-time', 'Part-time', 'Contract', 'Intern', 'Consultant', 'Temporary')),
	reporting_manager_id uuid REFERENCES hr_employees(id) ON DELETE SET NULL,
	-- Salary and bank: separate right ("Employee salary & bank").
	salary_ctc_annual numeric(14,2),
	salary_currency char(3) NOT NULL DEFAULT 'INR',
	salary_notes text,
	bank_account_name text,
	bank_name text,
	bank_ifsc text,
	bank_account_enc text,          -- AES-256-GCM
	bank_account_last4 text,
	pan text,
	-- Aadhaar: only when needed; encrypted, shown masked (last 4 digits).
	aadhaar_enc text,
	aadhaar_last4 text,
	date_of_birth date,
	gender text,
	address text,
	city text,
	state text,
	pin_code text,
	emergency_contact_name text,
	emergency_contact_relation text,
	emergency_contact_phone text,
	status text NOT NULL DEFAULT 'Active'
		CHECK (status IN ('Active', 'On leave', 'Notice period', 'Resigned', 'Terminated', 'Inactive')),
	notes text,
	created_by text NOT NULL,
	updated_by text,
	created_at timestamptz NOT NULL DEFAULT now(),
	updated_at timestamptz NOT NULL DEFAULT now(),
	UNIQUE (owner_user_id, employee_code)
);
CREATE INDEX IF NOT EXISTS hr_employees_company_idx ON hr_employees (owner_user_id, company_id);
CREATE INDEX IF NOT EXISTS hr_employees_name_idx ON hr_employees (owner_user_id, lower(full_name));
CREATE UNIQUE INDEX IF NOT EXISTS hr_employees_email_idx ON hr_employees (owner_user_id, lower(email)) WHERE email IS NOT NULL AND email <> '';

CREATE TABLE IF NOT EXISTS hr_employee_documents (
	id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	employee_id uuid NOT NULL REFERENCES hr_employees(id) ON DELETE CASCADE,
	document_type text NOT NULL,
	file_name text NOT NULL,
	storage_path text NOT NULL,
	content_type text,
	size_bytes bigint NOT NULL DEFAULT 0,
	expiry_date date,
	uploaded_by text NOT NULL,
	uploaded_at timestamptz NOT NULL DEFAULT now()
);

-- History survives deletion of the employee (no foreign key on purpose).
CREATE TABLE IF NOT EXISTS hr_employee_activity (
	id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	owner_user_id text NOT NULL,
	employee_id uuid NOT NULL,
	employee_code text,
	action text NOT NULL,
	actor_email text NOT NULL,
	detail jsonb,
	created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS hr_employee_activity_emp_idx ON hr_employee_activity (employee_id, created_at DESC);

-- Every Excel import: what was uploaded, validation result, outcome.
CREATE TABLE IF NOT EXISTS data_import_batches (
	id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	owner_user_id text NOT NULL,
	import_type text NOT NULL,
	file_name text NOT NULL,
	status text NOT NULL CHECK (status IN ('validated', 'completed', 'failed', 'cancelled')),
	mode text CHECK (mode IN ('valid-only', 'all-or-nothing')),
	mapping jsonb NOT NULL DEFAULT '{}'::jsonb,
	total_rows integer NOT NULL DEFAULT 0,
	valid_rows integer NOT NULL DEFAULT 0,
	error_rows integer NOT NULL DEFAULT 0,
	imported_rows integer NOT NULL DEFAULT 0,
	rows jsonb NOT NULL DEFAULT '[]'::jsonb,     -- normalised rows with their errors (kept for the error file)
	failure text,
	created_by text NOT NULL,
	created_at timestamptz NOT NULL DEFAULT now(),
	completed_at timestamptz
);
CREATE INDEX IF NOT EXISTS data_import_batches_owner_idx ON data_import_batches (owner_user_id, created_at DESC);
