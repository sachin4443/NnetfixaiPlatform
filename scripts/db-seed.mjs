/**
 * Seeds the administrator login.
 *
 *   pnpm db:seed
 *
 * Defaults: ssharma7650@gmail.com / Admin@123 (override with ADMIN_EMAIL,
 * ADMIN_PASSWORD, ADMIN_NAME in .env.local or on the command line).
 *
 * Idempotent: if the admin already exists its password is reset to the seed
 * password and its old sessions are removed. With --if-missing an existing
 * admin is left untouched (used by the Windows deploy script).
 *
 * Data restored from Neon belongs to the old account's user id. To keep that
 * data, run once with --adopt-existing: when the database holds exactly one
 * other account, that account is renamed to the seed email and given the seed
 * password, so all its records stay attached.
 */
import { randomBytes } from 'node:crypto'
import pg from 'pg'
import { hashPassword } from 'better-auth/crypto'
import { loadEnv, requireDatabaseUrl } from './_env.mjs'

loadEnv()
const email = (process.env.ADMIN_EMAIL || process.env.INITIAL_ADMIN_EMAIL || 'ssharma7650@gmail.com').trim().toLowerCase()
const password = process.env.ADMIN_PASSWORD || 'Admin@123'
const name = process.env.ADMIN_NAME || 'Administrator'
const adoptExisting = process.argv.includes('--adopt-existing')
// --if-missing: only create the admin when it does not exist; never reset an existing password.
const ifMissing = process.argv.includes('--if-missing')

if (process.env.INITIAL_ADMIN_EMAIL && process.env.INITIAL_ADMIN_EMAIL.trim().toLowerCase() !== email) {
  console.warn(`Warning: INITIAL_ADMIN_EMAIL (${process.env.INITIAL_ADMIN_EMAIL}) differs from the seeded admin (${email}).`)
  console.warn('Admin-only screens check INITIAL_ADMIN_EMAIL, so set both to the same address.')
}

const pool = new pg.Pool({ connectionString: requireDatabaseUrl() })
const client = await pool.connect()
try {
  const { rows: tables } = await client.query(`SELECT to_regclass('public."user"') AS t`)
  if (!tables[0].t) {
    console.error('Auth tables are missing. Run "pnpm db:migrate" first.')
    process.exit(1)
  }

  const hashed = await hashPassword(password)
  await client.query('BEGIN')

  let { rows: [user] } = await client.query('SELECT id, email FROM public."user" WHERE lower(email) = $1', [email])
  let action = 'updated'

  if (user && ifMissing) {
    await client.query('ROLLBACK')
    console.log(`Admin account ${email} already exists - left unchanged.`)
    process.exit(0)
  }

  if (!user && adoptExisting) {
    const { rows: others } = await client.query('SELECT id, email FROM public."user" ORDER BY "createdAt"')
    if (others.length === 1) {
      user = others[0]
      await client.query('UPDATE public."user" SET email = $1, "emailVerified" = true, "updatedAt" = now() WHERE id = $2', [email, user.id])
      action = `adopted existing account ${others[0].email}`
    } else if (others.length > 1) {
      console.error(`--adopt-existing needs exactly one existing account, found ${others.length}. Nothing changed.`)
      await client.query('ROLLBACK')
      process.exit(1)
    }
  }

  if (!user) {
    const id = randomBytes(24).toString('base64url')
    await client.query(
      'INSERT INTO public."user" (id, name, email, "emailVerified", "createdAt", "updatedAt") VALUES ($1, $2, $3, true, now(), now())',
      [id, name, email],
    )
    user = { id, email }
    action = 'created'
  }

  const updated = await client.query(
    `UPDATE public."account" SET password = $1, "updatedAt" = now() WHERE "userId" = $2 AND "providerId" = 'credential'`,
    [hashed, user.id],
  )
  if (updated.rowCount === 0) {
    await client.query(
      `INSERT INTO public."account" (id, "accountId", "providerId", "userId", password, "createdAt", "updatedAt")
       VALUES ($1, $2, 'credential', $2, $3, now(), now())`,
      [randomBytes(24).toString('base64url'), user.id, hashed],
    )
  }
  await client.query('DELETE FROM public."session" WHERE "userId" = $1', [user.id])
  await client.query('COMMIT')

  console.log(`Admin account ${action}.`)
  console.log(`  email:    ${email}`)
  console.log(`  password: ${password}`)
} catch (error) {
  await client.query('ROLLBACK').catch(() => {})
  throw error
} finally {
  client.release()
  await pool.end()
}
