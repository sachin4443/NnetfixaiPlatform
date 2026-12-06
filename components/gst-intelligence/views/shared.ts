'use client'

import useSWR from 'swr'
import type { CommandInsights } from '@/lib/gst-intelligence/engines'
import type { EntitySpec } from '@/lib/gst-intelligence/registry'
import type { Lookups } from '../record-grid'

/** Everything a purpose-built analytical view receives from the workspace shell. */
export type ViewProps = {
  companyId: string | null
  jurisdictionCode: string | null
  lookups: Lookups
  insights: CommandInsights
  counts: Record<string, number>
  engineConfig: Record<string, unknown>
  agents: { key: string; name: string; focus: string }[]
  mcpTools: Record<string, unknown>[]
  jurisdictions: { code: string; name: string; type: string }[]
  scope: string
  onNotice: (message: string) => void
  onNavigate: (label: string) => void
  onRefresh: () => void
}

/**
 * A view bound to one submenu.
 *
 * `entities` are the record types the same submenu owns. A view renders them
 * below its engine output so the computation and the stored rows behind it sit
 * on one screen.
 */
export type SurfaceProps = ViewProps & { panel: string; entities: EntitySpec[] }

const fetcher = (url: string) => fetch(url).then((response) => response.json().then((body) => {
  if (!response.ok) throw new Error(body?.error ?? 'Request failed')
  return body
}))

export type SurfaceParam = string | number | boolean | string[] | null | undefined

/**
 * Reads one deterministic analytical surface.
 *
 * Every statutory number in the module is computed server-side by an engine and
 * read through `/api/gst-intelligence/engines?surface=`, so a view never
 * calculates tax, interest, limitation or exposure in the browser.
 *
 * `extra` values are appended rather than set, because some surfaces read a
 * repeated parameter — `state-comparison` takes several `jurisdictionCode`s.
 * Pass `overridesScope: true` when the extra params already carry the scope and
 * the workspace's company or jurisdiction filter must not be added on top.
 */
export function useSurface<T = unknown>(
  surface: string,
  scope: string,
  extra?: Record<string, SurfaceParam>,
  options?: { overridesScope?: boolean },
) {
  const params = new URLSearchParams({ surface })
  for (const [key, value] of Object.entries(extra ?? {})) {
    if (value === undefined || value === null || value === '') continue
    if (Array.isArray(value)) {
      for (const item of value) if (item) params.append(key, item)
      continue
    }
    params.append(key, String(value))
  }

  const includeScope = !options?.overridesScope && scope
  const query = params.toString()
  const { data, error, isLoading, mutate } = useSWR<{ surface: string; result: T }>(
    `/api/gst-intelligence/engines?${query}${includeScope ? `&${scope.slice(1)}` : ''}`,
    fetcher,
    { keepPreviousData: true },
  )
  return { result: data?.result as T | undefined, error, isLoading, refresh: () => void mutate() }
}

/** Posts to the deterministic calculation endpoint. */
export async function postCalculation(body: Record<string, unknown>, scope: string) {
  const response = await fetch(`/api/gst-intelligence/calculate${scope}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
  const payload = await response.json().catch(() => null)
  if (!response.ok) throw new Error(payload?.error ?? 'The calculation could not be completed')
  return payload
}

/** Posts to the AI research endpoint. */
export async function postResearch(body: Record<string, unknown>, scope: string) {
  const response = await fetch(`/api/gst-intelligence/research${scope}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
  const payload = await response.json().catch(() => null)
  if (!response.ok) throw new Error(payload?.error ?? 'The research run could not be completed')
  return payload
}

/** Reads stored rows of one registry entity (columns keyed by database column). */
export function useRecords<T = Record<string, unknown>>(entity: string, scope: string, extra: Record<string, string> = {}) {
  const params = new URLSearchParams({ entity, pageSize: '100', ...extra })
  const { data, error, isLoading, mutate } = useSWR<{ rows: T[]; total: number }>(
    `/api/gst-intelligence/records?${params.toString()}${scope ? `&${scope.slice(1)}` : ''}`,
    fetcher,
    { keepPreviousData: true },
  )
  return { rows: data?.rows ?? [], total: data?.total ?? 0, error, isLoading, refresh: () => void mutate() }
}

/** POSTs JSON or a form to a GST workflow route and returns the parsed body. */
export async function postGst<T = Record<string, unknown>>(path: string, body: Record<string, unknown> | FormData): Promise<T> {
  const isForm = typeof FormData !== 'undefined' && body instanceof FormData
  const response = await fetch(path, {
    method: 'POST',
    headers: isForm ? undefined : { 'content-type': 'application/json' },
    body: isForm ? body : JSON.stringify(body),
  })
  const payload = await response.json().catch(() => null)
  if (!response.ok) throw new Error(payload?.error ?? payload?.message ?? 'The request could not be completed')
  return payload as T
}

/** Plain list of warnings returned by an engine. */
export function warningList(warnings: string[] | undefined): string[] {
  return (warnings ?? []).filter(Boolean)
}
