/**
 * Changes the administrator's login email and/or password.
 *
 *   change-admin.bat new@email.com NewPassword
 *   node scripts/change-admin.mjs --email=new@email.com --password=NewPassword [--from=old@email.com]
 *
 * The existing admin account is renamed in place (same user id), so every
 * record it owns stays attached. Its old sessions are removed, so all devices
 * sign in again. .env.local is updated too (INITIAL_ADMIN_EMAIL, ADMIN_EMAIL,
 * ADMIN_PASSWORD) so admin-only screens and later setup runs use the new login.
 * The running app reads INITIAL_ADMIN_EMAIL at start, so restart it afterwards
 * (change-admin.bat does that for the VantaCoreAI service).
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import pg from 'pg'
import { hashPassword } from 'better-auth/crypto'
import { authDatabaseUrl, loadEnv } from './_env.mjs'

const ENV_FILE = '.env.local'
const MIN_PASSWORD_LENGTH = 8

loadEnv()
const args = {}
for (const arg of process.argv.slice(2)) {
  const match = arg.match(/^--(email|password|from|name)=(.*)$/s)
  if (match) args[match[1]] = match[2]
}

const newEmail = String(args.email ?? '').trim().toLowerCase()
const password = args.password ?? ''
if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(newEmail)) {
  console.error('Give the new email: --email=name@example.com')
  process.exit(1)
}
if (password.length < MIN_PASSWORD_LENGTH) {
  console.error(`Password must be at least ${MIN_PASSWORD_LENGTH} characters (got ${password.length}).`)
  process.exit(1)
}
const fromEmail = String(args.from ?? process.env.INITIAL_ADMIN_EMAIL ?? process.env.ADMIN_EMAIL ?? '').trim().toLowerCase()

// Logins live in SaaS_MasterDB after `pnpm saas:bootstrap` (else in DATABASE_URL).
const authDb = await authDatabaseUrl(pg)
const pool = new pg.Pool({ connectionString: authDb.url })
const client = await pool.connect()
let exitCode = 0
try {
  await client.query('BEGIN')
  const { rows: users } = await client.query(authDb.master
    ? 'SELECT id, email FROM public."user" WHERE NOT "isRootAdmin" ORDER BY "createdAt"'
    : 'SELECT id, email FROM public."user" ORDER BY "createdAt"')
  let admin = fromEmail ? users.find((u) => u.email.toLowerCase() === fromEmail) : undefined
  if (!admin) admin = users.find((u) => u.email.toLowerCase() === newEmail)
  if (!admin && users.length === 1) admin = users[0]
  if (!admin) {
    throw new Error(
      `Admin account "${fromEmail || '(not set)'}" not found. Pass --from=<current admin email>. Accounts: ${users.map((u) => u.email).join(', ') || 'none'}`,
    )
  }
  const { rows: everyone } = await client.query('SELECT id, email FROM public."user"')
  const clash = everyone.find((u) => u.email.toLowerCase() === newEmail && u.id !== admin.id)
  if (clash) throw new Error(`Another account already uses ${newEmail}. Nothing changed.`)

  await client.query('UPDATE public."user" SET email = $1, "emailVerified" = true, "updatedAt" = now() WHERE id = $2', [newEmail, admin.id])
  if (args.name) await client.query('UPDATE public."user" SET name = $1 WHERE id = $2', [args.name, admin.id])

  const hashed = await hashPassword(password)
  const updated = await client.query(
    `UPDATE public."account" SET password = $1, "updatedAt" = now() WHERE "userId" = $2 AND "providerId" = 'credential'`,
    [hashed, admin.id],
  )
  if (updated.rowCount === 0) {
    await client.query(
      `INSERT INTO public."account" (id, "accountId", "providerId", "userId", password, "createdAt", "updatedAt")
       VALUES (gen_random_uuid()::text, $1, 'credential', $1, $2, now(), now())`,
      [admin.id, hashed],
    )
  }
  const sessions = await client.query('DELETE FROM public."session" WHERE "userId" = $1', [admin.id])
  await client.query('COMMIT')

  // Keep .env.local in step with the database.
  if (existsSync(ENV_FILE)) {
    let text = readFileSync(ENV_FILE, 'utf8')
    const eol = text.includes('\r\n') ? '\r\n' : '\n'
    for (const [key, value] of [['INITIAL_ADMIN_EMAIL', newEmail], ['ADMIN_EMAIL', newEmail], ['ADMIN_PASSWORD', password]]) {
      const pattern = new RegExp(`^${key}=.*?(?=\\r?$)`, 'm')
      if (pattern.test(text)) text = text.replace(pattern, () => `${key}=${value}`)
      else text += `${text.endsWith('\n') || !text ? '' : eol}${key}=${value}${eol}`
    }
    writeFileSync(ENV_FILE, text)
  }

  console.log('Admin login changed.')
  console.log(`  old email: ${admin.email}`)
  console.log(`  email:     ${newEmail}`)
  console.log(`  password:  ${password}`)
  console.log(`  signed out ${sessions.rowCount ?? 0} old session(s); .env.local updated`)
} catch (error) {
  await client.query('ROLLBACK').catch(() => {})
  console.error(`FAILED: ${error.message}`)
  exitCode = 1
} finally {
  client.release()
  await pool.end()
}
process.exit(exitCode)
