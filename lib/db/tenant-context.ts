import { AsyncLocalStorage } from 'node:async_hooks'

/**
 * Per-request tenant context. Every API route runs inside withTenant(), which
 * gives the request its own, fresh holder (no state can leak between requests).
 * requireApiUser fills it in once it knows the caller's organisation; from then
 * on `db`, `pool` and `sql` from lib/db talk to that organisation's database.
 */
export type TenantHolder = {
  /** organizations.id in the master database */
  organizationId: string | null
  organizationName: string | null
  /** PostgreSQL database of the organisation; null = default (DATABASE_URL). */
  databaseName: string | null
  /** User id that owns the organisation's records (its Organisation Administrator). */
  ownerUserId: string | null
  ownerEmail: string | null
  /** Root Administrator working inside an organisation (support session). */
  rootSupport: boolean
}

export const tenantStorage = new AsyncLocalStorage<TenantHolder>()

export function emptyHolder(): TenantHolder {
  return { organizationId: null, organizationName: null, databaseName: null, ownerUserId: null, ownerEmail: null, rootSupport: false }
}

export function currentTenant(): TenantHolder | undefined {
  return tenantStorage.getStore()
}

/** Key for per-database caches (schema ensured, reference data seeded). */
export function currentDatabaseKey(): string {
  return tenantStorage.getStore()?.databaseName ?? '(default)'
}

/** Runs fn with a tenant fixed in advance (provisioning, background jobs, scripts). */
export function runWithTenant<T>(holder: Partial<TenantHolder>, fn: () => Promise<T>): Promise<T> {
  return tenantStorage.run({ ...emptyHolder(), ...holder }, fn)
}

/** Wraps a route handler so each request gets its own tenant holder. */
export function withTenant<A extends unknown[], R>(handler: (...args: A) => Promise<R>): (...args: A) => Promise<R> {
  return (...args: A) => tenantStorage.run(emptyHolder(), () => handler(...args))
}

/**
 * Runs `task` once per organisation database (schema ensure, backfills). A
 * failed run is forgotten so the next request retries it.
 */
export function oncePerDatabase(cache: Map<string, Promise<void>>, task: () => Promise<void>): Promise<void> {
  const key = currentDatabaseKey()
  let promise = cache.get(key)
  if (!promise) {
    promise = task().catch((error) => {
      cache.delete(key)
      throw error
    })
    cache.set(key, promise)
  }
  return promise
}
