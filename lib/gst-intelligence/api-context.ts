import { requireApiUser } from '@/lib/require-api-user'
import { ensureGstReferenceData } from './seed'
import type { CrudContext } from './crud'
import type { EngineActor } from './engines'

export type GstActor = {
  userId: string
  userName: string
  email: string
}

/**
 * Resolves the signed-in user for a GST Intelligence request and makes sure the
 * statutory reference data exists for that owner.
 *
 * Seeding is memoised per process, so after the first call this costs nothing.
 * Every record in the module is scoped to `owner_user_id`, and company-scoped
 * records additionally carry the company the workspace has selected — there is
 * no cross-tenant read path.
 */
export async function resolveGstActor(request: Request): Promise<GstActor | null> {
  const user = await requireApiUser(request)
  if (!user) return null
  const userName = user.name?.trim() || user.email
  await ensureGstReferenceData(user.id)
  return { userId: user.id, userName, email: user.email }
}

const UUID = /^[0-9a-f-]{36}$/i

export function crudContext(actor: GstActor, searchParams: URLSearchParams): CrudContext {
  const companyId = searchParams.get('companyId')
  const jurisdictionCode = searchParams.get('jurisdictionCode')
  return {
    userId: actor.userId,
    userName: actor.userName,
    companyId: companyId && UUID.test(companyId) ? companyId : null,
    jurisdictionCode: jurisdictionCode && jurisdictionCode.length <= 32 ? jurisdictionCode : null,
  }
}

export function engineActor(actor: GstActor, companyId?: string | null): EngineActor {
  return { userId: actor.userId, userName: actor.userName, companyId: companyId ?? null }
}
