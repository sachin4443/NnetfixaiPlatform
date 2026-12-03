import { and, eq, inArray, sql } from 'drizzle-orm'
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { isInitialAdmin, requireApiUser } from '@/lib/require-api-user'
import { db } from '@/lib/db/index'
import { userRightsDirectoryUsers, userRightsGrants, userRightsRoles } from '@/lib/db/schema'
import { accessCatalog, DEFAULT_ROLES, defaultPermissionFor, permissionActions, permissionKeys } from '@/lib/user-rights-catalog'

export const runtime = 'nodejs'

const createUserSchema = z.object({
  name: z.string().trim().min(2).max(120),
  email: z.string().trim().email().max(254),
  title: z.string().trim().min(2).max(120),
  department: z.string().trim().min(2).max(120),
  company: z.string().trim().min(2).max(120),
  role: z.string().trim().min(2).max(120),
})

const grantSchema = z.object({
  roleId: z.string().min(1),
  accessSurface: z.string().min(1),
  surfaceType: z.enum(['Menu', 'Module']),
  permission: z.enum(permissionKeys),
  decision: z.enum(['Allow', 'Deny', 'Conditional', 'Inherit']),
})

const grantUpdateSchema = z.object({ grants: z.array(grantSchema).min(1).max(1500) })
const createRoleSchema = z.object({
  type: z.literal('role'),
  name: z.string().trim().min(2).max(80),
  category: z.string().trim().min(2).max(80),
  scope: z.string().trim().min(2).max(120),
  description: z.string().trim().min(2).max(240),
})
const initialsFor = (name: string) => name.split(/\s+/).filter(Boolean).map((part) => part[0]).join('').slice(0, 2).toUpperCase()
const grantKey = (roleId: string, surface: string, permission: string) => `${roleId}\u0000${surface}\u0000${permission}`

async function getWorkspaceData(userId: string, account: { id: string; name: string; email: string }) {
  let roles = await db.select().from(userRightsRoles).where(eq(userRightsRoles.userId, userId))
  if (roles.length === 0) {
    await db.insert(userRightsRoles).values(DEFAULT_ROLES.map((role) => ({ ...role, userId }))).onConflictDoNothing()
    roles = await db.select().from(userRightsRoles).where(eq(userRightsRoles.userId, userId))
  }

  let grants = await db.select().from(userRightsGrants).where(eq(userRightsGrants.userId, userId))
  if (grants.length === 0 && roles.length > 0) {
    const defaults = roles.flatMap((role) => accessCatalog.flatMap((entry) => permissionActions.map((action) => ({
      userId,
      roleId: role.id,
      accessSurface: entry.name,
      surfaceType: entry.type,
      permission: action.toLowerCase(),
      decision: defaultPermissionFor(role.name, entry, action),
    }))))
    await db.insert(userRightsGrants).values(defaults).onConflictDoNothing()
    grants = await db.select().from(userRightsGrants).where(eq(userRightsGrants.userId, userId))
  }

  const directoryRows = await db.select().from(userRightsDirectoryUsers).where(eq(userRightsDirectoryUsers.userId, userId))
  const owner = {
    id: account.id,
    name: account.name,
    email: account.email,
    title: 'Workspace owner',
    department: 'Administration',
    company: 'MARG Group',
    role: isInitialAdmin(account) ? 'CEO / Platform Owner' : 'Workspace user',
    status: 'Active' as const,
    mfa: false,
    lastSeen: 'Current session',
    initials: initialsFor(account.name),
  }
  const users = [owner, ...directoryRows.map((user) => ({ ...user, status: user.status as 'Active' | 'Pending' | 'Suspended', initials: initialsFor(user.name) }))]
  const roleCounts = new Map<string, number>()
  for (const user of users) roleCounts.set(user.role, (roleCounts.get(user.role) ?? 0) + 1)
  const permissionCounts = new Map<string, number>()
  for (const grant of grants) {
    if (grant.decision === 'Allow' || grant.decision === 'Conditional') {
      permissionCounts.set(grant.roleId, (permissionCounts.get(grant.roleId) ?? 0) + 1)
    }
  }

  return {
    users,
    roles: roles.map((role) => ({
      ...role,
      users: roleCounts.get(role.name) ?? 0,
      permissions: permissionCounts.get(role.id) ?? 0,
    })),
    grants: grants.map((grant) => ({ ...grant, roleName: roles.find((role) => role.id === grant.roleId)?.name ?? '' })),
  }
}

export async function GET(request: Request) {
  const account = await requireApiUser(request)
  if (!account) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  try {
    return NextResponse.json({ ...(await getWorkspaceData(account.id, account)), isAdmin: isInitialAdmin(account) })
  } catch {
    return NextResponse.json({ error: 'Unable to load workspace rights.' }, { status: 500 })
  }
}

export async function POST(request: Request) {
  const account = await requireApiUser(request)
  if (!account) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (!isInitialAdmin(account)) return NextResponse.json({ error: 'Only the designated super administrator can manage workspace users.' }, { status: 403 })

  const body = await request.json().catch(() => null)
  if (body && typeof body === 'object' && 'type' in body && body.type === 'role') {
    const parsedRole = createRoleSchema.safeParse(body)
    if (!parsedRole.success) return NextResponse.json({ error: 'Enter valid custom role details.' }, { status: 400 })

    const value = parsedRole.data
    const existingRoles = await db.select({ name: userRightsRoles.name }).from(userRightsRoles).where(eq(userRightsRoles.userId, account.id))
    if (existingRoles.some((role) => role.name.toLowerCase() === value.name.toLowerCase())) {
      return NextResponse.json({ error: 'A role with this name already exists.' }, { status: 409 })
    }

    const role = await db.transaction(async (tx) => {
      const [created] = await tx.insert(userRightsRoles).values({
        userId: account.id,
        name: value.name,
        category: value.category,
        scope: value.scope,
        description: value.description,
        initials: initialsFor(value.name),
        tone: 'bg-primary/10 text-primary',
      }).returning()
      const grants = accessCatalog.flatMap((entry) => permissionActions.map((action) => ({
        userId: account.id,
        roleId: created.id,
        accessSurface: entry.name,
        surfaceType: entry.type,
        permission: action.toLowerCase(),
        decision: defaultPermissionFor(value.name, entry, action),
      })))
      await tx.insert(userRightsGrants).values(grants)
      return created
    })

    return NextResponse.json({ role }, { status: 201 })
  }

  const parsed = createUserSchema.safeParse(body)
  if (!parsed.success) return NextResponse.json({ error: 'Enter valid user details.' }, { status: 400 })

  const value = { ...parsed.data, email: parsed.data.email.toLowerCase() }
  if (value.email === account.email.toLowerCase()) {
    return NextResponse.json({ error: 'This account is already in the workspace.' }, { status: 409 })
  }

  const [role] = await db.select({ id: userRightsRoles.id }).from(userRightsRoles).where(and(
    eq(userRightsRoles.userId, account.id),
    eq(userRightsRoles.name, value.role),
  )).limit(1)
  if (!role) return NextResponse.json({ error: 'Choose a role from this workspace.' }, { status: 400 })

  const [created] = await db.insert(userRightsDirectoryUsers).values({
    userId: account.id,
    ...value,
    status: 'Pending',
    mfa: false,
    lastSeen: 'Invitation not sent',
  }).onConflictDoNothing().returning()

  if (!created) return NextResponse.json({ error: 'A user with this email already exists.' }, { status: 409 })
  return NextResponse.json({ user: { ...created, initials: initialsFor(created.name) } }, { status: 201 })
}

export async function PATCH(request: Request) {
  const account = await requireApiUser(request)
  if (!account) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (!isInitialAdmin(account)) return NextResponse.json({ error: 'Only the designated super administrator can change workspace permissions.' }, { status: 403 })

  const body = await request.json().catch(() => null)
  const parsed = grantUpdateSchema.safeParse(body)
  if (!parsed.success) return NextResponse.json({ error: 'The permission update is invalid.' }, { status: 400 })

  const grants = parsed.data.grants
  const uniqueKeys = new Set(grants.map((grant) => grantKey(grant.roleId, grant.accessSurface, grant.permission)))
  if (uniqueKeys.size !== grants.length) return NextResponse.json({ error: 'Duplicate permission updates are not allowed.' }, { status: 400 })

  const validSurfaces = new Set(accessCatalog.map((entry) => `${entry.type}:${entry.name}`))
  if (grants.some((grant) => !validSurfaces.has(`${grant.surfaceType}:${grant.accessSurface}`))) {
    return NextResponse.json({ error: 'A permission references an unknown menu or module.' }, { status: 400 })
  }

  const roleIds = [...new Set(grants.map((grant) => grant.roleId))]
  const ownedRoles = await db.select({ id: userRightsRoles.id }).from(userRightsRoles).where(and(
    eq(userRightsRoles.userId, account.id),
    inArray(userRightsRoles.id, roleIds),
  ))
  if (ownedRoles.length !== roleIds.length) return NextResponse.json({ error: 'A role is not available in this workspace.' }, { status: 404 })

  await db.insert(userRightsGrants).values(grants.map((grant) => ({ ...grant, userId: account.id }))).onConflictDoUpdate({
    target: [userRightsGrants.userId, userRightsGrants.roleId, userRightsGrants.accessSurface, userRightsGrants.permission],
    set: { decision: sql`excluded.decision`, updatedAt: new Date() },
  })

  return NextResponse.json({ saved: grants.length })
}
