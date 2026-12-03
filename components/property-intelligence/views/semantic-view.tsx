'use client'

import { useState } from 'react'
import useSWR from 'swr'
import { ArrowUpRight, FileText, Search } from 'lucide-react'
import type { ViewContext } from '../workspace'
import { Badge, Button, Card, CardHeader, Empty, ErrorNotice, Loading, inputClass, titleCase } from '../primitives'

const fetcher = (url: string) => fetch(url).then((response) => response.json())

/** The record sets a property question can be answered from. */
const SEARCHABLE = [
  { entity: 'document', label: 'Documents', titleField: 'title', detail: 'document_type', menu: 'Document Intelligence & RAG' },
  { entity: 'deed', label: 'Title chain links', titleField: 'document_number', detail: 'document_type', menu: 'Title Deed & Ownership Records' },
  { entity: 'knowledge_entity', label: 'Extracted entities', titleField: 'entity_name', detail: 'entity_type', menu: 'Document Intelligence & RAG' },
  { entity: 'owner', label: 'Owners', titleField: 'owner_name', detail: 'owner_type', menu: 'Title Deed & Ownership Records' },
  { entity: 'case', label: 'Litigation', titleField: 'case_number', detail: 'case_type', menu: 'Property Litigation & Disputes' },
  { entity: 'approval', label: 'Approvals', titleField: 'approval_number', detail: 'approval_type', menu: 'Planning & Drawing Approvals' },
  { entity: 'verification', label: 'Government verifications', titleField: 'verification_type', detail: 'result', menu: 'Government Land Records' },
  { entity: 'survey', label: 'Survey numbers', titleField: 'survey_number', detail: 'revenue_village', menu: 'Land Bank & Parcel Management' },
] as const

type Hit = { entity: string; entityLabel: string; id: string; title: string; detail: string; menu: string }

/**
 * Menu 05 · Semantic search.
 *
 * One question, answered across every record set that could hold the evidence.
 * Each hit names the entity and menu it came from, so a result is always
 * traceable back to the stored row rather than being an unattributed snippet.
 */
export function SemanticSearchView({ context }: { context: ViewContext }) {
  const { companyId, propertyId, onNavigate } = context
  const [query, setQuery] = useState('')
  const [submitted, setSubmitted] = useState('')

  const scope = new URLSearchParams()
  if (companyId) scope.set('companyId', companyId)
  if (propertyId) scope.set('propertyId', propertyId)

  const active = submitted.trim().length >= 2

  // One hook per searchable entity, always in the same order. The key is null
  // until a query is submitted, so SWR simply does not fire the request.
  const results = SEARCHABLE.map((source) => {
    const params = new URLSearchParams(scope)
    params.set('entity', source.entity)
    params.set('search', submitted.trim())
    params.set('pageSize', '20')
    return useSWR<{ rows: Record<string, unknown>[] }>(
      active ? `/api/property-intelligence/records?${params.toString()}` : null,
      fetcher,
      { keepPreviousData: true },
    )
  })

  const loading = results.some((result) => result.isLoading && !result.data)
  const failed = results.find((result) => result.error)

  const hits: Hit[] = active
    ? SEARCHABLE.flatMap((source, index) => (results[index].data?.rows ?? []).map((row) => ({
        entity: source.entity,
        entityLabel: source.label,
        id: String(row.id),
        title: titleCase(String(row[source.titleField] ?? '') || String(row.id).slice(0, 8)),
        detail: titleCase(String(row[source.detail] ?? '')),
        menu: source.menu,
      })))
    : []

  const grouped = hits.reduce<Record<string, Hit[]>>((accumulator, hit) => {
    const list = accumulator[hit.entityLabel] ?? []
    list.push(hit)
    accumulator[hit.entityLabel] = list
    return accumulator
  }, {})

  return (
    <div className="space-y-5">
      <Card>
        <CardHeader
          title="Search across every property record"
          subtitle={`One query across ${SEARCHABLE.length} record sets${propertyId ? ' for the selected property' : companyId ? ' for the selected company' : ' group-wide'}.`}
          icon={Search}
          action={<Badge tone={active ? 'info' : 'neutral'}>{active ? `${hits.length} hits` : 'Awaiting a query'}</Badge>}
        />
        <form
          onSubmit={(event) => { event.preventDefault(); setSubmitted(query) }}
          className="flex flex-col gap-3 p-5 sm:flex-row"
        >
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={(event) => { if (event.key === 'Enter' && event.nativeEvent.isComposing) event.preventDefault() }}
              placeholder="Sale deed, survey 112/2A, Sub-Registrar Chennai, injunction…"
              aria-label="Search property records"
              className={`${inputClass} pl-10`}
            />
          </div>
          <Button type="submit" variant="primary" disabled={query.trim().length < 2} className="h-10 shrink-0">Search records</Button>
        </form>
      </Card>

      {failed && <ErrorNotice message={failed.error instanceof Error ? failed.error.message : 'Search failed'} onRetry={() => void failed.mutate()} />}

      {!active ? (
        <Card>
          <Empty
            title="Ask for a document, a number, a party or a place"
            body="Search matches the stored text of every record set — titles, document numbers, authorities, party names, survey numbers and extracted entities — and tells you which menu owns each hit."
            icon={FileText}
          />
        </Card>
      ) : loading ? (
        <Loading label="Searching every record set" />
      ) : hits.length === 0 ? (
        <Card>
          <Empty title={`Nothing matches "${submitted}"`} body="Try a document number, a party name, a survey number or a shorter phrase. Records must exist in this scope to be found." icon={Search} />
        </Card>
      ) : (
        <div className="grid gap-4 xl:grid-cols-2">
          {Object.entries(grouped).map(([label, items]) => (
            <Card key={label}>
              <CardHeader
                title={label}
                subtitle={`${items.length} matching record${items.length === 1 ? '' : 's'}`}
                icon={FileText}
                action={<Button variant="ghost" onClick={() => onNavigate(items[0].menu)}>Open menu<ArrowUpRight className="size-3" /></Button>}
              />
              <ul className="divide-y divide-slate-50">
                {items.map((hit) => (
                  <li key={`${hit.entity}-${hit.id}`} className="flex items-center gap-3 px-5 py-3">
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-xs font-semibold text-[#173a5b]">{hit.title}</span>
                      <span className="mt-0.5 block truncate text-[10px] text-slate-400">{hit.detail || hit.entityLabel} · {hit.menu}</span>
                    </span>
                    <code className="shrink-0 rounded bg-slate-100 px-1.5 py-0.5 text-[9px] text-slate-500">{hit.id.slice(0, 8)}</code>
                  </li>
                ))}
              </ul>
            </Card>
          ))}
        </div>
      )}
    </div>
  )
}
