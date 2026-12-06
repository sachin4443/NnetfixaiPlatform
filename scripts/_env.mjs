// Minimal .env loader for the standalone scripts (no dependency on dotenv).
// Reads .env.local, then .env, without overriding variables already set.
import { existsSync, readFileSync } from 'node:fs'

export function loadEnv(files = ['.env.local', '.env', '.env.development.local']) {
  for (const path of files) {
    if (!existsSync(path)) continue
    for (const line of readFileSync(path, 'utf8').split(/\r?\n/)) {
      const match = line.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/)
      if (!match) continue
      let value = match[2]
      if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
        value = value.slice(1, -1)
      }
      process.env[match[1]] ??= value
    }
  }
}

export function requireDatabaseUrl() {
  const url = process.env.DATABASE_URL || process.env.POSTGRES_URL
  if (!url) {
    console.error('DATABASE_URL is not set. Copy .env.example to .env.local and fill it in.')
    process.exit(1)
  }
  return url
}

export const MASTER_DATABASE_NAME = 'SaaS_MasterDB'

/** SaaS_MasterDB: MASTER_DATABASE_URL, or the DATABASE_URL server with that database name. */
export function masterDatabaseUrl() {
  if (process.env.MASTER_DATABASE_URL) return process.env.MASTER_DATABASE_URL
  const url = new URL(requireDatabaseUrl())
  url.pathname = `/${MASTER_DATABASE_NAME}`
  return url.toString()
}

/** Same server, another database (the maintenance database "postgres" by default). */
export function serverDatabaseUrl(databaseName = 'postgres') {
  const url = new URL(requireDatabaseUrl())
  url.pathname = `/${databaseName}`
  return url.toString()
}

export function databaseNameOf(connectionString) {
  return decodeURIComponent(new URL(connectionString).pathname.replace(/^\//, ''))
}

/**
 * Database that holds the logins: SaaS_MasterDB once `pnpm saas:bootstrap`
 * has run, otherwise (older single-database installs) DATABASE_URL.
 */
export async function authDatabaseUrl(pg) {
  const url = masterDatabaseUrl()
  const probe = new pg.Client({ connectionString: url })
  try {
    await probe.connect()
    const { rows } = await probe.query(`SELECT to_regclass('public.organizations') AS t`)
    return rows[0]?.t ? { url, master: true } : { url: requireDatabaseUrl(), master: false }
  } catch {
    return { url: requireDatabaseUrl(), master: false }
  } finally {
    await probe.end().catch(() => {})
  }
}
