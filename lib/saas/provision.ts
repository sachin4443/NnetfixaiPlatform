import { Client } from 'pg'
import { closeConnection, connectionFor, databaseUrlFor, defaultDatabaseName } from '@/lib/db/index'
import { masterPool, platformAudit } from '@/lib/db/master'
import { oncePerDatabase, runWithTenant } from '@/lib/db/tenant-context'
import { ensureEmailIntelligenceSchema } from '@/lib/email-intelligence/ddl'
import { ensureGstSchema } from '@/lib/gst-intelligence/ddl'
import { ensurePropertyIntelligenceSchema } from '@/lib/property-intelligence/ddl'
import { applyMigrations } from './migrations'
import { upsertOrganizationLogin } from './logins'

/**
 * Creating an organisation's own database, step by step, with every step
 * recorded in provisioning_events. A failed run leaves the organisation in
 * provisioning_status 'Failed' with the error; retryProvisioning() continues
 * from the start (every step is idempotent). Nothing is reported as Ready
 * before the database is verified.
 */

async function event(organizationId: string, step: string, status: 'started' | 'done' | 'failed', message?: string) {
  await masterPool.query('INSERT INTO provisioning_events (organization_id, step, status, message) VALUES ($1, $2, $3, $4)', [organizationId, step, status, message ?? null])
}

function maintenanceUrl(): string {
  const url = new URL(process.env.DATABASE_URL ?? '')
  url.pathname = '/postgres'
  return url.toString()
}

async function createDatabase(databaseName: string) {
  databaseUrlFor(databaseName) // validates the name
  const client = new Client({ connectionString: maintenanceUrl() })
  await client.connect()
  try {
    const { rowCount } = await client.query('SELECT 1 FROM pg_database WHERE datname = $1', [databaseName])
    if (!rowCount) await client.query(`CREATE DATABASE "${databaseName}"`)
    return !rowCount
  } finally {
    await client.end()
  }
}

/** Org migrations, applied once per process per organisation database (keeps every org on the current version). */
const migratedFor = new Map<string, Promise<void>>()
export function ensureOrganizationMigrations(): Promise<void> {
  return oncePerDatabase(migratedFor, async () => {
    const { pool } = await import('@/lib/db/index')
    await applyMigrations(pool, 'migrations')
  })
}

const EXPECTED_TABLES = ['schema_migrations', 'user_rights_directory_users', 'user_rights_grants', 'organization_master_companies', 'group_company_master']

export type ProvisionInput = {
  organizationId: string
  /** Organisation Administrator; may be left out on a retry once the administrator exists. */
  adminEmail?: string
  adminName?: string
  adminPassword?: string
  actorEmail: string
}

export async function provisionOrganization(input: ProvisionInput): Promise<{ ok: boolean; error?: string }> {
  const { rows: [organization] } = await masterPool.query<{ databaseName: string; name: string }>(
    'SELECT database_name AS "databaseName", name FROM organizations WHERE id = $1', [input.organizationId])
  if (!organization) return { ok: false, error: 'Organisation not found.' }
  const { databaseName } = organization
  let step = 'start'
  try {
    await masterPool.query(`UPDATE organizations SET provisioning_status = 'Provisioning', provisioning_error = NULL, updated_at = now() WHERE id = $1`, [input.organizationId])

    step = 'create_database'
    await event(input.organizationId, step, 'started')
    if (databaseName === defaultDatabaseName()) throw new Error('Refusing to provision into the default database.')
    const created = await createDatabase(databaseName)
    await event(input.organizationId, step, 'done', created ? `Database ${databaseName} created.` : `Database ${databaseName} already existed.`)

    step = 'migrations'
    await event(input.organizationId, step, 'started')
    const { applied, version } = await applyMigrations(connectionFor(databaseName).pool, 'migrations')
    await event(input.organizationId, step, 'done', `${applied.length} migration(s) applied; version ${version ?? '-'}.`)

    step = 'module_tables'
    await event(input.organizationId, step, 'started')
    await runWithTenant({ databaseName, organizationId: input.organizationId }, async () => {
      await ensurePropertyIntelligenceSchema()
      await ensureGstSchema()
      await ensureEmailIntelligenceSchema()
    })
    await event(input.organizationId, step, 'done')

    step = 'organisation_admin'
    await event(input.organizationId, step, 'started')
    if (input.adminEmail && input.adminPassword) {
      const { created: newLogin } = await upsertOrganizationLogin({
        organizationId: input.organizationId,
        email: input.adminEmail,
        name: input.adminName || input.adminEmail,
        password: input.adminPassword,
        isOwner: true,
        role: 'Organisation Administrator',
        mustChangePassword: true,
      })
      await event(input.organizationId, step, 'done', `${newLogin ? 'Created' : 'Updated'} login ${input.adminEmail.toLowerCase()} (temporary password, must change at first sign-in).`)
    } else {
      await event(input.organizationId, step, 'done', 'Kept the existing Organisation Administrator.')
    }

    step = 'verify'
    await event(input.organizationId, step, 'started')
    const { rows } = await connectionFor(databaseName).pool.query<{ name: string }>(
      `SELECT table_name AS name FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE'`)
    const present = new Set(rows.map((row) => row.name))
    const missing = EXPECTED_TABLES.filter((name) => !present.has(name))
    if (missing.length) throw new Error(`Missing tables after setup: ${missing.join(', ')}`)
    const { rows: [owner] } = await masterPool.query('SELECT 1 FROM organization_members WHERE organization_id = $1 AND is_owner', [input.organizationId])
    if (!owner) throw new Error('Organisation Administrator is missing.')
    await event(input.organizationId, step, 'done', `${present.size} tables present.`)

    await masterPool.query(`UPDATE organizations SET provisioning_status = 'Ready', schema_version = $2, provisioning_error = NULL, updated_at = now() WHERE id = $1`, [input.organizationId, version])
    await platformAudit({ actorEmail: input.actorEmail, action: 'organization_provisioned', organizationId: input.organizationId, target: databaseName })
    return { ok: true }
  } catch (error) {
    const message = (error as Error).message?.slice(0, 1000) ?? 'Unknown error'
    await event(input.organizationId, step, 'failed', message).catch(() => {})
    await masterPool.query(`UPDATE organizations SET provisioning_status = 'Failed', provisioning_error = $2, updated_at = now() WHERE id = $1`, [input.organizationId, `${step}: ${message}`]).catch(() => {})
    await closeConnection(databaseName).catch(() => {})
    return { ok: false, error: `${step}: ${message}` }
  }
}
