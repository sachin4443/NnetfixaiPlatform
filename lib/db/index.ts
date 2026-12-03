import { drizzle } from 'drizzle-orm/node-postgres'
import { Pool } from 'pg'
import * as schema from './schema'

const globalForPostgres = globalThis as typeof globalThis & { postgresPool?: Pool }

export const pool = globalForPostgres.postgresPool ?? new Pool({ connectionString: process.env.DATABASE_URL })

if (process.env.NODE_ENV !== 'production') {
  globalForPostgres.postgresPool = pool
}

export const db = drizzle(pool, { schema })

/**
 * postgres.js-style tagged template over the pg pool. Interpolated values
 * become bound $n parameters — never string-concatenated — so callers get
 * ergonomic parameterized SQL without injection risk. Resolves to row arrays.
 */
export async function sql<T extends Record<string, unknown> = Record<string, unknown>>(
  strings: TemplateStringsArray,
  ...values: unknown[]
): Promise<T[]> {
  let text = strings[0]
  const params: unknown[] = []
  for (let i = 0; i < values.length; i += 1) {
    params.push(values[i])
    text += `$${i + 1}${strings[i + 1]}`
  }
  const result = await pool.query(text, params)
  return result.rows as T[]
}
