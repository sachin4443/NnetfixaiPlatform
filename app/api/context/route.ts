import { cookies } from 'next/headers'
import { z } from 'zod'
import { auth } from '@/lib/auth'
import { masterPool, platformAudit } from '@/lib/db/master'
import { withTenant } from '@/lib/db/tenant-context'
import { json, requireRoot } from '@/lib/saas/root-api'
import { getOrganization, organizationBlock, resolveTenant, SUPPORT_COOKIE } from '@/lib/saas/tenant'

export const dynamic = 'force-dynamic'

/** Who is signed in and where they are working (root console, an organisation, or blocked). */
async function handleGET(request: Request) {
  const session = await auth.api.getSession({ headers: request.headers })
  if (!session?.user) return json({ error: 'Please sign in again.' }, 401)
  const resolution = await resolveTenant(session.user.id, request.headers)
  if (!resolution) return json({ error: 'Please sign in again.' }, 401)
  const base = { user: { email: resolution.user.email, name: resolution.user.name, isRootAdmin: resolution.user.isRootAdmin, mustChangePassword: resolution.user.mustChangePassword } }
  if (resolution.kind === 'root') return json({ ...base, mode: 'root' })
  if (resolution.kind === 'blocked') return json({ ...base, mode: 'blocked', message: resolution.message, organization: resolution.organization ? { name: resolution.organization.name, status: resolution.organization.status } : null })
  const o = resolution.organization
  return json({
    ...base,
    mode: resolution.supportSessionId ? 'support' : 'organization',
    isOrganizationAdmin: resolution.isOwner,
    organization: { id: o.id, orgNumber: o.orgNumber, code: o.code, name: o.name, status: o.status, plan: o.planName, isFree: o.isFree, subscriptionExpiry: o.subscriptionExpiry },
  })
}

const enterSchema = z.object({ organizationId: z.string().uuid(), reason: z.string().trim().min(5, 'Give a reason (at least 5 characters).').max(500) })

/** Root Administrator opens an organisation for support: reason required, 8-hour limit, audited. */
async function handlePOST(request: Request) {
  const gate = await requireRoot(request)
  if (!gate.ok) return gate.response
  const parsed = enterSchema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return json({ error: parsed.error.issues[0]?.message ?? 'Choose an organisation and give a reason.' }, 400)
  const organization = await getOrganization(parsed.data.organizationId)
  if (!organization) return json({ error: 'Organisation not found.' }, 404)
  if (organization.provisioningStatus !== 'Ready') return json({ error: organizationBlock(organization) }, 409)
  await masterPool.query('UPDATE support_sessions SET ended_at = now() WHERE root_user_id = $1 AND ended_at IS NULL', [gate.root.id])
  const { rows: [support] } = await masterPool.query<{ id: string; expiresAt: Date }>(
    `INSERT INTO support_sessions (root_user_id, organization_id, reason) VALUES ($1, $2, $3) RETURNING id, expires_at AS "expiresAt"`,
    [gate.root.id, organization.id, parsed.data.reason])
  await platformAudit({ actorUserId: gate.root.id, actorEmail: gate.root.email, action: 'support_session_started', organizationId: organization.id, target: organization.name, detail: { reason: parsed.data.reason }, ip: gate.root.ip })
  const jar = await cookies()
  jar.set(SUPPORT_COOKIE, support.id, {
    httpOnly: true, sameSite: 'lax', path: '/', expires: support.expiresAt,
    secure: (process.env.BETTER_AUTH_URL ?? '').startsWith('https://'),
  })
  return json({ organization: { id: organization.id, name: organization.name }, expiresAt: support.expiresAt })
}

/** Back to the Root console. */
async function handleDELETE(request: Request) {
  const gate = await requireRoot(request)
  if (!gate.ok) return gate.response
  const { rows } = await masterPool.query<{ organizationId: string }>(
    `UPDATE support_sessions SET ended_at = now() WHERE root_user_id = $1 AND ended_at IS NULL RETURNING organization_id AS "organizationId"`, [gate.root.id])
  for (const row of rows) {
    await platformAudit({ actorUserId: gate.root.id, actorEmail: gate.root.email, action: 'support_session_ended', organizationId: row.organizationId, ip: gate.root.ip })
  }
  ;(await cookies()).delete(SUPPORT_COOKIE)
  return json({ mode: 'root' })
}

export const GET = withTenant(handleGET)
export const POST = withTenant(handlePOST)
export const DELETE = withTenant(handleDELETE)
