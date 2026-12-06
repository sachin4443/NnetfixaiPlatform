#!/usr/bin/env node
// Restores a backup made by backup.mjs.
//
//   node scripts/ops/restore.mjs --list
//       backup sets in BACKUP_DIR
//   node scripts/ops/restore.mjs --drill [--from <set>]
//       restore drill: every database of the set (default: newest) is restored into a
//       temporary database, checked (tables, row counts) and dropped again. Nothing
//       live is touched. The result is written to BACKUP_DIR/drills.json and shown in
//       Root → System health. Run it at least monthly.
//   node scripts/ops/restore.mjs --from <set> --db <name> [--as <new name>]
//       restores one database into a NEW database (default <name>_restored_<time>);
//       point the application at it after checking it.
//   node scripts/ops/restore.mjs --from <set> --db <name> --replace --yes
//       drops and recreates <name> from the backup. Stop the application first.
//
// Every dump is verified against the SHA-256 in manifest.json before it is used.
import { existsSync, readdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import pg from 'pg'
import { backupRoot, readJson, runTool, sha256File, stamp, urlFor } from './_ops.mjs'

const args = process.argv.slice(2)
const flag = (name) => args.includes(`--${name}`)
const value = (name) => { const index = args.indexOf(`--${name}`); return index >= 0 ? args[index + 1] : undefined }
const root = backupRoot()
const sets = existsSync(root) ? readdirSync(root).filter((name) => /^\d{8}-\d{6}$/.test(name)).sort().reverse() : []
const SAFE_NAME = /^[A-Za-z0-9_]{1,63}$/

if (flag('list')) {
  if (!sets.length) console.log(`No backups in ${root}.`)
  for (const set of sets) {
    const manifest = readJson(path.join(root, set, 'manifest.json'), null)
    console.log(`${set}  ${manifest?.ok ? 'OK   ' : 'ERROR'}  ${manifest?.databases?.map((item) => item.name).join(', ') ?? 'no manifest'}`)
  }
  process.exit(0)
}

const set = value('from') ?? sets[0]
if (!set || !existsSync(path.join(root, set))) { console.error(`Backup set not found${set ? `: ${set}` : ` in ${root}`}. Use --list.`); process.exit(1) }
const manifest = readJson(path.join(root, set, 'manifest.json'), null)
if (!manifest?.databases?.length) { console.error('This backup set has no manifest or no databases.'); process.exit(1) }

async function admin(sqlText) {
  const client = new pg.Client({ connectionString: urlFor('postgres') })
  await client.connect()
  try { return await client.query(sqlText) } finally { await client.end() }
}

async function verified(entry) {
  const file = path.join(root, set, entry.file)
  if (!existsSync(file)) throw new Error(`${entry.file} is missing`)
  const hash = await sha256File(file)
  if (hash !== entry.sha256) throw new Error(`${entry.file} is damaged (SHA-256 does not match the manifest)`)
  return file
}

async function restoreInto(entry, target) {
  if (!SAFE_NAME.test(target)) throw new Error(`Unsafe database name: ${target}`)
  const file = await verified(entry)
  await admin(`CREATE DATABASE "${target}"`)
  // pgvector and other extensions are created by the dump itself.
  await runTool('pg_restore', ['-d', target, '--no-owner', '--no-privileges', '--exit-on-error', file])
}

async function check(target) {
  const client = new pg.Client({ connectionString: urlFor(target) })
  await client.connect()
  try {
    const { rows: tables } = await client.query("SELECT schemaname, relname, n_live_tup FROM pg_stat_user_tables")
    const { rows: [{ count }] } = await client.query("SELECT count(*)::int AS count FROM information_schema.tables WHERE table_schema NOT IN ('pg_catalog','information_schema')")
    const rows = {}
    for (const name of ['organizations', '"user"', 'organization_master_companies', 'employees', 'gst.legal_provisions', 'gst.notices']) {
      try { rows[name.replace(/"/g, '')] = (await client.query(`SELECT count(*)::int AS n FROM ${name}`)).rows[0].n } catch { /* table not in this database */ }
    }
    return { tables: count, statsTables: tables.length, rows }
  } finally { await client.end() }
}

if (flag('drill')) {
  const started = new Date()
  const results = []
  for (const entry of manifest.databases) {
    const target = `drill_${stamp(started).replace('-', '_')}_${results.length}`
    const t0 = Date.now()
    try {
      await restoreInto(entry, target)
      const summary = await check(target)
      results.push({ database: entry.name, ok: summary.tables > 0, seconds: Math.round((Date.now() - t0) / 100) / 10, ...summary })
      console.log(`✓ ${entry.name}: ${summary.tables} tables ${JSON.stringify(summary.rows)}`)
    } catch (error) {
      results.push({ database: entry.name, ok: false, error: error.message.slice(0, 400) })
      console.error(`✗ ${entry.name}: ${error.message}`)
    } finally {
      await admin(`DROP DATABASE IF EXISTS "${target}" WITH (FORCE)`).catch(() => undefined)
    }
  }
  const drill = { at: started.toISOString(), set, ok: results.every((item) => item.ok), results }
  const drills = readJson(path.join(root, 'drills.json'), [])
  drills.unshift(drill)
  writeFileSync(path.join(root, 'drills.json'), JSON.stringify(drills.slice(0, 30), null, 2))
  console.log(drill.ok ? `Restore drill passed for set ${set}.` : `Restore drill FAILED for set ${set}.`)
  process.exit(drill.ok ? 0 : 1)
}

const name = value('db')
const entry = manifest.databases.find((item) => item.name === name)
if (!entry) { console.error(`Database ${name ?? '(none)'} is not in set ${set}. In this set: ${manifest.databases.map((item) => item.name).join(', ')}`); process.exit(1) }

if (flag('replace')) {
  if (!flag('yes')) { console.error(`--replace drops ${name} and recreates it from ${set}. Stop the application, then add --yes.`); process.exit(1) }
  await verified(entry)
  await admin(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`)
  await restoreInto(entry, name)
  console.log(`✓ ${name} replaced from backup ${set}:`, JSON.stringify((await check(name)).rows))
} else {
  const target = value('as') ?? `${name}_restored_${stamp().replace('-', '_')}`.slice(0, 63)
  await restoreInto(entry, target)
  console.log(`✓ ${name} restored into NEW database ${target}:`, JSON.stringify((await check(target)).rows))
}
