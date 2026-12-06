import { randomBytes } from 'node:crypto'
import { hashPassword } from 'better-auth/crypto'
import type { PoolClient } from 'pg'
import { masterPool, masterTransaction } from '@/lib/db/master'

export class LoginError extends Error {
  constructor(message: string, public status = 400) { super(message) }
}

/** Active logins of an organisation against its plan's user limit (null = unlimited). */
export async function userUsage(organizationId: string, client: Pick<PoolClient, 'query'> = masterPool) {
  const { rows } = await client.query<{ used: number; limit: number | null }>(
    `SELECT (SELECT count(*)::int FROM organization_members m WHERE m.organization_id = o.id AND m.status = 'Active') AS used,
            p.max_users AS "limit"
     FROM organizations o LEFT JOIN subscription_plans p ON p.id = o.plan_id WHERE o.id = $1`,
    [organizationId],
  )
  return rows[0] ?? { used: 0, limit: null }
}

/**
 * Creates the login of a person in an organisation, or resets its password,
 * in the master database. A login belongs to one organisation only; the Root
 * Administrator's login cannot be attached to an organisation. Signs the person
 * out everywhere. The password is hashed and never logged.
 */
export async function upsertOrganizationLogin(input: {
  organizationId: string
  email: string
  name: string
  password: string
  role?: string
  isOwner?: boolean
  mustChangePassword?: boolean
}): Promise<{ userId: string; created: boolean }> {
  const email = input.email.trim().toLowerCase()
  const hashed = await hashPassword(input.password)
  return masterTransaction(async (client) => {
    const { rows: [existing] } = await client.query<{ id: string; isRootAdmin: boolean }>(
      'SELECT id, "isRootAdmin" FROM "user" WHERE lower(email) = $1 FOR UPDATE', [email])
    if (existing?.isRootAdmin) throw new LoginError('This email is the Root Administrator login and cannot join an organisation.', 409)
    if (existing) {
      const { rows: other } = await client.query('SELECT 1 FROM organization_members WHERE user_id = $1 AND organization_id <> $2', [existing.id, input.organizationId])
      if (other.length) throw new LoginError('This email already has a login in another organisation. Use a different email.', 409)
    }
    const { rows: [membership] } = existing
      ? await client.query<{ status: string }>('SELECT status FROM organization_members WHERE user_id = $1 AND organization_id = $2', [existing.id, input.organizationId])
      : { rows: [] as Array<{ status: string }> }
    if (!membership || membership.status !== 'Active') {
      const usage = await userUsage(input.organizationId, client)
      if (usage.limit !== null && usage.used >= usage.limit) {
        throw new LoginError(`The subscription allows ${usage.limit} active users and all are in use. Ask the platform administrator to upgrade the plan.`, 402)
      }
    }
    const userId = existing?.id ?? randomBytes(24).toString('base64url')
    if (!existing) {
      await client.query(
        `INSERT INTO "user" (id, name, email, "emailVerified", "mustChangePassword", "createdAt", "updatedAt") VALUES ($1, $2, $3, true, $4, now(), now())`,
        [userId, input.name.trim() || email, email, Boolean(input.mustChangePassword)])
    } else {
      await client.query('UPDATE "user" SET "mustChangePassword" = $2, "updatedAt" = now() WHERE id = $1', [userId, Boolean(input.mustChangePassword)])
    }
    const updated = await client.query(`UPDATE account SET password = $2, "updatedAt" = now() WHERE "userId" = $1 AND "providerId" = 'credential'`, [userId, hashed])
    if (!updated.rowCount) {
      await client.query(
        `INSERT INTO account (id, "accountId", "providerId", "userId", password, "createdAt", "updatedAt") VALUES ($1, $2, 'credential', $2, $3, now(), now())`,
        [randomBytes(24).toString('base64url'), userId, hashed])
    }
    await client.query('DELETE FROM session WHERE "userId" = $1', [userId])
    await client.query(
      `INSERT INTO organization_members (organization_id, user_id, is_owner, role, status) VALUES ($1, $2, $3, $4, 'Active')
       ON CONFLICT (organization_id, user_id) DO UPDATE SET status = 'Active', role = EXCLUDED.role, is_owner = organization_members.is_owner OR EXCLUDED.is_owner`,
      [input.organizationId, userId, Boolean(input.isOwner), input.role ?? (input.isOwner ? 'Organisation Administrator' : 'Member')])
    return { userId, created: !existing }
  })
}

/** Suspends / activates a person's login in an organisation; anything but Active signs them out. */
export async function setOrganizationLoginStatus(organizationId: string, email: string, status: 'Active' | 'Suspended' | 'Pending') {
  return masterTransaction(async (client) => {
    const { rows: [member] } = await client.query<{ userId: string; isOwner: boolean; status: string }>(
      `SELECT m.user_id AS "userId", m.is_owner AS "isOwner", m.status FROM organization_members m JOIN "user" u ON u.id = m.user_id
       WHERE m.organization_id = $1 AND lower(u.email) = $2`, [organizationId, email.trim().toLowerCase()])
    if (!member) return false
    if (member.isOwner && status !== 'Active') throw new LoginError('The Organisation Administrator cannot be suspended here.', 409)
    if (status === 'Active' && member.status !== 'Active') {
      const usage = await userUsage(organizationId, client)
      if (usage.limit !== null && usage.used >= usage.limit) throw new LoginError(`The subscription allows ${usage.limit} active users and all are in use.`, 402)
    }
    await client.query('UPDATE organization_members SET status = $3 WHERE organization_id = $1 AND user_id = $2', [organizationId, member.userId, status])
    if (status !== 'Active') await client.query('DELETE FROM session WHERE "userId" = $1', [member.userId])
    return true
  })
}

export async function masterUserNames(ids: string[]): Promise<Map<string, { name: string; email: string }>> {
  if (!ids.length) return new Map()
  const { rows } = await masterPool.query<{ id: string; name: string; email: string }>('SELECT id, name, email FROM "user" WHERE id = ANY($1)', [ids])
  return new Map(rows.map((row) => [row.id, { name: row.name, email: row.email }]))
}
