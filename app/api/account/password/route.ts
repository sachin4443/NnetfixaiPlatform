import { hashPassword, verifyPassword } from 'better-auth/crypto'
import { z } from 'zod'
import { auth } from '@/lib/auth'
import { masterPool, platformAudit } from '@/lib/db/master'
import { withTenant } from '@/lib/db/tenant-context'
import { json } from '@/lib/saas/root-api'

export const dynamic = 'force-dynamic'

const schema = z.object({
  currentPassword: z.string().min(1).max(128),
  newPassword: z.string().min(8, 'New password: at least 8 characters').max(128)
    .regex(/[A-Za-z]/, 'New password needs a letter').regex(/[0-9]/, 'New password needs a digit'),
})

/** Change your own password (required at first sign-in for logins given a temporary password). */
async function handlePOST(request: Request) {
  const session = await auth.api.getSession({ headers: request.headers })
  if (!session?.user) return json({ error: 'Please sign in again.' }, 401)
  const parsed = schema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return json({ error: parsed.error.issues[0]?.message ?? 'Check the passwords.' }, 400)
  if (parsed.data.currentPassword === parsed.data.newPassword) return json({ error: 'The new password must be different.' }, 400)
  const { rows: [account] } = await masterPool.query<{ id: string; password: string | null }>(
    `SELECT id, password FROM account WHERE "userId" = $1 AND "providerId" = 'credential'`, [session.user.id])
  if (!account?.password || !(await verifyPassword({ hash: account.password, password: parsed.data.currentPassword }))) {
    return json({ error: 'The current password is wrong.' }, 400)
  }
  await masterPool.query('UPDATE account SET password = $2, "updatedAt" = now() WHERE id = $1', [account.id, await hashPassword(parsed.data.newPassword)])
  await masterPool.query('UPDATE "user" SET "mustChangePassword" = false, "updatedAt" = now() WHERE id = $1', [session.user.id])
  // Other devices are signed out; this session stays.
  await masterPool.query('DELETE FROM session WHERE "userId" = $1 AND id <> $2', [session.user.id, session.session.id])
  await platformAudit({ actorUserId: session.user.id, actorEmail: session.user.email, action: 'password_changed' })
  return json({ changed: true })
}

export const POST = withTenant(handlePOST)
