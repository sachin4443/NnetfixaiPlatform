import { headers } from 'next/headers'
import { NextResponse } from 'next/server'
import { and, eq, sql } from 'drizzle-orm'
import { db } from '@/lib/db/index'
import { user, userRightsDirectoryUsers, userRightsGrants, userRightsRoles } from '@/lib/db/schema'
import { auth } from '@/lib/auth'
import { isInitialAdmin } from '@/lib/require-api-user'
import { ROLE_CATEGORY_ACCESS, canonicalNotificationRole } from './constants'
import { accessibleCategories } from './rag-index'

/** Surface name as it appears in the user-rights access catalog. */
const EMAIL_INTELLIGENCE_SURFACE = 'Email intelligence'

export type ApiActor = {
  id: string
  email: string
  name: string
  role: string
  department: string
  allowedCategories: string[] | '*'
}

export type ApiContext = { ok: true; actor: ApiActor } | { ok: false; response: NextResponse }

/**
 * Resolves the signed-in user plus their directory role. The role drives the
 * category allowlist, so every read path in this module is permission-scoped
 * from the same single source rather than each route re-implementing it.
 */
export async function requireActor(): Promise<ApiContext> {
  const session = await auth.api.getSession({ headers: await headers() })
  if (!session?.user?.id) {
    return { ok: false, response: NextResponse.json({ error: 'Authentication required.' }, { status: 401 }) }
  }
  const [row] = await db.select({
    id: user.id, email: user.email, name: user.name,
  }).from(user).where(eq(user.id, session.user.id)).limit(1)
  if (!row) {
    return { ok: false, response: NextResponse.json({ error: 'User record not found.' }, { status: 401 }) }
  }
  // Directory rows are keyed by the email they belong to. The stored userId is
  // the admin who created the row, so matching on it would give every user the
  // creator's role and let the admin inherit a stranger's identity.
  const [directory] = await db.select({
    role: userRightsDirectoryUsers.role,
    department: userRightsDirectoryUsers.department,
    status: userRightsDirectoryUsers.status,
  }).from(userRightsDirectoryUsers)
    .where(sql`lower(${userRightsDirectoryUsers.email}) = ${row.email.trim().toLowerCase()}`)
    .limit(1)

  // The bootstrap admin (INITIAL_ADMIN_EMAIL) always retains access so a
  // misconfigured directory can never lock the organisation out.
  const bootstrapAdmin = isInitialAdmin(row)

  // Any non-Active directory status (Pending, Suspended, Disabled, ...) locks
  // the user out instead of silently keeping their role.
  if (!bootstrapAdmin && directory && (directory.status ?? 'Active').trim().toLowerCase() !== 'active') {
    return { ok: false, response: NextResponse.json({ error: 'This directory account is not active.' }, { status: 403 }) }
  }

  const role = bootstrapAdmin ? 'Super Admin' : canonicalNotificationRole(directory?.role)

  // Enforce an explicit Deny grant on the Email Intelligence surface for the
  // user's assigned role, so user-rights decisions are not merely advisory.
  if (!bootstrapAdmin && directory?.role) {
    const [deniedGrant] = await db.select({ decision: userRightsGrants.decision })
      .from(userRightsGrants)
      .innerJoin(userRightsRoles, eq(userRightsGrants.roleId, userRightsRoles.id))
      .where(and(
        sql`lower(${userRightsRoles.name}) = ${directory.role.trim().toLowerCase()}`,
        eq(userRightsGrants.accessSurface, EMAIL_INTELLIGENCE_SURFACE),
        eq(userRightsGrants.permission, 'view'),
        eq(userRightsGrants.decision, 'Deny'),
      ))
      .limit(1)
    if (deniedGrant) {
      return { ok: false, response: NextResponse.json({ error: 'Your role has been denied access to Email Intelligence.' }, { status: 403 }) }
    }
  }

  return {
    ok: true,
    actor: {
      id: row.id,
      email: row.email,
      name: row.name ?? row.email,
      role,
      department: directory?.department ?? '',
      allowedCategories: accessibleCategories(role),
    },
  }
}

/** Roles permitted to change Email Intelligence configuration. */
const CONFIG_ROLES = ['Super Admin', 'CEO', 'Admin', 'IT Administrator']
const SECURITY_ROLES = ['Super Admin', 'Admin', 'IT Administrator']

export function canConfigure(actor: ApiActor): boolean {
  return CONFIG_ROLES.includes(canonicalNotificationRole(actor.role))
}

export function canManageSecurity(actor: ApiActor): boolean {
  return SECURITY_ROLES.includes(canonicalNotificationRole(actor.role))
}

export function forbidden(message = 'Your role does not permit this action.'): NextResponse {
  return NextResponse.json({ error: message }, { status: 403 })
}

export function badRequest(message: string): NextResponse {
  return NextResponse.json({ error: message }, { status: 400 })
}

export function notFound(message = 'Not found.'): NextResponse {
  return NextResponse.json({ error: message }, { status: 404 })
}

export function serverError(message: string, error: unknown): NextResponse {
  console.error(`[v0] ${message}`, error instanceof Error ? error.message : error)
  return NextResponse.json({ error: message }, { status: 500 })
}

export function json<T>(data: T, init?: ResponseInit): NextResponse<T> {
  return NextResponse.json(data, init)
}

/** Parses a JSON body, returning null when it is missing or malformed. */
export async function readJson<T = Record<string, unknown>>(request: Request): Promise<T | null> {
  try {
    return (await request.json()) as T
  } catch {
    return null
  }
}

export function parseBoolean(value: string | null, fallback = false): boolean {
  if (value === null) return fallback
  return value === 'true' || value === '1'
}

export function parseInteger(value: string | null, fallback: number, max: number): number {
  const parsed = Number(value)
  if (!Number.isFinite(parsed)) return fallback
  return Math.min(Math.max(Math.trunc(parsed), 1), max)
}

export function parseDate(value: string | null): Date | null {
  if (!value) return null
  const parsed = new Date(value)
  return Number.isNaN(parsed.getTime()) ? null : parsed
}

export { ROLE_CATEGORY_ACCESS }
