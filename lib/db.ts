// Legacy entry point kept for older routes (`import { sql } from '@/lib/db'`).
// Everything now goes through the single node-postgres pool in lib/db/index.ts,
// which talks to any PostgreSQL server via DATABASE_URL (no Neon driver).
import { sql } from './db/index'

export async function query<T extends Record<string, unknown> = Record<string, unknown>>(
  strings: TemplateStringsArray,
  ...values: unknown[]
) {
  return sql<T>(strings, ...values)
}

export { sql, pool, db } from './db/index'
