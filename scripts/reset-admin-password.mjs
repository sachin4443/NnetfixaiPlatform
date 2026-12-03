/**
 * Resets the password of this workspace's single administrator account.
 *
 * Usage:
 *   node --env-file=.env.development.local scripts/reset-admin-password.mjs
 *   node scripts/reset-admin-password.mjs --password='Choose-Your-Own-123'
 *   node scripts/reset-admin-password.mjs --email=admin@company.com --password='...'
 *
 * Without --password a strong 16-character temporary password is generated and
 * printed once. Without --email the target is INITIAL_ADMIN_EMAIL, falling back
 * to the only user row when the workspace has exactly one account.
 *
 * Effects: replaces the credential hash on the account row and deletes every
 * session for that user, so all devices must sign in again with the new password.
 */
import { existsSync, readFileSync } from 'node:fs'
import { randomInt } from 'node:crypto'
import pg from 'pg'
import { hashPassword } from 'better-auth/crypto'

const MIN_PASSWORD_LENGTH = 12
const ENV_FILE = '.env.development.local'

function loadEnvFile(path) {
  if (process.env.DATABASE_URL || !existsSync(path)) return
  for (const line of readFileSync(path, 'utf8').split('\n')) {
    const match = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/)
    if (!match) continue
    let value = match[2]
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1)
    }
    process.env[match[1]] ??= value
  }
}

function parseArgs(argv) {
  const args = {}
  for (const arg of argv) {
    const match = arg.match(/^--(email|password)=(.*)$/s)
    if (match) args[match[1]] = match[2]
  }
  return args
}

function generatePassword(length = 16) {
  // Ambiguous characters (0/O, 1/l/I) omitted so the password can be typed by hand.
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnopqrstuvwxyz23456789!@#$%-'
  let password = ''
  for (let i = 0; i < length; i += 1) password += alphabet[randomInt(alphabet.length)]
  return password
}

loadEnvFile(ENV_FILE)
const args = parseArgs(process.argv.slice(2))

const connectionString = process.env.DATABASE_URL || process.env.POSTGRES_URL
if (!connectionString) {
  console.error(`Missing DATABASE_URL. Run with: node --env-file=${ENV_FILE} scripts/reset-admin-password.mjs`)
  process.exit(1)
}

const pool = new pg.Pool({ connectionString })

try {
  const { rows: users } = await pool.query('SELECT id, email FROM public."user" ORDER BY "createdAt"')
  if (users.length === 0) {
    console.error('No accounts exist yet. Use the one-time /sign-up setup instead of this script.')
    process.exit(1)
  }

  const requestedEmail = (args.email ?? process.env.INITIAL_ADMIN_EMAIL ?? '').trim().toLowerCase()
  const target = requestedEmail
    ? users.find((user) => user.email.toLowerCase() === requestedEmail)
    : users.length === 1
      ? users[0]
      : undefined
  if (!target) {
    console.error(`No account matches "${requestedEmail || '(unspecified)'}". Pass --email=<account email>.`)
    process.exit(1)
  }

  const password = args.password ?? generatePassword()
  if (password.length < MIN_PASSWORD_LENGTH) {
    console.error(`Password must be at least ${MIN_PASSWORD_LENGTH} characters (got ${password.length}).`)
    process.exit(1)
  }

  const hashed = await hashPassword(password)
  const update = await pool.query(
    'UPDATE public."account" SET "password" = $1, "updatedAt" = now() WHERE "userId" = $2 AND "providerId" = \'credential\'',
    [hashed, target.id],
  )
  if (update.rowCount !== 1) {
    console.error(`Account row for ${target.email} has no credential login to update.`)
    process.exit(1)
  }

  const sessions = await pool.query('DELETE FROM public."session" WHERE "userId" = $1', [target.id])

  console.log('Password reset complete.')
  console.log(`  email:                ${target.email}`)
  console.log(`  new password:         ${password}`)
  console.log(`  sessions invalidated: ${sessions.rowCount ?? 0}`)
  console.log('Sign in at /sign-in with these credentials, then set your own password by re-running this script with --password.')
} finally {
  await pool.end()
}
