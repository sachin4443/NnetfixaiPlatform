import { masterPool } from '@/lib/db/master'
import { currentTenant, type TenantHolder } from '@/lib/db/tenant-context'

/**
 * Which organisation a signed-in user works in.
 *
 * - An ordinary user belongs to one organisation (organization_members). Its
 *   database, owner and status come from the master registry.
 * - The Root Administrator belongs to none. They work in the Root console, and
 *   enter an organisation only through a support session (reason required,
 *   time-boxed, audited), which the httpOnly cookie nx_ctx points to.
 */

export const SUPPORT_COOKIE = 'nx_ctx'

export type MasterUser = { id: string; email: string; name: string; isRootAdmin: boolean; mustChangePassword: boolean }

export type OrganizationSummary = {
  id: string
  orgNumber: number
  code: string
  name: string
  status: string
  provisioningStatus: string
  databaseName: string
  planCode: string | null
  planName: string | null
  isFree: boolean
  subscriptionExpiry: string | null
  maxUsers: number | null
  maxCompanies: number | null
  storageMb: number | null
  ownerUserId: string | null
  ownerEmail: string | null
}

export type TenantResolution =
  | { kind: 'root'; user: MasterUser }
  | { kind: 'organization'; user: MasterUser; organization: OrganizationSummary; memberRole: string; isOwner: boolean; supportSessionId: string | null }
  | { kind: 'blocked'; user: MasterUser; status: number; message: string; organization?: OrganizationSummary }

const ORG_SELECT = `
  SELECT o.id, o.org_number AS "orgNumber", o.code, o.name, o.status, o.provisioning_status AS "provisioningStatus",
         o.database_name AS "databaseName", p.code AS "planCode", p.name AS "planName", COALESCE(p.is_free, false) AS "isFree",
         to_char(o.subscription_expiry, 'YYYY-MM-DD') AS "subscriptionExpiry",
         p.max_users AS "maxUsers", p.max_companies AS "maxCompanies", p.storage_mb AS "storageMb",
         owner.user_id AS "ownerUserId", ou.email AS "ownerEmail"
  FROM organizations o
  LEFT JOIN subscription_plans p ON p.id = o.plan_id
  LEFT JOIN organization_members owner ON owner.organization_id = o.id AND owner.is_owner
  LEFT JOIN "user" ou ON ou.id = owner.user_id`

export async function getOrganization(id: string): Promise<OrganizationSummary | null> {
  const { rows } = await masterPool.query<OrganizationSummary>(`${ORG_SELECT} WHERE o.id = $1`, [id])
  return rows[0] ?? null
}

export async function getMasterUser(userId: string): Promise<MasterUser | null> {
  const { rows } = await masterPool.query<MasterUser>(
    'SELECT id, email, name, "isRootAdmin", "mustChangePassword" FROM "user" WHERE id = $1',
    [userId],
  )
  return rows[0] ?? null
}

export function readCookie(headers: Headers, name: string): string | null {
  const raw = headers.get('cookie') ?? ''
  for (const part of raw.split(';')) {
    const [key, ...rest] = part.trim().split('=')
    if (key === name) return decodeURIComponent(rest.join('='))
  }
  return null
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** Why an organisation cannot be used right now, or null when it can. */
export function organizationBlock(organization: OrganizationSummary): string | null {
  if (organization.provisioningStatus !== 'Ready') return `Organisation ${organization.name} is still being set up (${organization.provisioningStatus}).`
  if (organization.status === 'Pending activation') return `Organisation ${organization.name} is waiting for activation by the platform administrator.`
  if (organization.status !== 'Active') return `Organisation ${organization.name} is ${organization.status.toLowerCase()}. Contact the platform administrator.`
  if (!organization.isFree && organization.subscriptionExpiry && organization.subscriptionExpiry < new Date().toISOString().slice(0, 10)) {
    return `The subscription of ${organization.name} expired on ${organization.subscriptionExpiry}. Contact the platform administrator to renew.`
  }
  return null
}

export async function resolveTenant(userId: string, headers: Headers): Promise<TenantResolution | null> {
  const user = await getMasterUser(userId)
  if (!user) return null

  if (user.isRootAdmin) {
    const sessionId = readCookie(headers, SUPPORT_COOKIE)
    if (sessionId && UUID.test(sessionId)) {
      const { rows } = await masterPool.query<{ organizationId: string }>(
        `SELECT organization_id AS "organizationId" FROM support_sessions
         WHERE id = $1 AND root_user_id = $2 AND ended_at IS NULL AND expires_at > now()`,
        [sessionId, user.id],
      )
      const organization = rows[0] ? await getOrganization(rows[0].organizationId) : null
      // Root support may enter any organisation that is set up, whatever its status, to help it.
      if (organization && organization.provisioningStatus === 'Ready') {
        return { kind: 'organization', user, organization, memberRole: 'Root support', isOwner: true, supportSessionId: sessionId }
      }
    }
    return { kind: 'root', user }
  }

  const { rows } = await masterPool.query<{ organizationId: string; role: string; isOwner: boolean; status: string }>(
    `SELECT m.organization_id AS "organizationId", m.role, m.is_owner AS "isOwner", m.status
     FROM organization_members m JOIN organizations o ON o.id = m.organization_id
     WHERE m.user_id = $1 ORDER BY m.is_owner DESC, (o.status = 'Active') DESC, m.created_at LIMIT 1`,
    [user.id],
  )
  const membership = rows[0]
  if (!membership) return { kind: 'blocked', user, status: 403, message: 'This login is not linked to any organisation. Contact your administrator.' }
  const organization = await getOrganization(membership.organizationId)
  if (!organization) return { kind: 'blocked', user, status: 403, message: 'Organisation not found.' }
  if (membership.status !== 'Active') return { kind: 'blocked', user, organization, status: 403, message: 'This account is not active. Ask your administrator.' }
  const block = organizationBlock(organization)
  if (block) return { kind: 'blocked', user, organization, status: 403, message: block }
  return { kind: 'organization', user, organization, memberRole: membership.role, isOwner: membership.isOwner, supportSessionId: null }
}

/** Points the current request's db / pool at the organisation. */
export function enterOrganization(organization: OrganizationSummary, rootSupport: boolean) {
  const holder = currentTenant()
  if (!holder) throw new Error('Route handler is not wrapped with withTenant(); refusing to guess the organisation database.')
  Object.assign(holder, {
    organizationId: organization.id,
    organizationName: organization.name,
    databaseName: organization.databaseName,
    ownerUserId: organization.ownerUserId,
    ownerEmail: organization.ownerEmail,
    rootSupport,
  } satisfies TenantHolder)
}
