/**
 * Creates the tables of the Property, GST and Email Intelligence modules.
 *
 *   pnpm db:modules        (also run by pnpm db:migrate)
 *
 * The app creates these on first use of each module; this script creates them
 * up front so the database is complete right after setup. Idempotent: every
 * statement is CREATE ... IF NOT EXISTS, existing tables and rows are untouched.
 */
import { register } from 'node:module'
import { loadEnv, requireDatabaseUrl } from './_env.mjs'

loadEnv()
requireDatabaseUrl()
register('./_ts-hooks.mjs', import.meta.url)

const modules = [
  ['Property Intelligence', '../lib/property-intelligence/ddl.ts', 'ensurePropertyIntelligenceSchema'],
  ['GST Intelligence', '../lib/gst-intelligence/ddl.ts', 'ensureGstSchema'],
  ['Email Intelligence', '../lib/email-intelligence/ddl.ts', 'ensureEmailIntelligenceSchema'],
]

const { pool } = await import('../lib/db/index.ts')
let failed = 0
for (const [label, file, fn] of modules) {
  try {
    const mod = await import(file)
    await mod[fn]()
    console.log(`  ok  ${label} tables`)
  } catch (error) {
    failed += 1
    console.error(`  FAILED  ${label}: ${error.cause?.message ?? error.message}`)
  }
}
const { rows } = await pool.query(
  `SELECT count(*)::int AS n FROM information_schema.tables WHERE table_type = 'BASE TABLE' AND table_schema NOT IN ('pg_catalog', 'information_schema')`,
)
console.log(`Database now has ${rows[0].n} tables.`)
await pool.end()
process.exit(failed ? 1 : 0)
