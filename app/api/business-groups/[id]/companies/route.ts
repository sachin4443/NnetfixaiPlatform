import { NextResponse } from 'next/server'
import { z } from 'zod'
import { platformAudit } from '@/lib/db/master'
import { withTenant } from '@/lib/db/tenant-context'
import { groupCompanies, moveCompanies } from '@/lib/groups/business-groups'
import { groupFailed } from '@/lib/groups/business-groups'
import { apiAuthError, requireApiUser } from '@/lib/require-api-user'

export const dynamic = 'force-dynamic'
type Params = { params: Promise<{ id: string }> }
const groupKey = z.union([z.literal('all'), z.literal('ungrouped'), z.string().uuid()])

/** Companies of a group ("ungrouped": in no group, "all": every company). */
async function handleGET(request: Request, { params }: Params) {
  const user = await requireApiUser(request)
  if (!user) return apiAuthError(request)
  const { id } = await params
  if (!groupKey.safeParse(id).success) return NextResponse.json({ error: 'Group not found.' }, { status: 404 })
  try {
    return NextResponse.json({ companies: await groupCompanies(user.id, id) })
  } catch (error) {
    return groupFailed(error)
  }
}

/** Move companies into this group (or out of every group with id "ungrouped"). */
async function handlePATCH(request: Request, { params }: Params) {
  const user = await requireApiUser(request)
  if (!user) return apiAuthError(request)
  const { id } = await params
  if (!z.union([z.literal('ungrouped'), z.string().uuid()]).safeParse(id).success) return NextResponse.json({ error: 'Group not found.' }, { status: 404 })
  const parsed = z.object({ companyIds: z.array(z.string().uuid()).min(1).max(10000) }).safeParse(await request.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: 'Choose at least one company.' }, { status: 400 })
  try {
    const moved = await moveCompanies(user.id, parsed.data.companyIds, id === 'ungrouped' ? null : id)
    await platformAudit({ actorUserId: user.actorId, actorEmail: user.email, action: 'business_group_companies_moved', organizationId: user.organization?.id ?? null, target: id, detail: { moved } })
    return NextResponse.json({ moved })
  } catch (error) {
    return groupFailed(error)
  }
}

export const GET = withTenant(handleGET)
export const PATCH = withTenant(handlePATCH)
