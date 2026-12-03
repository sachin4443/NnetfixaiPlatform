/**
 * Creates / updates the database schema on your own PostgreSQL server.
 *
 *   pnpm db:migrate
 *
 * Runs every db/migrations/*.sql file in name order, once each, recording what
 * ran in public.schema_migrations. All migrations are idempotent, so running
 * them on a database restored from Neon (pg_dump/pg_restore) is safe too.
 *
 * Module tables for Email / Property / GST Intelligence are additionally
 * created and kept up to date by the app itself on first use.
 */
import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import pg from 'pg'
import { loadEnv, requireDatabaseUrl } from './_env.mjs'

loadEnv()
const pool = new pg.Pool({ connectionString: requireDatabaseUrl() })
const dir = path.join(process.cwd(), 'db', 'migrations')
const files = readdirSync(dir).filter((file) => file.endsWith('.sql')).sort()

const client = await pool.connect()
try {
  await client.query(`CREATE TABLE IF NOT EXISTS public.schema_migrations (
    name text PRIMARY KEY,
    applied_at timestamptz NOT NULL DEFAULT now()
  )`)
  const { rows } = await client.query('SELECT name FROM public.schema_migrations')
  const applied = new Set(rows.map((row) => row.name))
  let ran = 0
  for (const file of files) {
    if (applied.has(file)) continue
    process.stdout.write(`→ ${file} ... `)
    const sqlText = readFileSync(path.join(dir, file), 'utf8')
    await client.query('BEGIN')
    try {
      await client.query(sqlText)
      await client.query('INSERT INTO public.schema_migrations (name) VALUES ($1)', [file])
      await client.query('COMMIT')
      console.log('done')
      ran += 1
    } catch (error) {
      await client.query('ROLLBACK')
      console.log('FAILED')
      if (/extension "vector"/i.test(String(error?.message))) {
        console.error('\nThe pgvector extension is not installed on this PostgreSQL server.')
        console.error('Install it (Windows: https://github.com/pgvector/pgvector#windows, Ubuntu: apt install postgresql-16-pgvector) and re-run.')
      }
      throw error
    }
  }
  console.log(ran ? `Applied ${ran} migration(s).` : 'Database schema is already up to date.')
} finally {
  client.release()
  await pool.end()
}
