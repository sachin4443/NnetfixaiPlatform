'use client'

import { useState, type FormEvent } from 'react'
import useSWR from 'swr'
import {
  Building2, Layers, Paperclip, RefreshCw, Search, Sparkles, X,
} from 'lucide-react'
import { MessageDetail } from './message-detail'
import {
  Badge, Button, Card, CardHeader, Empty, ErrorNotice, Loading, ViewHeader, inputClass,
  priorityTone, statusTone, titleCase,
} from './primitives'
import { apiFetch, buildQuery, formatDateTime, formatRelative, type EmailMessage } from './types'

type SearchHit = EmailMessage & {
  matchType: 'hybrid' | 'semantic' | 'keyword'
  similarity: number | null
  matchedSection: string | null
  matchedExcerpt: string | null
}

type SearchResponse = {
  query: string
  planExplanation: string
  appliedFilters: Record<string, unknown>
  count: number
  results: SearchHit[]
  semanticHits: { messageId: string; subject: string; sender: string; sectionLabel: string; similarity: number; excerpt: string }[]
}

const MATCH_TONE = { hybrid: 'success', semantic: 'info', keyword: 'muted' } as const

/**
 * Search & discovery. Hybrid retrieval: keyword matching over message columns
 * plus semantic matching over indexed chunks, merged and ranked hybrid-first.
 * The route explains its own plan, which is surfaced verbatim so the user can see
 * why a result appeared.
 */
export function SearchView({ onNotice }: { onNotice: (message: string) => void }) {
  const [term, setTerm] = useState('')
  const [submitted, setSubmitted] = useState('')
  const [semantic, setSemantic] = useState(true)
  const [naturalLanguage, setNaturalLanguage] = useState(true)
  const [openId, setOpenId] = useState<string | null>(null)

  const enabled = submitted.trim().length > 0
  const query = buildQuery({ q: submitted, limit: 50, semantic, nl: naturalLanguage })
  const { data, error, isLoading, mutate } = useSWR<SearchResponse>(
    enabled ? `/api/email-intelligence/search${query}` : null, apiFetch, { keepPreviousData: true },
  )

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setSubmitted(term)
  }

  const results = data?.results ?? []
  const appliedEntries = Object.entries(data?.appliedFilters ?? {}).filter(([, value]) => value !== null && value !== undefined && value !== '')

  return (
    <div className="mx-auto max-w-[1200px] px-4 py-6 sm:px-7 lg:px-9">
      <ViewHeader
        eyebrow="V-INTEL MAIL · SEARCH & DISCOVERY"
        title="Search & discovery"
        description="Hybrid keyword and semantic search across every ingested email, its attachments and the indexed knowledge chunks."
      >
        <Button onClick={() => void mutate()} disabled={!enabled}><RefreshCw className="size-3.5" />Refresh</Button>
      </ViewHeader>

      <Card className="mb-5">
        <form onSubmit={submit} className="space-y-3 p-4">
          <div className="flex flex-col gap-2 sm:flex-row">
            <span className="relative flex flex-1 items-center">
              <Search className="pointer-events-none absolute left-3 size-4 text-slate-400" />
              <input
                value={term}
                onChange={(event) => setTerm(event.target.value)}
                placeholder="GST notice deadline, or: from finance@company.com about ITC mismatch"
                aria-label="Search emails"
                className={`${inputClass} h-11 w-full pl-10 text-sm`}
              />
              {term && (
                <button type="button" onClick={() => { setTerm(''); setSubmitted('') }} aria-label="Clear search" className="absolute right-3 rounded p-1 text-slate-400 hover:text-slate-600">
                  <X className="size-3.5" />
                </button>
              )}
            </span>
            <Button type="submit" variant="primary" className="h-11 px-5" disabled={!term.trim()}>
              <Search className="size-4" />Search
            </Button>
          </div>

          <div className="flex flex-wrap items-center gap-4">
            <label className="flex cursor-pointer items-center gap-2 text-[11px] font-semibold text-slate-600">
              <input type="checkbox" checked={semantic} onChange={(event) => setSemantic(event.target.checked)} className="size-3.5 accent-cyan-600" />
              Semantic matching
            </label>
            <label className="flex cursor-pointer items-center gap-2 text-[11px] font-semibold text-slate-600">
              <input type="checkbox" checked={naturalLanguage} onChange={(event) => setNaturalLanguage(event.target.checked)} className="size-3.5 accent-cyan-600" />
              Natural-language filters
            </label>
            <span className="text-[10px] text-slate-400">
              Natural language reads phrases like &ldquo;from&rdquo;, &ldquo;last month&rdquo; and &ldquo;with attachment&rdquo; into filters.
            </span>
          </div>
        </form>
      </Card>

      {!enabled && (
        <Card>
          <Empty
            title="Search the email knowledge base"
            body="Enter a phrase to run hybrid retrieval. Keyword matches and semantic matches are merged, with hybrid hits ranked first."
            icon={Search}
          />
        </Card>
      )}

      {enabled && error && <ErrorNotice message={error.message} onRetry={() => void mutate()} />}
      {enabled && isLoading && <Loading label="Searching" />}

      {enabled && data && (
        <>
          <Card className="mb-5 border-cyan-100 bg-cyan-50/30">
            <div className="p-4">
              <div className="mb-1.5 flex items-center gap-2">
                <Sparkles className="size-3.5 text-primary" />
                <h2 className="text-[11px] font-bold uppercase tracking-wider text-primary">Retrieval plan</h2>
                <Badge tone="info" className="ml-auto">{data.count} result(s)</Badge>
              </div>
              <p className="text-xs leading-5 text-slate-600">{data.planExplanation}</p>
              {appliedEntries.length > 0 && (
                <div className="mt-2.5 flex flex-wrap gap-1.5">
                  {appliedEntries.map(([key, value]) => (
                    <Badge key={key} tone="muted">
                      {titleCase(key)}: {Array.isArray(value) ? value.join(', ') : String(value)}
                    </Badge>
                  ))}
                </div>
              )}
            </div>
          </Card>

          {results.length === 0 ? (
            <Card>
              <Empty
                title="No matches"
                body="Nothing matched this query within your category scope. Try broader wording, or disable semantic matching to search keywords only."
                icon={Search}
              />
            </Card>
          ) : (
            <Card>
              <CardHeader title="Results" subtitle="Ranked hybrid first, then by semantic similarity, then by recency" icon={Layers} />
              <ul className="divide-y divide-slate-100">
                {results.map((hit) => (
                  <li key={hit.id}>
                    <div
                      className="cursor-pointer px-5 py-4 transition hover:bg-slate-50"
                      onClick={() => setOpenId(hit.id)}
                      role="button"
                      tabIndex={0}
                      onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); setOpenId(hit.id) } }}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-[13px] font-semibold text-[#102d4b]">{hit.subject || '(no subject)'}</p>
                          <p className="mt-0.5 truncate text-[11px] text-slate-500">
                            {hit.senderName || hit.sender} · {formatDateTime(hit.receivedAt)} ({formatRelative(hit.receivedAt)})
                          </p>
                        </div>
                        <div className="flex shrink-0 items-center gap-1.5">
                          <Badge tone={MATCH_TONE[hit.matchType]}>{titleCase(hit.matchType)}</Badge>
                          {hit.similarity !== null && <Badge tone="muted">{Math.round(hit.similarity * 100)}%</Badge>}
                        </div>
                      </div>

                      {hit.matchedExcerpt && (
                        <p className="mt-2 border-l-2 border-cyan-200 pl-2.5 text-[11px] leading-5 text-slate-600 italic">
                          {hit.matchedExcerpt}
                        </p>
                      )}
                      {!hit.matchedExcerpt && hit.preview && (
                        <p className="mt-2 line-clamp-2 text-[11px] leading-5 text-slate-500">{hit.preview}</p>
                      )}

                      <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                        <Badge tone={priorityTone(hit.priority)}>{hit.priority}</Badge>
                        <Badge tone="info">{hit.category}</Badge>
                        <Badge>{hit.department}</Badge>
                        {hit.companyName && <Badge tone="muted"><Building2 className="size-2.5" />{hit.companyName}</Badge>}
                        {hit.hasAttachments && <Badge tone="muted"><Paperclip className="size-2.5" />{hit.attachmentCount}</Badge>}
                        {hit.securityStatus !== 'safe' && <Badge tone={statusTone(hit.securityStatus)}>{titleCase(hit.securityStatus)}</Badge>}
                        {hit.matchedSection && <Badge tone="muted">{hit.matchedSection}</Badge>}
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            </Card>
          )}

          {data.semanticHits.length > 0 && (
            <Card className="mt-5">
              <CardHeader title="Semantic chunk matches" subtitle="Closest indexed passages, independent of the merged ranking" icon={Sparkles} />
              <ul className="divide-y divide-slate-100">
                {data.semanticHits.map((hit) => (
                  <li key={`${hit.messageId}-${hit.sectionLabel}`} className="px-5 py-3.5">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="truncate text-xs font-semibold text-[#173a5b]">{hit.subject}</p>
                        <p className="mt-0.5 text-[10px] text-slate-400">{hit.sender} · {hit.sectionLabel}</p>
                      </div>
                      <Badge tone="info">{Math.round(hit.similarity * 100)}%</Badge>
                    </div>
                    <p className="mt-1.5 text-[11px] leading-5 text-slate-500">{hit.excerpt}</p>
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </>
      )}

      {openId && (
        <MessageDetail
          messageId={openId}
          onClose={() => setOpenId(null)}
          onChanged={() => void mutate()}
          onNotice={onNotice}
        />
      )}
    </div>
  )
}
