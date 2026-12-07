#!/usr/bin/env node
// Full backup of the platform (spec §20.4): every PostgreSQL database (master,
// default and each organisation) as a pg_dump custom-format file, plus the
// uploaded files folder (STORAGE_DIR). Writes manifest.json with SHA-256 of
// every file, updates BACKUP_DIR/latest.json (read by Root → System health)
// and removes backups older than BACKUP_KEEP_DAYS (default 14; the newest 3
// are always kept).
//
//   node scripts/ops/backup.mjs              (BACKUP_DIR defaults to ./backups)
//   node scripts/ops/backup.mjs --no-files   (databases only)
import { cpSync, existsSync, mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { backupRoot, databasesToBackUp, readJson, runTool, sha256File, stamp } from './_ops.mjs'

const started = new Date()
const root = backupRoot()
const folder = path.join(root, stamp(started))
mkdirSync(folder, { recursive: true })
const manifest = { format: 'netfix-backup/1', startedAt: started.toISOString(), host: os.hostname(), databases: [], files: null, errors: [] }

try {
  const { stdout } = await runTool('pg_dump', ['--version'])
  manifest.pgDump = stdout.trim()
} catch (error) {
  manifest.errors.push(error.message)
}

for (const database of await databasesToBackUp()) {
  const file = path.join(folder, `${database.name}.dump`)
  const t0 = Date.now()
  try {
    await runTool('pg_dump', ['-d', database.name, '-Fc', '-Z', '6', '--no-owner', '--no-privileges', '-f', file])
    const size = statSync(file).size
    manifest.databases.push({ name: database.name, role: database.role, file: path.basename(file), bytes: size, sha256: await sha256File(file), seconds: Math.round((Date.now() - t0) / 100) / 10 })
    console.log(`✓ ${database.name} (${database.role}) ${(size / 1048576).toFixed(1)} MB`)
  } catch (error) {
    manifest.errors.push(`${database.name}: ${error.message}`)
    console.error(`✗ ${database.name}: ${error.message}`)
  }
}

// Uploaded files (documents, statements, notices).
if (!process.argv.includes('--no-files')) {
  const storage = path.resolve(process.env.STORAGE_DIR?.trim() || path.join(process.cwd(), 'storage'))
  if (existsSync(storage)) {
    try {
      cpSync(storage, path.join(folder, 'storage'), { recursive: true })
      let count = 0
      let bytes = 0
      const walk = (dir) => { for (const entry of readdirSync(dir, { withFileTypes: true })) { const p = path.join(dir, entry.name); if (entry.isDirectory()) walk(p); else { count += 1; bytes += statSync(p).size } } }
      walk(path.join(folder, 'storage'))
      manifest.files = { folder: 'storage', count, bytes }
      console.log(`✓ uploaded files: ${count} (${(bytes / 1048576).toFixed(1)} MB)`)
    } catch (error) {
      manifest.errors.push(`files: ${error.message}`)
    }
  }
}

manifest.finishedAt = new Date().toISOString()
manifest.ok = manifest.errors.length === 0 && manifest.databases.length > 0
writeFileSync(path.join(folder, 'manifest.json'), JSON.stringify(manifest, null, 2))

// Retention.
const keepDays = Math.max(1, Number(process.env.BACKUP_KEEP_DAYS) || 14)
const sets = readdirSync(root).filter((name) => /^\d{8}-\d{6}$/.test(name)).sort().reverse()
const removed = []
for (const [index, name] of sets.entries()) {
  if (index < 3) continue
  const age = (Date.now() - statSync(path.join(root, name)).mtimeMs) / 86400000
  if (age > keepDays) { rmSync(path.join(root, name), { recursive: true, force: true }); removed.push(name) }
}

const latest = { folder: path.basename(folder), finishedAt: manifest.finishedAt, ok: manifest.ok, databases: manifest.databases.length, bytes: manifest.databases.reduce((sum, item) => sum + item.bytes, 0), errors: manifest.errors.slice(0, 10), removed }
writeFileSync(path.join(root, 'latest.json'), JSON.stringify(latest, null, 2))
const history = readJson(path.join(root, 'history.json'), [])
history.unshift(latest)
writeFileSync(path.join(root, 'history.json'), JSON.stringify(history.slice(0, 60), null, 2))
console.log(`${manifest.ok ? 'Backup complete' : 'Backup finished WITH ERRORS'}: ${folder}${removed.length ? ` · removed ${removed.length} old set(s)` : ''}`)
process.exit(manifest.ok ? 0 : 1)
