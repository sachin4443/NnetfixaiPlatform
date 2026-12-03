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
