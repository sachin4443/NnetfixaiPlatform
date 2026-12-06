import { and, eq, sql } from 'drizzle-orm'
import { db } from '@/lib/db/index'
import { userRightsDirectoryUsers, userRightsGrants, userRightsMemberGrants, userRightsRoles } from '@/lib/db/schema'
import { currentTenant } from '@/lib/db/tenant-context'
import { accessCatalog, actionFromKey, decisionAllows, defaultPermissionFor, permissionKeys, type PermissionKey } from '@/lib/user-rights-catalog'

/**
 * Who may do what.
 *
 * A workspace belongs to its owner (the super administrator). Users the owner
 * adds in User Rights are members of that workspace: they work on the owner's
 * data, limited by their role's rights and by any per-user Allow / Deny the
 * owner set for them. Every protected API checks this on the server; hiding a
 * button in the UI is only a convenience on top.
 */

export type AccessUser = { id: string; email: string; name?: string | null }

export type AccessContext = {
  /** The signed-in user. */
  actorId: string
  actorEmail: string
  /** Owner of the workspace whose data this user works on. */
  workspaceOwnerId: string
  isWorkspaceOwner: boolean
  role: string | null
  /** Inactive directory accounts get no access at all. */
  active: boolean
  can: (surface: string, action: PermissionKey) => boolean
  /** surface -> allowed action keys, for the UI. */
  permissions: () => Record<string, PermissionKey[]>
}

function isInitialAdminEmail(email: string) {
  const initial = process.env.INITIAL_ADMIN_EMAIL?.trim().toLowerCase()
  return Boolean(initial && email.trim().toLowerCase() === initial)
}

export async function resolveAccess(user: AccessUser): Promise<AccessContext> {
  const email = user.email.trim().toLowerCase()
  const full = (ownerId: string): AccessContext => ({
    actorId: user.id,
    actorEmail: email,
    workspaceOwnerId: ownerId,
    isWorkspaceOwner: true,
    role: null,
    active: true,
    can: () => true,
    permissions: () => Object.fromEntries(accessCatalog.map((entry) => [entry.name, [...permissionKeys]])),
  })
  const tenant = currentTenant()
  const tenantOwner = tenant?.organizationId ? tenant.ownerUserId : null
  if (tenant?.organizationId) {
    // Inside an organisation: its Organisation Administrator (owner) and the
    // Root Administrator in a support session have every right; everyone else
    // is a member of the owner's workspace.
    if (!tenantOwner) return { ...full(user.id), active: false, can: () => false, permissions: () => ({}) }
    if (tenant.rootSupport || user.id === tenantOwner) return full(tenantOwner)
  } else if (isInitialAdminEmail(email)) {
    return full(user.id)
  }

  // Membership: the directory row an owner created for this email. Prefer an
  // Active row when the email was added by more than one owner.
  const rows = await db
    .select({ ownerId: userRightsDirectoryUsers.userId, role: userRightsDirectoryUsers.role, status: userRightsDirectoryUsers.status })
    .from(userRightsDirectoryUsers)
    .where(tenantOwner
      ? sql`lower(${userRightsDirectoryUsers.email}) = ${email} AND ${userRightsDirectoryUsers.userId} = ${tenantOwner}`
      : sql`lower(${userRightsDirectoryUsers.email}) = ${email} AND ${userRightsDirectoryUsers.userId} <> ${user.id}`)
    .orderBy(sql`(lower(${userRightsDirectoryUsers.status}) = 'active') DESC`, userRightsDirectoryUsers.createdAt)
  const membership = rows[0]
  if (!membership) {
    // In an organisation every login except the owner needs a User Rights entry.
    if (tenantOwner) return { ...full(user.id), workspaceOwnerId: tenantOwner, isWorkspaceOwner: false, active: false, can: () => false, permissions: () => ({}) }
    // Outside one (scripts, single-database installs): a stand-alone account that owns its own data.
    return full(user.id)
  }

  const active = (membership.status ?? '').trim().toLowerCase() === 'active'
  const decisions = new Map<string, boolean>()
  if (active) {
    const roleGrants = await db
      .select({ surface: userRightsGrants.accessSurface, permission: userRightsGrants.permission, decision: userRightsGrants.decision })
      .from(userRightsGrants)
      .innerJoin(userRightsRoles, eq(userRightsGrants.roleId, userRightsRoles.id))
      .where(and(
        eq(userRightsGrants.userId, membership.ownerId),
        eq(userRightsRoles.userId, membership.ownerId),
        sql`lower(${userRightsRoles.name}) = ${membership.role.trim().toLowerCase()}`,
      ))
    for (const grant of roleGrants) decisions.set(`${grant.surface}\u0000${grant.permission}`, decisionAllows(grant.decision))
    const overrides = await db
      .select({ surface: userRightsMemberGrants.accessSurface, permission: userRightsMemberGrants.permission, decision: userRightsMemberGrants.decision })
      .from(userRightsMemberGrants)
      .where(and(eq(userRightsMemberGrants.userId, membership.ownerId), eq(userRightsMemberGrants.memberEmail, email)))
    // A per-user Allow / Deny wins over the role.
    for (const override of overrides) decisions.set(`${override.surface}\u0000${override.permission}`, override.decision === 'Allow')
  }
  // A right with no saved row (a newly added menu, module or action) uses the
  // catalog default for the role; anything else not granted is denied.
  const can = (surface: string, action: PermissionKey) => {
    if (!active) return false
    const saved = decisions.get(`${surface}\u0000${action}`)
    if (saved !== undefined) return saved
    const entry = accessCatalog.find((item) => item.name === surface)
    const label = actionFromKey(action)
    return Boolean(entry && label && decisionAllows(defaultPermissionFor(membership.role, entry, label)))
  }

  return {
    actorId: user.id,
    actorEmail: email,
    workspaceOwnerId: membership.ownerId,
    isWorkspaceOwner: false,
    role: membership.role,
    active,
    can,
    permissions: () => Object.fromEntries(accessCatalog.map((entry) => [entry.name, permissionKeys.filter((key) => can(entry.name, key))])),
  }
}

// ---------------------------------------------------------------- API rules

export type ApiRule = { surface: string; action: PermissionKey } | null

const METHOD_ACTION: Record<string, PermissionKey> = { GET: 'view', HEAD: 'view', POST: 'add', PUT: 'edit', PATCH: 'edit', DELETE: 'delete' }

/** Module (data) surface for each API area. */
const AREAS: Array<[prefix: string, surface: string]> = [
  ['/api/organization-master', 'Organisation records'],
  ['/api/group-companies', 'Organisation records'],
  ['/api/business-groups', 'Organisation records'],
  ['/api/companies', 'Organisation records'],
  ['/api/company-banks', 'Organisation records'],
  ['/api/company-documents', 'Organisation records'],
  ['/api/graphql', 'Organisation records'],
  ['/api/company-gst', 'GST notices & filings'],
  ['/api/gst-intelligence', 'GST notices & filings'],
  ['/api/income-tax-documents', 'Income tax records'],
  ['/api/finance', 'Financial records'],
  ['/api/property-intelligence', 'Property records'],
  ['/api/rag', 'Matter documents'],
  ['/api/email-intelligence', 'Email records'],
  ['/api/executive-dashboard', 'Executive dashboard'],
  ['/api/integrations', 'Integrations & data sources'],
  ['/api/employees', 'Employee records'],
]

/** Requests that only read or analyse, although they use POST / PUT. */
const READ_ONLY_POSTS = [
  '/api/graphql',
  '/api/rag/search',
  '/api/gst-intelligence/calculate',
  '/api/gst-intelligence/research',
  '/api/gst-intelligence/mcp',
  '/api/property-intelligence/ask',
  '/api/email-intelligence/ask',
  '/api/email-intelligence/search',
]

export function apiRuleFor(method: string, pathname: string): ApiRule {
  const path = pathname.replace(/\/+$/, '')
  // Everyone signed in may read their own rights; changes are owner-only in the route.
  if (path.startsWith('/api/user-rights')) return null
  const area = AREAS.find(([prefix]) => path === prefix || path.startsWith(`${prefix}/`))
  if (!area) return null
  const surface = area[1]
  const verb = method.toUpperCase()
  // Employee export: the route itself allows Excel with Export, PDF with Print or Export.
  if (path === '/api/employees/export') return { surface, action: 'view' }
  if (/\/export(\/|$)/.test(path)) return { surface, action: 'export' }
  if (/\/import(\/|$)/.test(path)) return { surface, action: 'import' }
  if (path === '/api/finance/pdf') return { surface, action: 'print' }
  // GST publication and reviewer decisions are approvals.
  if (verb === 'POST' && (path === '/api/gst-intelligence/updates/publish' || path === '/api/gst-intelligence/reviews/decision')) return { surface, action: 'approve' }
  if (verb !== 'GET' && verb !== 'HEAD') {
    if (READ_ONLY_POSTS.includes(path)) return { surface, action: 'view' }
    // Showing a masked number in full is a read; the route itself needs Edit on salary & bank.
    if (verb === 'POST' && /^\/api\/employees\/[^/]+\/reveal$/.test(path)) return { surface, action: 'view' }
    // Test / sync a Tally connection: the route itself requires Import or Manage settings.
    if (verb === 'POST' && /^\/api\/integrations\/tally\/[^/]+$/.test(path)) return { surface, action: 'view' }
    if (/\/(config|settings|rules|security)(\/|$)/.test(path) || /\/accounts(\/|$)/.test(path)) return { surface, action: 'manage_settings' }
  }
  return { surface, action: METHOD_ACTION[verb] ?? 'view' }
}

export const ACTION_LABEL: Record<PermissionKey, string> = {
  view: 'view', add: 'add', edit: 'edit', delete: 'delete', approve: 'approve',
  export: 'export', import: 'import', print: 'print', manage_settings: 'manage settings for',
}

export function deniedMessage(rule: NonNullable<ApiRule>) {
  return `You do not have the right to ${ACTION_LABEL[rule.action]} ${rule.surface}. Ask your administrator.`
}
