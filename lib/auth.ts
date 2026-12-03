import { betterAuth } from 'better-auth'
import { pool } from '@/lib/db/index'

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
  baseURL:
    process.env.BETTER_AUTH_URL ??
    (process.env.VERCEL_PROJECT_PRODUCTION_URL
      ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
      : process.env.VERCEL_URL
        ? `https://${process.env.VERCEL_URL}`
        : process.env.V0_RUNTIME_URL),
  emailAndPassword: {
    enabled: true,
    autoSignIn: true,
  },
  trustedOrigins: [
    ...(process.env.NODE_ENV === 'development'
      ? [
          'http://localhost:3000',
          ...(process.env.V0_RUNTIME_URL ? [process.env.V0_RUNTIME_URL] : []),
          ...(process.env.V0_DEV_APP_URL ? [process.env.V0_DEV_APP_URL] : []),
          ...(process.env.V0_BUILD_URL ? [process.env.V0_BUILD_URL] : []),
          ...(process.env.V0_SANDBOX_URL ? [process.env.V0_SANDBOX_URL] : []),
        ]
      : []),
    ...(process.env.NODE_ENV === 'production'
      ? [
          ...(process.env.VERCEL_URL ? [`https://${process.env.VERCEL_URL}`] : []),
          ...(process.env.VERCEL_PROJECT_PRODUCTION_URL
            ? [`https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`]
            : []),
        ]
      : []),
  ],
  session: {
    expiresIn: 60 * 60 * 24 * 7,
    updateAge: 60 * 60 * 24,
  },
  ...(process.env.NODE_ENV === 'development'
    ? {
        advanced: {
          defaultCookieAttributes: {
            sameSite: 'none' as const,
            secure: true,
          },
        },
      }
    : {}),
})
