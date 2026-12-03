import { requireApiUser } from '@/lib/require-api-user'
import { ensurePropertyReferenceData } from './seed'
import type { CrudContext } from './crud'
import type { EngineActor } from './engines'

export type PropertyActor = {
  userId: string
  userName: string
  email: string
}

/**
 * Resolves the signed-in user for a Property Intelligence request and makes
 * sure the regulatory reference data exists for that owner. Reference seeding
 * is memoised per process, so this costs nothing after the first call.
 */
export async function resolvePropertyActor(request: Request): Promise<PropertyActor | null> {
  const user = await requireApiUser(request)
  if (!user) return null
  const userName = user.name?.trim() || user.email
  await ensurePropertyReferenceData(user.id, userName)
  return { userId: user.id, userName, email: user.email }
}

export function crudContext(actor: PropertyActor, searchParams: URLSearchParams): CrudContext {
  const companyId = searchParams.get('companyId')
  const propertyId = searchParams.get('propertyId')
  return {
    userId: actor.userId,
    userName: actor.userName,
    companyId: companyId && /^[0-9a-f-]{36}$/i.test(companyId) ? companyId : null,
    propertyId: propertyId && /^[0-9a-f-]{36}$/i.test(propertyId) ? propertyId : null,
  }
}

export function engineActor(actor: PropertyActor, companyId?: string | null): EngineActor {
  return { userId: actor.userId, name: actor.userName, companyId: companyId ?? null }
}
