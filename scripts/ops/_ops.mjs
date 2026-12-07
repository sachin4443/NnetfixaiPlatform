// Shared helpers of the backup / restore scripts. Credentials are passed to the
// PostgreSQL tools through the environment (PGPASSWORD), never on the command line
// and never printed.
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { createReadStream, existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import pg from 'pg'
import { loadEnv, requireDatabaseUrl, MASTER_DATABASE_NAME } from '../_env.mjs'

loadEnv()

export function connection() {
  const url = new URL(requireDatabaseUrl())
  return {
    host: url.hostname || 'localhost',
    port: url.port || '5432',
    user: decodeURIComponent(url.username || 'postgres'),
    password: decodeURIComponent(url.password || ''),
    defaultDatabase: decodeURIComponent(url.pathname.replace(/^\//, '')),
  }
}

export function masterUrl() {
  if (process.env.MASTER_DATABASE_URL) return process.env.MASTER_DATABASE_URL
  const url = new URL(requireDatabaseUrl())
  url.pathname = `/${MASTER_DATABASE_NAME}`
  return url.toString()
}

export function urlFor(database) {
  const url = new URL(requireDatabaseUrl())
  url.pathname = `/${encodeURIComponent(database)}`
  return url.toString()
}

/** Master, default and every organisation database that exists on the server. */
export async function databasesToBackUp() {
  const c = connection()
  const out = new Map()
  const admin = new pg.Client({ connectionString: urlFor('postgres') })
  await admin.connect()
  const { rows: existing } = await admin.query('SELECT datname FROM pg_database WHERE NOT datistemplate')
  await admin.end()
  const exists = new Set(existing.map((row) => row.datname))
  const master = new URL(masterUrl()).pathname.replace(/^\//, '')
  if (exists.has(decodeURIComponent(master))) out.set(decodeURIComponent(master), 'master')
  if (exists.has(c.defaultDatabase)) out.set(c.defaultDatabase, 'default')
  try {
    const client = new pg.Client({ connectionString: masterUrl() })
    await client.connect()
    const { rows } = await client.query("SELECT database_name, name FROM organizations WHERE database_name IS NOT NULL ORDER BY org_number")
    await client.end()
    for (const row of rows) if (exists.has(row.database_name) && !out.has(row.database_name)) out.set(row.database_name, `organisation ${row.name}`)
  } catch (error) {
    console.warn(`Organisation list not read from the master database (${error.message}); backing up master and default only.`)
  }
  return [...out].map(([name, role]) => ({ name, role }))
}

/** Runs a PostgreSQL client tool; resolves with stderr. PG_BIN may point at the tools folder on Windows. */
export function runTool(tool, args) {
  const c = connection()
  const bin = process.env.PG_BIN ? path.join(process.env.PG_BIN, process.platform === 'win32' ? `${tool}.exe` : tool) : tool
  return new Promise((resolve, reject) => {
    const connectionArgs = args.includes('--version') ? [] : ['-h', c.host, '-p', c.port, '-U', c.user]
    const child = spawn(bin, [...connectionArgs, ...args], { env: { ...process.env, PGPASSWORD: c.password }, stdio: ['ignore', 'pipe', 'pipe'] })
    let stderr = ''
    let stdout = ''
    child.stdout.on('data', (chunk) => { stdout += chunk })
    child.stderr.on('data', (chunk) => { stderr += chunk })
    child.on('error', (error) => reject(new Error(`${tool} could not be started (${error.code}). Install the PostgreSQL client tools or set PG_BIN.`)))
    child.on('close', (code) => (code === 0 ? resolve({ stdout, stderr }) : reject(new Error(`${tool} exited with code ${code}: ${stderr.trim().slice(0, 500)}`))))
  })
}

export function sha256File(file) {
  return new Promise((resolve, reject) => {
    const hash = createHash('sha256')
    createReadStream(file).on('data', (chunk) => hash.update(chunk)).on('end', () => resolve(hash.digest('hex'))).on('error', reject)
  })
}

export function backupRoot() {
  return path.resolve(process.env.BACKUP_DIR?.trim() || path.join(process.cwd(), 'backups'))
}

export function readJson(file, fallback) {
  try { return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : fallback } catch { return fallback }
}

export function stamp(date = new Date()) {
  return date.toISOString().replace(/[-:]/g, '').replace(/\..*$/, '').replace('T', '-')
}
