import { drizzle } from 'drizzle-orm/node-postgres'
import { Pool, type PoolClient } from 'pg'
import * as schema from './schema'

/**
 * SaaS_MasterDB: logins, organisations, plans, memberships, support sessions,
 * SMTP settings, platform billing and audit. Business data never lives here.
 *
 * MASTER_DATABASE_URL, or the DATABASE_URL server with database SaaS_MasterDB.
 */
export const MASTER_DATABASE_NAME = 'SaaS_MasterDB'

export function masterDatabaseUrl(): string {
  if (process.env.MASTER_DATABASE_URL) return process.env.MASTER_DATABASE_URL
  const url = new URL(process.env.DATABASE_URL ?? 'postgresql://localhost/postgres')
  url.pathname = `/${MASTER_DATABASE_NAME}`
  return url.toString()
}

const globalForMaster = globalThis as typeof globalThis & { masterPool?: Pool }
export const masterPool = globalForMaster.masterPool ?? new Pool({ connectionString: masterDatabaseUrl(), max: 10 })
if (process.env.NODE_ENV !== 'production') globalForMaster.masterPool = masterPool

/** drizzle over the master database (only the auth tables are used through it). */
export const masterDb = drizzle(masterPool, { schema })

export async function masterQuery<T extends Record<string, unknown> = Record<string, unknown>>(text: string, params: unknown[] = []): Promise<T[]> {
  const result = await masterPool.query(text, params)
  return result.rows as T[]
}

export async function masterTransaction<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await masterPool.connect()
  try {
    await client.query('BEGIN')
    const result = await fn(client)
    await client.query('COMMIT')
    return result
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {})
    throw error
  } finally {
    client.release()
  }
}

export async function platformAudit(entry: { actorUserId?: string | null; actorEmail: string; action: string; organizationId?: string | null; target?: string | null; detail?: unknown; ip?: string | null }) {
  await masterPool.query(
    'INSERT INTO platform_audit_log (actor_user_id, actor_email, action, organization_id, target, detail, ip) VALUES ($1, $2, $3, $4, $5, $6, $7)',
    [entry.actorUserId ?? null, entry.actorEmail, entry.action, entry.organizationId ?? null, entry.target ?? null, entry.detail === undefined ? null : JSON.stringify(entry.detail), entry.ip ?? null],
  )
}
