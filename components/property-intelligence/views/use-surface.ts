'use client'

import useSWR, { type SWRResponse } from 'swr'

const fetcher = (url: string) => fetch(url).then((response) => response.json().then((body) => {
  if (!response.ok) throw new Error(body?.error ?? 'Request failed')
  return body
}))

/**
 * Reads one analytical surface from `/api/property-intelligence/insights`.
 *
 * Surfaces that need a property are skipped until one is selected, so the view
 * can render its "choose a property" state instead of firing a request that the
 * API would reject.
 */
export function useSurface<T>(surface: string, options: { companyId?: string | null; propertyId?: string | null; requiresProperty?: boolean }): SWRResponse<T, Error> {
  const { companyId, propertyId, requiresProperty = true } = options
  const params = new URLSearchParams({ surface })
  if (companyId) params.set('companyId', companyId)
  if (propertyId) params.set('propertyId', propertyId)

  const ready = !requiresProperty || Boolean(propertyId)
  return useSWR<T>(ready ? `/api/property-intelligence/insights?${params.toString()}` : null, fetcher, { keepPreviousData: true })
}

/** Builds the query string every property-scoped call shares. */
export function scopeQuery(companyId: string | null, propertyId: string | null): string {
  const params = new URLSearchParams()
  if (companyId) params.set('companyId', companyId)
  if (propertyId) params.set('propertyId', propertyId)
  const query = params.toString()
  return query ? `?${query}` : ''
}
