import { sql } from 'drizzle-orm'
import { NextResponse } from 'next/server'
import { apiRuleFor, deniedMessage, resolveAccess, type AccessContext } from '@/lib/access-control'
import type { PermissionKey } from '@/lib/user-rights-catalog'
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

const authFailures = new WeakMap<Request, { status: number; message: string }>()

/**
 * Signed-in user for an API request, already authorized for it.
 *
 * - Returns null when the caller is not signed in, is inactive, or lacks the
 *   right this request needs (see lib/access-control.ts apiRuleFor). Routes
 *   answer with apiAuthError(request), which gives 401 or 403 with the reason.
 * - `id` is the WORKSPACE OWNER's id, so members of a workspace read and write
 *   the owner's data exactly like every module already scopes it. The signed-in
 *   user's own id is `actorId`; `email` and `name` stay the signed-in user's,
 *   so audit trails show who really acted.
 */
export async function requireApiUser(request: Request) {
  const session = await auth.api.getSession({ headers: request.headers })
  const user = session?.user ?? null
  if (!user) {
    authFailures.set(request, { status: 401, message: 'Please sign in again.' })
    return null
  }
  const access = await resolveAccess(user)
  if (!access.active) {
    authFailures.set(request, { status: 403, message: 'This account is not active. Ask your administrator.' })
    return null
  }
  let pathname = '/'
  try { pathname = new URL(request.url).pathname } catch { /* keep "/" */ }
  const rule = apiRuleFor(request.method, pathname)
  if (rule && !access.can(rule.surface, rule.action)) {
    authFailures.set(request, { status: 403, message: deniedMessage(rule) })
    return null
  }
  return { ...user, id: access.workspaceOwnerId, actorId: user.id, access }
}

/** 401 / 403 JSON for a request requireApiUser refused. */
export function apiAuthError(request: Request) {
  const failure = authFailures.get(request) ?? { status: 401, message: 'Unauthorized' }
  return NextResponse.json({ error: failure.message }, { status: failure.status, headers: { 'Cache-Control': 'no-store' } })
}

/** In-route check for actions the URL alone does not reveal. */
export function hasRight(user: { access?: AccessContext } | null, surface: string, action: PermissionKey) {
  return Boolean(user?.access?.can(surface, action))
}

export function isInitialAdmin(user: { email: string }) {
  const initialAdminEmail = process.env.INITIAL_ADMIN_EMAIL?.trim().toLowerCase()
  return Boolean(initialAdminEmail && user.email.trim().toLowerCase() === initialAdminEmail)
}

const ORG_ADMIN_ROLES = ['Super Admin', 'CEO', 'Admin', 'IT Administrator']

/** Gate for writes to shared organisation master data (companies, GST, tax documents). */
export async function canManageOrgData(user: { email: string; access?: AccessContext }): Promise<boolean> {
  if (isInitialAdmin(user)) return true
  // A user from requireApiUser has already passed the right this request needs
  // (Add / Edit / Delete on the module), granted per role or per user.
  if (user.access) return user.access.active
  const identity = await getDirectoryIdentity(user.email)
  if (!isDirectoryActive(identity)) return false
  return ORG_ADMIN_ROLES.includes(canonicalNotificationRole(identity?.role))
}
