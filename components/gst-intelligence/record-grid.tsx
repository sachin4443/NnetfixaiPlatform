'use client'
import { Can } from '@/components/permissions-provider'

import { useEffect, useMemo, useState } from 'react'
import useSWR from 'swr'
import { ChevronLeft, ChevronRight, Download, Pencil, Plus, Search, Trash2, X } from 'lucide-react'
import type { EntitySpec, FieldSpec } from '@/lib/gst-intelligence/registry'
import { Badge, Button, Card, CardHeader, Empty, ErrorNotice, Field, Loading, inputClass } from './primitives'

export type LookupOption = { id: string; label: string; companyId: string | null; jurisdictionCode: string | null }
export type Lookups = Record<string, LookupOption[]>

type ListResponse = {
  rows: Record<string, unknown>[]
  total: number
  page: number
  pageSize: number
  pages: number
}

const fetcher = (url: string) => fetch(url).then((response) => response.json().then((body) => {
  if (!response.ok) throw new Error(body?.error ?? 'Request failed')
  return body
}))

/** Columns shown in the grid before the record drawer takes over. */
const VISIBLE_COLUMNS = 6

function displayValue(field: FieldSpec, value: unknown, lookups: Lookups): string {
  if (value === null || value === undefined || value === '') return '—'
  if (field.type === 'boolean') return value === true || value === 't' ? 'Yes' : 'No'
  if (field.type === 'json') {
    if (typeof value === 'object') {
      const keys = Object.keys(value as object)
      return keys.length === 0 ? '—' : `${keys.length} entr${keys.length === 1 ? 'y' : 'ies'}`
    }
    return String(value)
  }
  if (field.type === 'reference') {
    const options = lookups[field.ref ?? ''] ?? []
    return options.find((option) => option.id === String(value))?.label ?? String(value).slice(0, 8)
  }
  if (field.type === 'date') return String(value).slice(0, 10)
  if (field.type === 'number') return Number(value).toLocaleString('en-IN', { maximumFractionDigits: 2 })
  return String(value)
}

function RecordForm({ entity, record, lookups, companyId, jurisdictionCode, onClose, onSaved, onNotice }: {
  entity: EntitySpec
  record: Record<string, unknown> | null
  lookups: Lookups
  companyId: string | null
  jurisdictionCode: string | null
  onClose: () => void
  onSaved: () => void
  onNotice: (message: string) => void
}) {
  const [values, setValues] = useState<Record<string, unknown>>(() => {
    const initial: Record<string, unknown> = {}
    for (const field of entity.columns) {
      const existing = record?.[field.column]
      initial[field.key] = existing === null || existing === undefined ? '' : existing
    }
    return initial
  })
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const groups = useMemo(() => {
    const order: string[] = []
    const buckets = new Map<string, FieldSpec[]>()
    for (const field of entity.columns) {
      // company_id and jurisdiction_code are supplied by the workspace selectors.
      if (field.column === 'company_id' || field.column === 'jurisdiction_code') continue
      const group = field.group ?? 'Details'
      if (!buckets.has(group)) {
        buckets.set(group, [])
        order.push(group)
      }
      buckets.get(group)!.push(field)
    }
    return order.map((group) => ({ group, fields: buckets.get(group)! }))
  }, [entity])

  const set = (key: string, value: unknown) => setValues((previous) => ({ ...previous, [key]: value }))

  async function submit(event: React.FormEvent) {
    event.preventDefault()
    setSaving(true)
    setError(null)

    const payload: Record<string, unknown> = {}
    for (const field of entity.columns) {
      if (field.column === 'company_id') {
        if (companyId) payload.companyId = companyId
        continue
      }
      if (field.column === 'jurisdiction_code') {
        if (jurisdictionCode) payload.jurisdictionCode = jurisdictionCode
        continue
      }
      const raw = values[field.key]
      if (raw === '' || raw === null || raw === undefined) {
        payload[field.key] = null
        continue
      }
      if (field.type === 'boolean') {
        payload[field.key] = raw === true || raw === 'true' || raw === 'on'
        continue
      }
      if (field.type === 'json') {
        try {
          payload[field.key] = typeof raw === 'string' ? JSON.parse(raw) : raw
        } catch {
          setSaving(false)
          setError(`${field.label} must contain valid JSON.`)
          return
        }
        continue
      }
      payload[field.key] = raw
    }

    const scope = new URLSearchParams()
    if (companyId) scope.set('companyId', companyId)
    if (jurisdictionCode) scope.set('jurisdictionCode', jurisdictionCode)
    const query = scope.toString() ? `?${scope.toString()}` : ''

    const url = record?.id
      ? `/api/gst-intelligence/records/${entity.key}/${String(record.id)}${query}`
      : `/api/gst-intelligence/records${query}`
    const response = await fetch(url, {
      method: record?.id ? 'PATCH' : 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(record?.id ? payload : { entity: entity.key, data: payload }),
    })
    const body = await response.json().catch(() => null)
    setSaving(false)

    if (!response.ok) {
      const details = body?.details
      setError(Array.isArray(details) && details.length > 0 ? details.join(' · ') : body?.error ?? 'Could not save the record')
      return
    }

    onNotice(`${entity.singular} ${record?.id ? 'updated' : 'created'} and stored in PostgreSQL.`)
    onSaved()
    onClose()
  }

  const blocked = (entity.scope === 'company' && !companyId) || (entity.scope === 'jurisdiction' && !jurisdictionCode)

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-[#08233f]/30 p-4 backdrop-blur-sm" role="dialog" aria-modal="true" aria-label={`${record ? 'Edit' : 'New'} ${entity.singular.toLowerCase()}`}>
      <form onSubmit={submit} className="my-6 w-full max-w-4xl rounded-2xl border border-slate-200 bg-white shadow-[0_24px_60px_rgba(8,35,63,0.22)]">
        <div className="flex items-start justify-between gap-4 border-b border-slate-100 px-6 py-4">
          <div>
            <h2 className="text-sm font-bold text-[#102d4b]">{record ? `Edit ${entity.singular}` : `New ${entity.singular}`}</h2>
            <p className="mt-0.5 text-[11px] text-slate-500">{entity.label} · stored in <code className="rounded bg-slate-100 px-1 py-0.5 text-[10px]">{entity.table}</code></p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="rounded-lg p-2 text-slate-400 transition hover:bg-slate-100 hover:text-slate-600"><X className="size-4" /></button>
        </div>

        <div className="max-h-[65vh] space-y-6 overflow-y-auto px-6 py-5">
          {entity.scope !== 'national' && (
            <div className="rounded-lg border border-cyan-100 bg-cyan-50/50 px-4 py-3 text-[11px] leading-4 text-cyan-900">
              {entity.scope === 'jurisdiction'
                ? `This record is keyed to the jurisdiction selected above${jurisdictionCode ? '' : ' — choose a jurisdiction before saving'}.`
                : `This record is scoped to the company selected above${companyId ? '' : ' — choose a company before saving'}.`}
            </div>
          )}

          {groups.map(({ group, fields }) => (
            <fieldset key={group}>
              <legend className="mb-3 text-[10px] font-bold uppercase tracking-[0.16em] text-primary">{group}</legend>
              <div className="grid gap-4 md:grid-cols-2">
                {fields.map((field) => {
                  const wide = field.type === 'textarea' || field.type === 'json'
                  const control = () => {
                    if (field.type === 'select') {
                      return (
                        <select value={String(values[field.key] ?? '')} onChange={(event) => set(field.key, event.target.value)} className={inputClass} required={field.required}>
                          <option value="">Not specified</option>
                          {(field.options ?? []).map((option) => <option key={option} value={option}>{option.replaceAll('_', ' ')}</option>)}
                        </select>
                      )
                    }
                    if (field.type === 'boolean') {
                      return (
                        <select value={values[field.key] === '' ? '' : values[field.key] === true || values[field.key] === 'true' || values[field.key] === 't' ? 'true' : 'false'} onChange={(event) => set(field.key, event.target.value === '' ? '' : event.target.value === 'true')} className={inputClass}>
                          <option value="">Not specified</option>
                          <option value="true">Yes</option>
                          <option value="false">No</option>
                        </select>
                      )
                    }
                    if (field.type === 'reference') {
                      const options = (lookups[field.ref ?? ''] ?? []).filter((option) =>
                        (!companyId || !option.companyId || option.companyId === companyId) &&
                        (!jurisdictionCode || !option.jurisdictionCode || option.jurisdictionCode === jurisdictionCode))
                      return (
                        <select value={String(values[field.key] ?? '')} onChange={(event) => set(field.key, event.target.value)} className={inputClass} required={field.required}>
                          <option value="">Not linked</option>
                          {options.map((option) => <option key={option.id} value={option.id}>{option.label || option.id.slice(0, 8)}</option>)}
                        </select>
                      )
                    }
                    if (field.type === 'textarea' || field.type === 'json') {
                      return (
                        <textarea
                          value={String(values[field.key] ?? '')}
                          onChange={(event) => set(field.key, event.target.value)}
                          rows={field.type === 'json' ? 4 : 3}
                          placeholder={field.type === 'json' ? '{ "key": "value" }' : undefined}
                          className={`${inputClass} h-auto py-2 leading-5`}
                          required={field.required}
                        />
                      )
                    }
                    return (
                      <input
                        type={field.type === 'number' ? 'number' : field.type === 'date' ? 'date' : 'text'}
                        step={field.type === 'number' ? field.step ?? 'any' : undefined}
                        value={String(values[field.key] ?? '')}
                        onChange={(event) => set(field.key, event.target.value)}
                        className={inputClass}
                        required={field.required}
                      />
                    )
                  }
                  return (
                    <Field key={field.column} label={field.required ? `${field.label} *` : field.label} hint={field.hint} className={wide ? 'md:col-span-2' : undefined}>
                      {control()}
                    </Field>
                  )
                })}
              </div>
            </fieldset>
          ))}

          {error && <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-[11px] leading-5 text-rose-800">{error}</p>}
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-slate-100 px-6 py-4">
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" disabled={saving || blocked}>
            {saving ? 'Saving…' : record ? 'Save changes' : `Create ${entity.singular.toLowerCase()}`}
          </Button>
        </div>
      </form>
    </div>
  )
}

/**
 * The generic record surface for every entity in the GST field dictionary.
 *
 * Columns, fieldsets, closed vocabularies, mandatory flags, scope enforcement
 * and CSV export all come from the registry, so a new entity appears in the UI
 * the moment it is declared — no per-table screen is hand-written.
 */
export function RecordGrid({ entities, companyId, jurisdictionCode, lookups, onNotice }: {
  entities: EntitySpec[]
  companyId: string | null
  jurisdictionCode: string | null
  lookups: Lookups
  onNotice: (message: string) => void
}) {
  const [activeKey, setActiveKey] = useState(entities[0]?.key ?? '')
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(1)
  const [sort, setSort] = useState<string | undefined>()
  const [direction, setDirection] = useState<'asc' | 'desc'>('desc')
  const [editing, setEditing] = useState<Record<string, unknown> | 'new' | null>(null)
  const [confirmDelete, setConfirmDelete] = useState<Record<string, unknown> | null>(null)

  const entity = entities.find((item) => item.key === activeKey) ?? entities[0]

  useEffect(() => {
    setActiveKey(entities[0]?.key ?? '')
    setPage(1)
    setSort(undefined)
  }, [entities])

  useEffect(() => { setPage(1) }, [search, activeKey, companyId, jurisdictionCode])

  const params = new URLSearchParams({ entity: entity?.key ?? '', page: String(page), pageSize: '25' })
  if (companyId) params.set('companyId', companyId)
  if (jurisdictionCode) params.set('jurisdictionCode', jurisdictionCode)
  if (search.trim()) params.set('search', search.trim())
  if (sort) params.set('sort', sort)
  params.set('direction', direction)

  const { data, error, isLoading, mutate } = useSWR<ListResponse>(entity ? `/api/gst-intelligence/records?${params.toString()}` : null, fetcher, { keepPreviousData: true })

  if (!entity) return <Empty title="No records in this submenu" body="This submenu has no database entity of its own. Choose another submenu from the rail above." />

  const visibleColumns = entity.columns.filter((field) => !['company_id', 'jurisdiction_code', 'owner_user_id'].includes(field.column)).slice(0, VISIBLE_COLUMNS)
  const blocked = (entity.scope === 'company' && !companyId) || (entity.scope === 'jurisdiction' && !jurisdictionCode)
  const exportUrl = `/api/gst-intelligence/export?${params.toString()}`

  async function remove() {
    if (!confirmDelete?.id) return
    const response = await fetch(`/api/gst-intelligence/records/${entity!.key}/${String(confirmDelete.id)}`, { method: 'DELETE' })
    const body = await response.json().catch(() => null)
    setConfirmDelete(null)
    if (!response.ok) {
      onNotice(body?.error ?? 'Could not delete the record')
      return
    }
    onNotice(`${entity!.singular} deleted.`)
    void mutate()
  }

  return (
    <div className="space-y-4">
      {entities.length > 1 && (
        <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Record types in this submenu">
          {entities.map((item) => (
            <button
              key={item.key}
              role="tab"
              aria-selected={item.key === entity.key}
              onClick={() => setActiveKey(item.key)}
              className={`rounded-lg px-3 py-1.5 text-[11px] font-semibold transition ${item.key === entity.key ? 'bg-primary text-white' : 'border border-slate-200 bg-white text-slate-500 hover:bg-slate-50'}`}
            >
              {item.label}
            </button>
          ))}
        </div>
      )}

      <Card>
        <CardHeader
          title={entity.label}
          subtitle={entity.systemManaged ?? `${entity.singular} records stored in ${entity.table}. Scope: ${entity.scope}.`}
          action={
            <>
              <div className="relative hidden sm:block">
                <Search className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-slate-400" />
                <input
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  placeholder={`Search ${entity.label.toLowerCase()}`}
                  aria-label={`Search ${entity.label}`}
                  className="h-9 w-56 rounded-lg border border-slate-200 bg-[#f8fbfd] pl-9 pr-3 text-xs outline-none transition focus:border-cyan-400 focus:ring-4 focus:ring-cyan-500/10"
                />
              </div>
              <a href={exportUrl} download className="inline-flex h-9 items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-600 transition hover:bg-slate-50">
                <Download className="size-3.5" />CSV
              </a>
              {!entity.readOnly && !entity.systemManaged && (
                <Button variant="primary" onClick={() => setEditing('new')} disabled={blocked}>
                  <Plus className="size-3.5" />New {entity.singular.toLowerCase()}
                </Button>
              )}
            </>
          }
        />

        {entity.systemManaged && (
          <div className="border-b border-slate-100 bg-cyan-50/40 px-5 py-3 text-[11px] leading-4 text-cyan-900">
            <Badge tone="info">Engine output</Badge>
            <span className="ml-2">{entity.systemManaged}</span>
          </div>
        )}

        {blocked && (
          <div className="border-b border-slate-100 bg-amber-50/60 px-5 py-3 text-[11px] leading-4 text-amber-900">
            {entity.scope === 'jurisdiction'
              ? `Select a jurisdiction above to read and create ${entity.label.toLowerCase()}. Every record in this entity is keyed to one state or union territory.`
              : `Select a company above to read and create ${entity.label.toLowerCase()}. Every record in this entity is scoped to one company.`}
          </div>
        )}

        {error ? (
          <div className="p-5"><ErrorNotice message={error instanceof Error ? error.message : 'Could not load records'} onRetry={() => void mutate()} /></div>
        ) : isLoading && !data ? (
          <Loading label={`Loading ${entity.label.toLowerCase()}`} />
        ) : !data || data.rows.length === 0 ? (
          <Empty
            title={`No ${entity.label.toLowerCase()} yet`}
            body={blocked ? 'Choose a scope above to see its records.' : search ? 'No record matches this search.' : `Create the first ${entity.singular.toLowerCase()} to start building this record set.`}
          />
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[720px] text-left">
                <thead>
                  <tr className="border-b border-slate-100 text-[10px] uppercase tracking-[0.13em] text-slate-400">
                    {visibleColumns.map((field) => (
                      <th key={field.column} className="px-4 py-3 font-semibold">
                        <button
                          onClick={() => {
                            if (sort === field.column) setDirection(direction === 'asc' ? 'desc' : 'asc')
                            else { setSort(field.column); setDirection('desc') }
                          }}
                          className="inline-flex items-center gap-1 transition hover:text-slate-600"
                          aria-label={`Sort by ${field.label}`}
                        >
                          {field.label}
                          {sort === field.column && <span className="text-primary">{direction === 'asc' ? '↑' : '↓'}</span>}
                        </button>
                      </th>
                    ))}
                    <th className="px-4 py-3 font-semibold"><span className="sr-only">Actions</span></th>
                  </tr>
                </thead>
                <tbody>
                  {data.rows.map((row) => (
                    <tr key={String(row.id)} className="border-b border-slate-50 text-xs text-[#173a5b] last:border-0 hover:bg-slate-50/70">
                      {visibleColumns.map((field, index) => (
                        <td key={field.column} className={`px-4 py-3 ${index === 0 ? 'font-semibold' : 'text-slate-600'}`}>
                          <span className="line-clamp-2 max-w-[220px]">{displayValue(field, row[field.column], lookups)}</span>
                        </td>
                      ))}
                      <td className="px-4 py-3">
                        <div className="flex items-center justify-end gap-1">
                          <button onClick={() => setEditing(row)} aria-label={`Edit ${entity.singular}`} className="rounded-md p-1.5 text-slate-400 transition hover:bg-cyan-50 hover:text-primary"><Pencil className="size-3.5" /></button>
                          {!entity.readOnly && !entity.systemManaged && (
                            <Can surface="GST notices & filings" action="delete"><button onClick={() => setConfirmDelete(row)} aria-label={`Delete ${entity.singular}`} className="rounded-md p-1.5 text-slate-400 transition hover:bg-rose-50 hover:text-rose-600"><Trash2 className="size-3.5" /></button></Can>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 px-5 py-3">
              <p className="text-[11px] text-slate-400">
                Showing {(data.page - 1) * data.pageSize + 1}–{Math.min(data.page * data.pageSize, data.total)} of {data.total} {entity.label.toLowerCase()}
              </p>
              <div className="flex items-center gap-1">
                <button onClick={() => setPage((current) => Math.max(1, current - 1))} disabled={data.page <= 1} aria-label="Previous page" className="rounded-lg border border-slate-200 p-1.5 text-slate-500 transition hover:bg-slate-50 disabled:opacity-40"><ChevronLeft className="size-3.5" /></button>
                <span className="px-2 text-[11px] font-semibold tabular-nums text-slate-500">{data.page} / {data.pages}</span>
                <button onClick={() => setPage((current) => Math.min(data.pages, current + 1))} disabled={data.page >= data.pages} aria-label="Next page" className="rounded-lg border border-slate-200 p-1.5 text-slate-500 transition hover:bg-slate-50 disabled:opacity-40"><ChevronRight className="size-3.5" /></button>
              </div>
            </div>
          </>
        )}
      </Card>

      {editing !== null && (
        <RecordForm
          entity={entity}
          record={editing === 'new' ? null : editing}
          lookups={lookups}
          companyId={companyId}
          jurisdictionCode={jurisdictionCode}
          onClose={() => setEditing(null)}
          onSaved={() => void mutate()}
          onNotice={onNotice}
        />
      )}

      {confirmDelete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#08233f]/30 p-4 backdrop-blur-sm" role="dialog" aria-modal="true" aria-label="Confirm deletion">
          <div className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-6 shadow-[0_24px_60px_rgba(8,35,63,0.22)]">
            <h2 className="text-sm font-bold text-[#102d4b]">Delete this {entity.singular.toLowerCase()}?</h2>
            <p className="mt-2 text-[11px] leading-5 text-slate-500">
              The record is removed from <code className="rounded bg-slate-100 px-1 py-0.5 text-[10px]">{entity.table}</code>. Records that other
              entities reference cannot be deleted until those references are removed.
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <Button variant="ghost" onClick={() => setConfirmDelete(null)}>Keep record</Button>
              <Button variant="danger" onClick={() => void remove()}>Delete</Button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
