// Developer check: runs the migration engine on a folder of workbooks against a database inside a transaction
// and rolls back (nothing is kept). Usage: DB=postgres://... node --experimental-strip-types --import ./scripts/tests/ts-resolve.mjs scripts/tests/migration-dry-run.mts <folder> [commit]
import pg from 'pg'
import { readFileSync, readdirSync } from 'node:fs'
import { prepare, commit } from '../../lib/migration/engine.ts'
const dir = process.argv[2]
const files = readdirSync(dir).filter((f) => f.endsWith('.xlsx')).map((name) => ({ name, data: readFileSync(`${dir}/${name}`) }))
const pool = new pg.Pool({ connectionString: process.env.DB })
const client = await pool.connect()
await client.query('BEGIN')
await client.query(readFileSync('db/migrations/0007_data_migration_runs.sql', 'utf8'))
const owner = (await client.query('SELECT owner_user_id FROM organization_master_companies LIMIT 1')).rows[0].owner_user_id
const p = await prepare(client, owner, files)
console.log(JSON.stringify(p.plan.totals), JSON.stringify(p.plan.sections))
for (const s of p.plan.sheets) {
  console.log(`\n## ${s.file} [${s.sheet}] → ${s.label} rows=${s.rows} ready=${s.ready} new=${s.created} upd=${s.updated} skipped=${s.skipped} warn=${s.warnings.length}`)
  console.log('ignored:', s.ignoredColumns.join(' | '))
  for (const e of s.errors.slice(0, 8)) console.log('  ERR', e.row, e.message)
  for (const w of [...s.warnings].sort((a, b) => b.rows.length - a.rows.length).slice(0, 14)) console.log(`  WARN x${w.rows.length}`, w.message.slice(0, 150))
}
if (process.argv[3] === 'commit') { const r = await commit(client, owner, 'test@example.com', p, files.map((f) => f.name)); console.log('committed run', r.runId, r.created.companies.length) }
await client.query('ROLLBACK'); client.release(); await pool.end()
