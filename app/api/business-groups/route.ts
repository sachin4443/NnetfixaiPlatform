import { NextResponse } from 'next/server'
import { platformAudit } from '@/lib/db/master'
import { withTenant } from '@/lib/db/tenant-context'
import { activeGroupId, createGroup, ensureDefaultGroup, groupFailed, groupInputSchema, listGroups } from '@/lib/groups/business-groups'
import { apiAuthError, requireApiUser } from '@/lib/require-api-user'

export const dynamic = 'force-dynamic'

/** Groups of the organisation with their company counts, and the group chosen at the top. */
async function handleGET(request: Request) {
  const user = await requireApiUser(request)
  if (!user) return apiAuthError(request)
  try {
    await ensureDefaultGroup(user.id, user.organization?.name ?? '', user.email)
    const result = await listGroups(user.id)
    return NextResponse.json({ ...result, active: await activeGroupId(request, user.id) })
  } catch (error) {
    return groupFailed(error)
  }
}

async function handlePOST(request: Request) {
  const user = await requireApiUser(request)
  if (!user) return apiAuthError(request)
  const parsed = groupInputSchema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Check the group details.' }, { status: 400 })
  try {
    const id = await createGroup(user.id, parsed.data, user.email)
    await platformAudit({ actorUserId: user.actorId, actorEmail: user.email, action: 'business_group_created', organizationId: user.organization?.id ?? null, target: parsed.data.name })
    return NextResponse.json({ id }, { status: 201 })
  } catch (error) {
    return groupFailed(error)
  }
}

export const GET = withTenant(handleGET)
export const POST = withTenant(handlePOST)
