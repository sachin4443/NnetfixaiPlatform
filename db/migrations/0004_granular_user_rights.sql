-- Granular rights: View, Add, Edit, Delete, Approve, Export, Import, Print, Manage settings
-- plus per-user overrides. Idempotent.

-- Old action keys -> new ones. "create" becomes "add"; "update" folds into "edit".
-- The old "approve" column was labelled "Print / Download" in the UI, so its
-- decisions seed the new print and export actions.
INSERT INTO "user_rights_grants" ("userId", "roleId", "accessSurface", "surfaceType", "permission", "decision")
SELECT "userId", "roleId", "accessSurface", "surfaceType", 'add', "decision"
FROM "user_rights_grants" WHERE "permission" = 'create'
ON CONFLICT ("userId", "roleId", "accessSurface", "permission") DO NOTHING;
DELETE FROM "user_rights_grants" WHERE "permission" IN ('create', 'update');

INSERT INTO "user_rights_grants" ("userId", "roleId", "accessSurface", "surfaceType", "permission", "decision")
SELECT "userId", "roleId", "accessSurface", "surfaceType", p.permission, "decision"
FROM "user_rights_grants" g CROSS JOIN (VALUES ('print'), ('export')) AS p(permission)
WHERE g."permission" = 'approve'
ON CONFLICT ("userId", "roleId", "accessSurface", "permission") DO NOTHING;

-- Per-user overrides. "userId" is the workspace owner (super administrator) who
-- manages them; "memberEmail" is the user they apply to. Decision Allow or Deny
-- wins over the user's role; no row means "inherit from role".
CREATE TABLE IF NOT EXISTS "user_rights_member_grants" (
	"id" text PRIMARY KEY DEFAULT gen_random_uuid()::text NOT NULL,
	"userId" text NOT NULL,
	"memberEmail" text NOT NULL,
	"accessSurface" text NOT NULL,
	"permission" text NOT NULL,
	"decision" text NOT NULL,
	"updatedBy" text,
	"updatedAt" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "user_rights_member_grants_decision_check" CHECK ("decision" IN ('Allow', 'Deny'))
);
CREATE UNIQUE INDEX IF NOT EXISTS "user_rights_member_grant_unique"
	ON "user_rights_member_grants" USING btree ("userId", "memberEmail", "accessSurface", "permission");

-- Who changed which right, and when (rights changes are audit events).
CREATE TABLE IF NOT EXISTS "user_rights_audit_log" (
	"id" text PRIMARY KEY DEFAULT gen_random_uuid()::text NOT NULL,
	"userId" text NOT NULL,
	"actorEmail" text NOT NULL,
	"action" text NOT NULL,
	"target" text NOT NULL,
	"detail" jsonb,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE INDEX IF NOT EXISTS "user_rights_audit_log_owner_idx" ON "user_rights_audit_log" ("userId", "createdAt" DESC);
