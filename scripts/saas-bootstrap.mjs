/**
 * Sets up the multi-organisation (SaaS) layer. Safe to run again at any time.
 *
 *   pnpm saas:bootstrap
 *
 * 1. Creates the master database (SaaS_MasterDB) on the same PostgreSQL server
 *    and applies db/master-migrations.
 * 2. First run only: copies the existing logins of DATABASE_URL into it
 *    (logins then live in the master database; nothing is deleted from the
 *    old tables, which are no longer used).
 * 3. Registers the database in DATABASE_URL as the first organisation
 *    (MARG Group, number 1001, Enterprise, Active). Its data stays where it is.
 *    The INITIAL_ADMIN_EMAIL login is its Organisation Administrator; every
 *    other copied login becomes a member.
 * 4. Creates the Root Administrator from ROOT_ADMIN_EMAIL and
 *    ROOT_ADMIN_INITIAL_PASSWORD (environment only, never in code). The
 *    password must be changed at first sign-in. An existing Root login is left
 *    as it is (its password is not reset).
 *
 * Options: --org-name="MARG Group" --org-code=MARG
 */
import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import pg from 'pg'
import { hashPassword } from 'better-auth/crypto'
import { databaseNameOf, loadEnv, masterDatabaseUrl, requireDatabaseUrl, serverDatabaseUrl } from './_env.mjs'

loadEnv()
const args = {}
for (const arg of process.argv.slice(2)) {
  const match = arg.match(/^--(org-name|org-code)=(.*)$/s)
  if (match) args[match[1]] = match[2]
}
const orgName = (args['org-name'] ?? process.env.FIRST_ORG_NAME ?? 'MARG Group').trim()
const orgCode = (args['org-code'] ?? process.env.FIRST_ORG_CODE ?? 'MARG').trim().toUpperCase()
const tenantUrl = requireDatabaseUrl()
const tenantDb = databaseNameOf(tenantUrl)
const masterUrl = masterDatabaseUrl()
const masterName = databaseNameOf(masterUrl)

const quoteIdent = (name) => `"${name.replace(/"/g, '""')}"`

async function ensureMasterDatabase() {
  if (process.env.MASTER_DATABASE_URL) return // provisioned by the operator
  const server = new pg.Client({ connectionString: serverDatabaseUrl('postgres') })
  await server.connect()
  try {
    const { rowCount } = await server.query('SELECT 1 FROM pg_database WHERE datname = $1', [masterName])
    if (!rowCount) {
      await server.query(`CREATE DATABASE ${quoteIdent(masterName)}`)
      console.log(`  created database ${masterName}`)
    }
  } finally {
    await server.end()
  }
}

async function migrateMaster(client) {
  await client.query('CREATE TABLE IF NOT EXISTS public.schema_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())')
  const dir = path.join(process.cwd(), 'db', 'master-migrations')
  const done = new Set((await client.query('SELECT name FROM public.schema_migrations')).rows.map((row) => row.name))
  for (const file of readdirSync(dir).filter((name) => name.endsWith('.sql')).sort()) {
    if (done.has(file)) continue
    await client.query('BEGIN')
    try {
      await client.query(readFileSync(path.join(dir, file), 'utf8'))
      await client.query('INSERT INTO public.schema_migrations (name) VALUES ($1)', [file])
      await client.query('COMMIT')
      console.log(`  master migration ${file}`)
    } catch (error) {
      await client.query('ROLLBACK')
      throw new Error(`master migration ${file}: ${error.message}`)
    }
  }
}

async function tenantSchemaVersion(tenant) {
  const { rows } = await tenant.query("SELECT max(name) AS v FROM public.schema_migrations").catch(() => ({ rows: [] }))
  return rows[0]?.v ?? null
}

async function copyLogins(tenant, master) {
  const exists = await tenant.query(`SELECT to_regclass('public."user"') AS t`)
  if (!exists.rows[0].t) return []
  const { rows: users } = await tenant.query('SELECT id, name, email, "emailVerified", image, "createdAt", "updatedAt" FROM public."user"')
  let copied = 0
  for (const user of users) {
    const result = await master.query(
      `INSERT INTO "user" (id, name, email, "emailVerified", image, "createdAt", "updatedAt") VALUES ($1, $2, $3, $4, $5, $6, $7)
       ON CONFLICT DO NOTHING`,
      [user.id, user.name, user.email, user.emailVerified, user.image, user.createdAt, user.updatedAt])
    copied += result.rowCount ?? 0
  }
  const { rows: accounts } = await tenant.query('SELECT * FROM public."account"')
  for (const account of accounts) {
    await master.query(
      `INSERT INTO account (id, "accountId", "providerId", "userId", "accessToken", "refreshToken", "idToken", "accessTokenExpiresAt", "refreshTokenExpiresAt", scope, password, "createdAt", "updatedAt")
       SELECT $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13 WHERE EXISTS (SELECT 1 FROM "user" WHERE id = $4)
       ON CONFLICT DO NOTHING`,
      [account.id, account.accountId, account.providerId, account.userId, account.accessToken, account.refreshToken, account.idToken,
        account.accessTokenExpiresAt, account.refreshTokenExpiresAt, account.scope, account.password, account.createdAt, account.updatedAt])
  }
  if (copied) console.log(`  copied ${copied} login(s) into ${masterName}`)
  return users
}

async function registerFirstOrganization(tenant, master, users) {
  const version = await tenantSchemaVersion(tenant)
  let { rows: [organization] } = await master.query('SELECT id, name FROM organizations WHERE database_name = $1', [tenantDb])
  if (!organization) {
    ;({ rows: [organization] } = await master.query(
      `INSERT INTO organizations (code, name, plan_id, billing_cycle, subscription_start, status, database_name, provisioning_status, schema_version, created_by, activated_at, activated_by)
       VALUES ($1, $2, (SELECT id FROM subscription_plans WHERE code = 'enterprise'), 'yearly', current_date, 'Active', $3, 'Ready', $4, 'bootstrap', now(), 'bootstrap')
       RETURNING id, name`,
      [orgCode, orgName, tenantDb, version]))
    await master.query(`INSERT INTO provisioning_events (organization_id, step, status, message) VALUES ($1, 'registered', 'done', $2)`,
      [organization.id, `Existing database ${tenantDb} registered as the first organisation.`])
    console.log(`  registered organisation ${orgName} (${orgCode}) -> database ${tenantDb}`)
  } else {
    await master.query('UPDATE organizations SET schema_version = $2, updated_at = now() WHERE id = $1', [organization.id, version])
  }

  const ownerEmail = (process.env.INITIAL_ADMIN_EMAIL || process.env.ADMIN_EMAIL || '').trim().toLowerCase()
  const { rows: [currentOwner] } = await master.query('SELECT user_id FROM organization_members WHERE organization_id = $1 AND is_owner', [organization.id])
  const rootEmail = (process.env.ROOT_ADMIN_EMAIL || '').trim().toLowerCase()
  for (const user of users) {
    const email = user.email.toLowerCase()
    if (rootEmail && email === rootEmail) continue // the Root login never belongs to an organisation
    const { rows: [other] } = await master.query('SELECT 1 FROM organization_members WHERE user_id = $1 AND organization_id <> $2', [user.id, organization.id])
    if (other) continue
    const isOwner = !currentOwner && email === ownerEmail
    // Status follows the User Rights directory of the organisation when there is a row.
    const { rows: [directory] } = await tenant.query(
      `SELECT status, role FROM public.user_rights_directory_users WHERE lower(email) = $1 ORDER BY (lower(status) = 'active') DESC LIMIT 1`, [email]).catch(() => ({ rows: [] }))
    const status = isOwner || !directory || String(directory.status).toLowerCase() === 'active' ? 'Active' : (String(directory.status).toLowerCase() === 'pending' ? 'Pending' : 'Suspended')
    await master.query(
      `INSERT INTO organization_members (organization_id, user_id, is_owner, role, status) VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (organization_id, user_id) DO NOTHING`,
      [organization.id, user.id, isOwner, isOwner ? 'Organisation Administrator' : (directory?.role ?? 'Member'), status])
  }
  const { rows: [owner] } = await master.query(
    'SELECT u.email FROM organization_members m JOIN "user" u ON u.id = m.user_id WHERE m.organization_id = $1 AND m.is_owner', [organization.id])
  if (owner) console.log(`  ${organization.name}: Organisation Administrator ${owner.email}`)
  else console.log(`  WARNING: ${organization.name} has no Organisation Administrator. Set INITIAL_ADMIN_EMAIL to an existing login and run again.`)
}

async function ensureRootAdmin(master) {
  const email = (process.env.ROOT_ADMIN_EMAIL || '').trim().toLowerCase()
  if (!email) {
    console.log('  ROOT_ADMIN_EMAIL is not set: no Root Administrator created (set it with ROOT_ADMIN_INITIAL_PASSWORD and run again).')
    return
  }
  const { rows: [existing] } = await master.query('SELECT id, "isRootAdmin" FROM "user" WHERE lower(email) = $1', [email])
  if (existing) {
    const { rows: member } = await master.query('SELECT 1 FROM organization_members WHERE user_id = $1', [existing.id])
    if (member.length) {
      console.log(`  WARNING: ${email} is a login of an organisation; it cannot also be the Root Administrator. Use another ROOT_ADMIN_EMAIL.`)
      return
    }
    if (!existing.isRootAdmin) await master.query('UPDATE "user" SET "isRootAdmin" = true, "updatedAt" = now() WHERE id = $1', [existing.id])
    console.log(`  Root Administrator: ${email} (existing login, password unchanged)`)
    return
  }
  const password = process.env.ROOT_ADMIN_INITIAL_PASSWORD || ''
  if (password.length < 8) {
    console.log('  ROOT_ADMIN_INITIAL_PASSWORD is missing or shorter than 8 characters: Root Administrator not created.')
    return
  }
  const id = crypto.randomUUID().replace(/-/g, '')
  await master.query('BEGIN')
  try {
    await master.query(
      `INSERT INTO "user" (id, name, email, "emailVerified", "isRootAdmin", "mustChangePassword", "createdAt", "updatedAt")
       VALUES ($1, 'Root Administrator', $2, true, true, true, now(), now())`, [id, email])
    await master.query(
      `INSERT INTO account (id, "accountId", "providerId", "userId", password, "createdAt", "updatedAt") VALUES ($1, $2, 'credential', $2, $3, now(), now())`,
      [crypto.randomUUID(), id, await hashPassword(password)])
    await master.query(`INSERT INTO platform_audit_log (actor_email, action, target) VALUES ('bootstrap', 'root_admin_created', $1)`, [email])
    await master.query('COMMIT')
  } catch (error) {
    await master.query('ROLLBACK')
    throw error
  }
  console.log(`  Root Administrator created: ${email} (must change the password at first sign-in)`)
}

let exitCode = 0
try {
  console.log(`SaaS bootstrap: master database ${masterName}, first organisation database ${tenantDb}`)
  if (masterName === tenantDb) throw new Error('MASTER_DATABASE_URL must point to a different database than DATABASE_URL.')
  await ensureMasterDatabase()
  const master = new pg.Client({ connectionString: masterUrl })
  const tenant = new pg.Client({ connectionString: tenantUrl })
  await master.connect()
  await tenant.connect()
  try {
    await migrateMaster(master)
    // Logins are copied only when the database is registered for the first
    // time; afterwards the master database is the only source of logins.
    const { rows: registered } = await master.query('SELECT 1 FROM organizations WHERE database_name = $1', [tenantDb])
    const users = registered.length ? [] : await copyLogins(tenant, master)
    await registerFirstOrganization(tenant, master, users)
    await ensureRootAdmin(master)
  } finally {
    await master.end()
    await tenant.end()
  }
  console.log('SaaS bootstrap complete.')
} catch (error) {
  console.error(`SaaS bootstrap FAILED: ${error.message}`)
  exitCode = 1
}
process.exit(exitCode)
