import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres'
import { Pool } from 'pg'
import * as schema from './schema'
import { tenantStorage } from './tenant-context'

type Connection = { pool: Pool; db: NodePgDatabase<typeof schema> }
const globalForPostgres = globalThis as typeof globalThis & { postgresPool?: Pool; tenantConnections?: Map<string, Connection> }

/** Default database (DATABASE_URL): the first organisation (MARG) and the scripts. */
const defaultPool = globalForPostgres.postgresPool ?? new Pool({ connectionString: process.env.DATABASE_URL })
if (process.env.NODE_ENV !== 'production') globalForPostgres.postgresPool = defaultPool
const defaultConnection: Connection = { pool: defaultPool, db: drizzle(defaultPool, { schema }) }

const connections = globalForPostgres.tenantConnections ?? new Map<string, Connection>()
globalForPostgres.tenantConnections = connections

const SAFE_DB_NAME = /^[A-Za-z][A-Za-z0-9_]{0,62}$/

/** Same server and credentials as DATABASE_URL, another database. */
export function databaseUrlFor(databaseName: string): string {
  if (!SAFE_DB_NAME.test(databaseName)) throw new Error('Invalid organisation database name.')
  const url = new URL(process.env.DATABASE_URL ?? '')
  url.pathname = `/${databaseName}`
  return url.toString()
}

export function defaultDatabaseName(): string {
  try { return decodeURIComponent(new URL(process.env.DATABASE_URL ?? '').pathname.replace(/^\//, '')) } catch { return '' }
}

export function connectionFor(databaseName: string | null | undefined): Connection {
  if (!databaseName || databaseName === defaultDatabaseName()) return defaultConnection
  let connection = connections.get(databaseName)
  if (!connection) {
    const pool = new Pool({ connectionString: databaseUrlFor(databaseName), max: 5, idleTimeoutMillis: 60_000 })
    connection = { pool, db: drizzle(pool, { schema }) }
    connections.set(databaseName, connection)
  }
  return connection
}

/** Closes an organisation's pool (before dropping or restoring its database). */
export async function closeConnection(databaseName: string) {
  const connection = connections.get(databaseName)
  if (connection) {
    connections.delete(databaseName)
    await connection.pool.end().catch(() => {})
  }
}

function current(): Connection {
  return connectionFor(tenantStorage.getStore()?.databaseName)
}

function routed<T extends object>(pick: (connection: Connection) => T): T {
  return new Proxy({} as T, {
    get(_target, property) {
      const target = pick(current()) as Record<PropertyKey, unknown>
      const value = target[property]
      return typeof value === 'function' ? (value as (...args: unknown[]) => unknown).bind(target) : value
    },
  })
}

/** pg pool of the current request's organisation. */
export const pool: Pool = routed((connection) => connection.pool)
/** drizzle instance of the current request's organisation. */
export const db: NodePgDatabase<typeof schema> = routed((connection) => connection.db)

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
