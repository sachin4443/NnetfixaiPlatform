import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import type { Pool } from 'pg'

/**
 * Applies db/<folder>/*.sql in name order, once each, tracked in
 * public.schema_migrations. Same rules as scripts/db-migrate.mjs.
 * Returns the name of the newest migration (the schema version).
 */
export async function applyMigrations(pool: Pool, folder: 'migrations' | 'master-migrations'): Promise<{ applied: string[]; version: string | null }> {
  const dir = path.join(/*turbopackIgnore: true*/ process.cwd(), 'db', folder)
  const files = readdirSync(/*turbopackIgnore: true*/ dir).filter((file) => file.endsWith('.sql')).sort()
  const client = await pool.connect()
  const applied: string[] = []
  try {
    await client.query(`CREATE TABLE IF NOT EXISTS public.schema_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())`)
    const { rows } = await client.query<{ name: string }>('SELECT name FROM public.schema_migrations')
    const done = new Set(rows.map((row) => row.name))
    for (const file of files) {
      if (done.has(file)) continue
      const sqlText = readFileSync(/*turbopackIgnore: true*/ path.join(dir, file), 'utf8')
      await client.query('BEGIN')
      try {
        await client.query(sqlText)
        await client.query('INSERT INTO public.schema_migrations (name) VALUES ($1)', [file])
        await client.query('COMMIT')
        applied.push(file)
      } catch (error) {
        await client.query('ROLLBACK')
        throw new Error(`Migration ${file} failed: ${(error as Error).message}`)
      }
    }
  } finally {
    client.release()
  }
  return { applied, version: files.at(-1) ?? null }
}
