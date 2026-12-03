import { sql } from 'drizzle-orm'
import { auth } from '@/lib/auth'
import { db } from '@/lib/db/index'
import { userRightsDirectoryUsers } from '@/lib/db/schema'
import { canonicalNotificationRole } from '@/lib/email-intelligence/constants'

export type DirectoryIdentity = {
  role: string
  status: string
  department: string
  company: string
}

/**
 * Directory rows are keyed by the email they belong to. The stored userId is
 * the admin who created the row, so matching on the caller's id would either
 * miss their entry or hand them a stranger's role.
 */
export async function getDirectoryIdentity(email: string): Promise<DirectoryIdentity | null> {
  const rows = await db
    .select({
      role: userRightsDirectoryUsers.role,
      status: userRightsDirectoryUsers.status,
      department: userRightsDirectoryUsers.department,
      company: userRightsDirectoryUsers.company,
    })
    .from(userRightsDirectoryUsers)
    .where(sql`lower(${userRightsDirectoryUsers.email}) = ${email.trim().toLowerCase()}`)
    .limit(1)
  return rows[0] ?? null
}

/** A missing row is allowed (least privilege applies); a non-Active row is not. */
export function isDirectoryActive(identity: DirectoryIdentity | null): boolean {
  if (!identity) return true
  return (identity.status ?? 'Active').trim().toLowerCase() === 'active'
}

export async function requireApiUser(request: Request) {
  const session = await auth.api.getSession({ headers: request.headers })
  const user = session?.user ?? null
  if (!user) return null
  // The bootstrap admin is never locked out by directory state.
  if (isInitialAdmin(user)) return user
  const identity = await getDirectoryIdentity(user.email)
  if (!isDirectoryActive(identity)) return null
  return user
}

export function isInitialAdmin(user: { email: string }) {
  const initialAdminEmail = process.env.INITIAL_ADMIN_EMAIL?.trim().toLowerCase()
  return Boolean(initialAdminEmail && user.email.trim().toLowerCase() === initialAdminEmail)
}

const ORG_ADMIN_ROLES = ['Super Admin', 'CEO', 'Admin', 'IT Administrator']

/** Gate for writes to shared organisation master data (companies, GST, tax documents). */
export async function canManageOrgData(user: { email: string }): Promise<boolean> {
  if (isInitialAdmin(user)) return true
  const identity = await getDirectoryIdentity(user.email)
  if (!isDirectoryActive(identity)) return false
  return ORG_ADMIN_ROLES.includes(canonicalNotificationRole(identity?.role))
}
