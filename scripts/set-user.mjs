/**
 * Creates or updates an extra login (e.g. the Administrator account) and adds
 * it to the super administrator's user-rights directory as Active.
 *
 *   node scripts/set-user.mjs --email=user@example.com --password=Secret123 [--role=Administrator] [--name="Administrator"]
 *
 * - Account does not exist: it is created with this password.
 * - Account exists: its password is replaced (and old sessions signed out).
 *   With --if-missing an existing account is left unchanged.
 * - The directory row (owner = super admin from INITIAL_ADMIN_EMAIL) is
 *   created or set to the given role with status Active.
 * The super administrator itself is changed with change-admin.bat instead.
 */
import { randomBytes } from 'node:crypto'
import pg from 'pg'
import { hashPassword } from 'better-auth/crypto'
import { loadEnv, requireDatabaseUrl } from './_env.mjs'

loadEnv()
const args = { role: 'Administrator' }
for (const arg of process.argv.slice(2)) {
  const match = arg.match(/^--(email|password|role|name|title|department|company)=(.*)$/s)
  if (match) args[match[1]] = match[2]
}
const ifMissing = process.argv.includes('--if-missing')
const email = String(args.email ?? '').trim().toLowerCase()
const password = args.password ?? ''
const role = args.role.trim()
const name = (args.name ?? role).trim()
if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
  console.error('Give the email: --email=name@example.com')
  process.exit(1)
}
if (password.length < 8) {
  console.error(`Password must be at least 8 characters (got ${password.length}).`)
  process.exit(1)
}
const superEmail = String(process.env.INITIAL_ADMIN_EMAIL ?? '').trim().toLowerCase()
if (!superEmail) {
  console.error('INITIAL_ADMIN_EMAIL is not set in .env.local.')
  process.exit(1)
}
if (email === superEmail) {
  console.error(`${email} is the super administrator; change it with change-admin.bat.`)
  process.exit(1)
}

const pool = new pg.Pool({ connectionString: requireDatabaseUrl() })
const client = await pool.connect()
let exitCode = 0
try {
  await client.query('BEGIN')
  const { rows: [owner] } = await client.query('SELECT id FROM public."user" WHERE lower(email) = $1', [superEmail])
  if (!owner) throw new Error(`Super administrator ${superEmail} not found. Run change-admin.bat first.`)

  let { rows: [user] } = await client.query('SELECT id FROM public."user" WHERE lower(email) = $1', [email])
  let action = 'password updated'
  let skipPassword = false
  if (!user) {
    user = { id: randomBytes(24).toString('base64url') }
    await client.query(
      'INSERT INTO public."user" (id, name, email, "emailVerified", "createdAt", "updatedAt") VALUES ($1, $2, $3, true, now(), now())',
      [user.id, name, email],
    )
    action = 'created'
  } else if (ifMissing) {
    skipPassword = true
    action = 'already exists - password left unchanged'
  } else {
    await client.query('UPDATE public."user" SET name = $1, "emailVerified" = true, "updatedAt" = now() WHERE id = $2', [name, user.id])
  }

  let sessions = 0
  if (!skipPassword) {
    const hashed = await hashPassword(password)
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
    sessions = (await client.query('DELETE FROM public."session" WHERE "userId" = $1', [user.id])).rowCount ?? 0
  }

  // Directory entry under the super admin: role + Active, so the login is allowed in.
  await client.query(
    `INSERT INTO public.user_rights_directory_users ("userId", name, email, title, department, company, role, status, "lastSeen")
     VALUES ($1, $2, $3, $4, $5, $6, $7, 'Active', 'Login created by administrator')
     ON CONFLICT ("userId", email) DO UPDATE SET role = EXCLUDED.role, status = 'Active', "updatedAt" = now()`,
    [owner.id, name, email, args.title ?? role, args.department ?? 'Administration', args.company ?? 'MARG Group', role],
  )
  // Any other directory rows for this email must not block the login.
  await client.query(
    `UPDATE public.user_rights_directory_users SET role = $2, status = 'Active', "updatedAt" = now() WHERE lower(email) = $1`,
    [email, role],
  )
  await client.query('COMMIT')

  console.log(`Login ${action}.`)
  console.log(`  email:    ${email}`)
  if (!skipPassword) console.log(`  password: ${password}`)
  console.log(`  role:     ${role} (Active)`)
  if (sessions) console.log(`  signed out ${sessions} old session(s)`)
} catch (error) {
  await client.query('ROLLBACK').catch(() => {})
  console.error(`FAILED: ${error.message}`)
  exitCode = 1
} finally {
  client.release()
  await pool.end()
}
process.exit(exitCode)
