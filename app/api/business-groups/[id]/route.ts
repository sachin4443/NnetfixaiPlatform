import { NextResponse } from 'next/server'
import { z } from 'zod'
import { platformAudit } from '@/lib/db/master'
import { withTenant } from '@/lib/db/tenant-context'
import { deleteGroup, groupInputSchema, updateGroup } from '@/lib/groups/business-groups'
import { groupFailed } from '@/lib/groups/business-groups'
import { apiAuthError, requireApiUser } from '@/lib/require-api-user'

export const dynamic = 'force-dynamic'
type Params = { params: Promise<{ id: string }> }
const notFound = () => NextResponse.json({ error: 'Group not found.' }, { status: 404 })

/** Rename a group (name, code, description). */
async function handlePATCH(request: Request, { params }: Params) {
  const user = await requireApiUser(request)
  if (!user) return apiAuthError(request)
  const { id } = await params
  if (!z.string().uuid().safeParse(id).success) return notFound()
  const parsed = groupInputSchema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Check the group details.' }, { status: 400 })
  try {
    await updateGroup(user.id, id, parsed.data)
    await platformAudit({ actorUserId: user.actorId, actorEmail: user.email, action: 'business_group_updated', organizationId: user.organization?.id ?? null, target: parsed.data.name })
    return NextResponse.json({ updated: true })
  } catch (error) {
    return groupFailed(error)
  }
}

/** Delete a group: its companies stay and are no longer in a group. */
async function handleDELETE(request: Request, { params }: Params) {
  const user = await requireApiUser(request)
  if (!user) return apiAuthError(request)
  const { id } = await params
  if (!z.string().uuid().safeParse(id).success) return notFound()
  try {
    const released = await deleteGroup(user.id, id)
    await platformAudit({ actorUserId: user.actorId, actorEmail: user.email, action: 'business_group_deleted', organizationId: user.organization?.id ?? null, target: id, detail: { companiesReleased: released } })
    return NextResponse.json({ deleted: true, companiesReleased: released })
  } catch (error) {
    return groupFailed(error)
  }
}

export const PATCH = withTenant(handlePATCH)
export const DELETE = withTenant(handleDELETE)
