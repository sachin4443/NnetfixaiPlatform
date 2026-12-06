import { and, eq, inArray, sql } from 'drizzle-orm'
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { randomBytes } from 'node:crypto'
import { hashPassword } from 'better-auth/crypto'
import { isInitialAdmin, requireApiUser, apiAuthError } from '@/lib/require-api-user'
import { db } from '@/lib/db/index'
import { account as accountTable, session as sessionTable, user as userTable, userRightsAuditLog, userRightsDirectoryUsers, userRightsGrants, userRightsMemberGrants, userRightsRoles } from '@/lib/db/schema'
import { accessCatalog, actionKey, DEFAULT_ROLES, defaultPermissionFor, permissionActions, permissionKeys } from '@/lib/user-rights-catalog'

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

const grantUpdateSchema = z.object({ grants: z.array(grantSchema).min(1).max(3000) })
const memberOverrideSchema = z.object({
  memberEmail: z.string().trim().email().max(254),
  overrides: z.array(z.object({
    accessSurface: z.string().min(1),
    permission: z.enum(permissionKeys),
    decision: z.enum(['Inherit', 'Allow', 'Deny']),
  })).min(1).max(1000),
})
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
  // Every role gets a row for every menu / module and action. New catalog
  // entries and actions are added with their defaults; saved choices are kept.
  const have = new Set(grants.map((grant) => grantKey(grant.roleId, grant.accessSurface, grant.permission)))
  const missing = roles.flatMap((role) => accessCatalog.flatMap((entry) => permissionActions
    .filter((action) => !have.has(grantKey(role.id, entry.name, actionKey(action))))
    .map((action) => ({
      userId,
      roleId: role.id,
      accessSurface: entry.name,
      surfaceType: entry.type,
      permission: actionKey(action),
      decision: defaultPermissionFor(role.name, entry, action),
    }))))
  if (missing.length > 0) {
    for (let i = 0; i < missing.length; i += 1000) {
      await db.insert(userRightsGrants).values(missing.slice(i, i + 1000)).onConflictDoNothing()
    }
    grants = await db.select().from(userRightsGrants).where(eq(userRightsGrants.userId, userId))
  }

  const directoryRows = await db.select().from(userRightsDirectoryUsers).where(eq(userRightsDirectoryUsers.userId, userId))
  const memberGrants = await db.select({
    memberEmail: userRightsMemberGrants.memberEmail,
    accessSurface: userRightsMemberGrants.accessSurface,
    permission: userRightsMemberGrants.permission,
    decision: userRightsMemberGrants.decision,
  }).from(userRightsMemberGrants).where(eq(userRightsMemberGrants.userId, userId))
  // The workspace owner (for a member, that is not the signed-in account).
  const [ownerRow] = await db.select({ id: userTable.id, name: userTable.name, email: userTable.email }).from(userTable).where(eq(userTable.id, userId)).limit(1)
  const ownerAccount = ownerRow ?? account
  const owner = {
    id: ownerAccount.id,
    name: ownerAccount.name,
    email: ownerAccount.email,
    title: 'Workspace owner',
    department: 'Administration',
    company: 'MARG Group',
    role: isInitialAdmin(ownerAccount) ? 'CEO / Platform Owner' : 'Workspace user',
    status: 'Active' as const,
    mfa: false,
    lastSeen: 'Current session',
    initials: initialsFor(ownerAccount.name),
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
    memberGrants,
  }
}

export async function GET(request: Request) {
  const account = await requireApiUser(request)
  if (!account) return apiAuthError(request)

  try {
    const me = {
      email: account.email,
      isWorkspaceOwner: account.access.isWorkspaceOwner,
      role: account.access.role,
      permissions: account.access.permissions(),
    }
    // ?scope=me: only the caller's own rights (used by every screen to show or hide actions).
    if (new URL(request.url).searchParams.get('scope') === 'me') {
      return NextResponse.json({ me }, { headers: { 'Cache-Control': 'no-store' } })
    }
    const audit = await db.select({ id: userRightsAuditLog.id, actorEmail: userRightsAuditLog.actorEmail, action: userRightsAuditLog.action, target: userRightsAuditLog.target, createdAt: userRightsAuditLog.createdAt })
      .from(userRightsAuditLog).where(eq(userRightsAuditLog.userId, account.id)).orderBy(sql`${userRightsAuditLog.createdAt} DESC`).limit(200)
    return NextResponse.json({ ...(await getWorkspaceData(account.id, account)), isAdmin: isInitialAdmin(account), me, audit })
  } catch {
    return NextResponse.json({ error: 'Unable to load workspace rights.' }, { status: 500 })
  }
}

export async function POST(request: Request) {
  const account = await requireApiUser(request)
  if (!account) return apiAuthError(request)
  if (!isInitialAdmin(account)) return NextResponse.json({ error: 'Only the designated super administrator can manage workspace users.' }, { status: 403 })

  const body = await request.json().catch(() => null)
  if (body && typeof body === 'object' && 'type' in body && body.type === 'login') return saveMemberLogin(account, body)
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
        permission: actionKey(action),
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
  if (!account) return apiAuthError(request)
  if (!isInitialAdmin(account)) return NextResponse.json({ error: 'Only the designated super administrator can change workspace permissions.' }, { status: 403 })

  const body = await request.json().catch(() => null)
  if (body && typeof body === 'object' && 'memberEmail' in body && 'status' in body) return saveMemberStatus(account, body)
  if (body && typeof body === 'object' && 'memberEmail' in body) return saveMemberOverrides(account, body)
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

  await db.insert(userRightsAuditLog).values({
    userId: account.id,
    actorEmail: account.email,
    action: 'role_rights_changed',
    target: [...new Set(grants.map((grant) => grant.roleId))].join(','),
    detail: { changes: grants.map(({ roleId, accessSurface, permission, decision }) => ({ roleId, accessSurface, permission, decision })) },
  })

  return NextResponse.json({ saved: grants.length })
}

/** Per-user Allow / Deny on top of the user's role. Inherit removes the override. */
async function saveMemberOverrides(account: { id: string; email: string }, body: unknown) {
  const parsed = memberOverrideSchema.safeParse(body)
  if (!parsed.success) return NextResponse.json({ error: 'The user rights update is invalid.' }, { status: 400 })
  const memberEmail = parsed.data.memberEmail.toLowerCase()
  const [member] = await db.select({ id: userRightsDirectoryUsers.id }).from(userRightsDirectoryUsers).where(and(
    eq(userRightsDirectoryUsers.userId, account.id),
    sql`lower(${userRightsDirectoryUsers.email}) = ${memberEmail}`,
  )).limit(1)
  if (!member) return NextResponse.json({ error: 'This user is not in your workspace.' }, { status: 404 })
  const surfaces = new Set(accessCatalog.map((entry) => entry.name))
  if (parsed.data.overrides.some((item) => !surfaces.has(item.accessSurface))) {
    return NextResponse.json({ error: 'A right references an unknown menu or module.' }, { status: 400 })
  }

  await db.transaction(async (tx) => {
    for (const item of parsed.data.overrides) {
      if (item.decision === 'Inherit') {
        await tx.delete(userRightsMemberGrants).where(and(
          eq(userRightsMemberGrants.userId, account.id),
          eq(userRightsMemberGrants.memberEmail, memberEmail),
          eq(userRightsMemberGrants.accessSurface, item.accessSurface),
          eq(userRightsMemberGrants.permission, item.permission),
        ))
      } else {
        await tx.insert(userRightsMemberGrants).values({
          userId: account.id,
          memberEmail,
          accessSurface: item.accessSurface,
          permission: item.permission,
          decision: item.decision,
          updatedBy: account.email,
        }).onConflictDoUpdate({
          target: [userRightsMemberGrants.userId, userRightsMemberGrants.memberEmail, userRightsMemberGrants.accessSurface, userRightsMemberGrants.permission],
          set: { decision: item.decision, updatedBy: account.email, updatedAt: new Date() },
        })
      }
    }
    await tx.insert(userRightsAuditLog).values({
      userId: account.id,
      actorEmail: account.email,
      action: 'user_rights_changed',
      target: memberEmail,
      detail: { changes: parsed.data.overrides },
    })
  })
  return NextResponse.json({ saved: parsed.data.overrides.length })
}

async function findMember(ownerId: string, email: string) {
  const [member] = await db.select({ id: userRightsDirectoryUsers.id, name: userRightsDirectoryUsers.name, status: userRightsDirectoryUsers.status })
    .from(userRightsDirectoryUsers)
    .where(and(eq(userRightsDirectoryUsers.userId, ownerId), sql`lower(${userRightsDirectoryUsers.email}) = ${email}`))
    .limit(1)
  return member ?? null
}

const statusSchema = z.object({ memberEmail: z.string().trim().email().max(254), status: z.enum(['Active', 'Suspended', 'Pending']) })

/** Activate or suspend a user. Suspended and pending users cannot use any API. */
async function saveMemberStatus(account: { id: string; email: string }, body: unknown) {
  const parsed = statusSchema.safeParse(body)
  if (!parsed.success) return NextResponse.json({ error: 'Choose Active, Suspended or Pending.' }, { status: 400 })
  const memberEmail = parsed.data.memberEmail.toLowerCase()
  const member = await findMember(account.id, memberEmail)
  if (!member) return NextResponse.json({ error: 'This user is not in your workspace.' }, { status: 404 })
  await db.transaction(async (tx) => {
    await tx.update(userRightsDirectoryUsers).set({ status: parsed.data.status, updatedAt: new Date() }).where(eq(userRightsDirectoryUsers.id, member.id))
    if (parsed.data.status !== 'Active') {
      // Sign the user out everywhere right away.
      const [login] = await tx.select({ id: userTable.id }).from(userTable).where(sql`lower(${userTable.email}) = ${memberEmail}`).limit(1)
      if (login) await tx.delete(sessionTable).where(eq(sessionTable.userId, login.id))
    }
    await tx.insert(userRightsAuditLog).values({ userId: account.id, actorEmail: account.email, action: 'user_status_changed', target: memberEmail, detail: { from: member.status, to: parsed.data.status } })
  })
  return NextResponse.json({ status: parsed.data.status })
}

const loginSchema = z.object({ type: z.literal('login'), memberEmail: z.string().trim().email().max(254), password: z.string().min(8).max(128) })

/** Creates the sign-in account for a directory user, or resets its password. Activates the user. */
async function saveMemberLogin(account: { id: string; email: string }, body: unknown) {
  const parsed = loginSchema.safeParse(body)
  if (!parsed.success) return NextResponse.json({ error: 'Enter a password of at least 8 characters.' }, { status: 400 })
  const memberEmail = parsed.data.memberEmail.toLowerCase()
  if (memberEmail === account.email.toLowerCase()) return NextResponse.json({ error: 'Change your own password with change-admin.bat.' }, { status: 400 })
  const member = await findMember(account.id, memberEmail)
  if (!member) return NextResponse.json({ error: 'This user is not in your workspace.' }, { status: 404 })
  const hashed = await hashPassword(parsed.data.password)
  const created = await db.transaction(async (tx) => {
    let [login] = await tx.select({ id: userTable.id }).from(userTable).where(sql`lower(${userTable.email}) = ${memberEmail}`).limit(1)
    const isNew = !login
    if (!login) {
      login = { id: randomBytes(24).toString('base64url') }
      await tx.insert(userTable).values({ id: login.id, name: member.name, email: memberEmail, emailVerified: true, createdAt: new Date(), updatedAt: new Date() })
    }
    const updated = await tx.update(accountTable).set({ password: hashed, updatedAt: new Date() })
      .where(and(eq(accountTable.userId, login.id), eq(accountTable.providerId, 'credential'))).returning({ id: accountTable.id })
    if (updated.length === 0) {
      await tx.insert(accountTable).values({ id: randomBytes(24).toString('base64url'), accountId: login.id, providerId: 'credential', userId: login.id, password: hashed, createdAt: new Date(), updatedAt: new Date() })
    }
    await tx.delete(sessionTable).where(eq(sessionTable.userId, login.id))
    await tx.update(userRightsDirectoryUsers).set({ status: 'Active', lastSeen: 'Login ready', updatedAt: new Date() }).where(eq(userRightsDirectoryUsers.id, member.id))
    // The password itself is never stored in the log.
    await tx.insert(userRightsAuditLog).values({ userId: account.id, actorEmail: account.email, action: isNew ? 'login_created' : 'password_reset', target: memberEmail, detail: null })
    return isNew
  })
  return NextResponse.json({ created, status: 'Active' }, { status: created ? 201 : 200 })
}
