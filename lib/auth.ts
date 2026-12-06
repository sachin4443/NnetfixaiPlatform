import { betterAuth } from 'better-auth'
import { masterPool } from '@/lib/db/master'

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
  // Logins live in the master database (SaaS_MasterDB), shared by every organisation.
  database: masterPool,
  user: {
    additionalFields: {
      isRootAdmin: { type: 'boolean', defaultValue: false, input: false },
      mustChangePassword: { type: 'boolean', defaultValue: false, input: false },
    },
  },
  databaseHooks: {
    user: {
      create: {
        // Public self sign-up is closed. Logins are created by the Root
        // Administrator (organisations), by an Organisation Administrator
        // (User Rights) or by the bootstrap scripts, all directly in the
        // master database. The only sign-up better-auth accepts is the very
        // first login of an empty install, for INITIAL_ADMIN_EMAIL.
        before: async (user) => {
          const result = await masterPool.query<{ hasUser: boolean }>(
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
