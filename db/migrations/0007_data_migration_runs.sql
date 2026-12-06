-- Bulk data migration: one row per run (several workbooks imported together).
-- created_ids lists what the run created, so the run can be undone later;
-- rows it only updated are listed in summary and are not touched by an undo.
CREATE TABLE IF NOT EXISTS data_migration_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_user_id text NOT NULL,
  created_by text NOT NULL,
  files jsonb NOT NULL DEFAULT '[]'::jsonb,
  summary jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_ids jsonb NOT NULL DEFAULT '{}'::jsonb,
  status text NOT NULL DEFAULT 'completed',
  undone_by text,
  undone_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS data_migration_runs_owner_idx ON data_migration_runs (owner_user_id, created_at DESC);
