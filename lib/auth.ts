import { betterAuth } from 'better-auth'
import { pool } from '@/lib/db/index'

const appBaseUrl = (process.env.BETTER_AUTH_URL || process.env.APP_URL || 'http://localhost:3000').replace(/\/+$/, '')

/** BETTER_AUTH_URL plus any extra origins in TRUSTED_ORIGINS (comma-separated). */
function trustedOrigins(): string[] {
  const extra = (process.env.TRUSTED_ORIGINS ?? '')
    .split(',')
    .map((origin) => origin.trim().replace(/\/+$/, ''))
    .filter(Boolean)
  const local = process.env.NODE_ENV === 'production' ? [] : ['http://localhost:3000', 'http://127.0.0.1:3000']
  return Array.from(new Set([appBaseUrl, ...extra, ...local]))
}

export const auth = betterAuth({
  database: pool,
  databaseHooks: {
    user: {
      create: {
        // Authoritative first-user gate: runs inside the same better-auth code
        // path that creates the user, so no URL-matching quirk in the route
        // handler can bypass it. Registration is possible only while the user
        // table is empty and only for INITIAL_ADMIN_EMAIL; the unique email
        // index collapses concurrent bootstrap attempts to a single success.
        before: async (user) => {
          const result = await pool.query<{ hasUser: boolean }>(
            'SELECT EXISTS (SELECT 1 FROM public."user" LIMIT 1) AS "hasUser"',
          )
          const initialAdminEmail = process.env.INITIAL_ADMIN_EMAIL?.trim().toLowerCase()
          const submittedEmail = String(user.email ?? '').trim().toLowerCase()
          if (result.rows[0]?.hasUser || !initialAdminEmail || submittedEmail !== initialAdminEmail) {
            return false
          }
        },
      },
    },
  },
  // Self-hosted: the public URL of this app, e.g. http://localhost:3000 or
  // https://netfix.yourcompany.com. Cookies are marked Secure only on https.
  baseURL: appBaseUrl,
  emailAndPassword: {
    enabled: true,
    autoSignIn: true,
    minPasswordLength: 8,
  },
  trustedOrigins: trustedOrigins(),
  session: {
    expiresIn: 60 * 60 * 24 * 7,
    updateAge: 60 * 60 * 24,
  },
})
