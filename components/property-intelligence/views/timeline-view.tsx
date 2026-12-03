'use client'

import { useMemo, useState } from 'react'
import { CalendarRange, Clock, FileText, Filter, Gavel, History, ShieldCheck } from 'lucide-react'
import type { ViewContext } from '../workspace'
import { Badge, Button, Card, CardHeader, Empty, ErrorNotice, Loading, Metric, titleCase } from '../primitives'
import { useSurface } from './use-surface'

type TimelineEvent = {
  date: string
  category: string
  title: string
  detail: string
  source: string
  recordId: string | null
}

const CATEGORY_ICON: Record<string, typeof History> = {
  Ownership: ShieldCheck,
  Document: FileText,
  Approval: ShieldCheck,
  Litigation: Gavel,
  Status: History,
  Verification: ShieldCheck,
  Valuation: FileText,
}

/**
 * Menu 15 · Historical property timeline.
 *
 * One bitemporal sequence built from every dated record the property holds —
 * deeds, documents, approvals, status changes, verifications and litigation —
 * so the user can read what happened, in order, and jump to the source row.
 */
export function TimelineView({ context }: { context: ViewContext }) {
  const { companyId, propertyId, panel, onNavigate } = context
  const [category, setCategory] = useState('')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')

  const { data, error, isLoading, mutate } = useSurface<{ events: TimelineEvent[] }>('timeline', { companyId, propertyId })

  const events = data?.events ?? []
  const categories = useMemo(() => [...new Set(events.map((event) => event.category))].sort(), [events])

  const filtered = useMemo(() => events.filter((event) => {
    if (category && event.category !== category) return false
    const date = event.date.slice(0, 10)
    if (from && date < from) return false
    if (to && date > to) return false
    return true
  }), [events, category, from, to])

  const span = filtered.length > 0
    ? `${filtered[filtered.length - 1].date.slice(0, 4)} – ${filtered[0].date.slice(0, 4)}`
    : null

  if (!propertyId) {
    return (
      <Card>
        <Empty
          title="Select a property to read its history"
          body="The timeline is built from the dated records of one property. Choose the property in the scope bar above."
          icon={History}
        />
        <div className="flex justify-center pb-6">
          <Button variant="secondary" onClick={() => onNavigate('Company Selection & Property Master')}>Open property master</Button>
        </div>
      </Card>
    )
  }

  if (error) return <ErrorNotice message={error.message} onRetry={() => void mutate()} />
  if (isLoading && !data) return <Loading label="Building the timeline" />

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <Metric label="Events recorded" value={events.length} detail={span ? `Spanning ${span}` : 'No dated record yet'} icon={CalendarRange} />
        <Metric label="Categories" value={categories.length} detail="Ownership, documents, approvals, litigation" icon={Filter} />
        <Metric label="Showing" value={filtered.length} detail={category || from || to ? 'Filtered' : 'All events'} icon={Clock} />
        <Metric label="Panel" value={panel.split(' ')[0]} detail={panel} icon={History} />
      </div>

      <Card>
        <CardHeader
          title="Bitemporal history"
          subtitle="Ordered by when the event happened. Each entry names the record it came from."
          icon={History}
          action={
            <>
              <select value={category} onChange={(event) => setCategory(event.target.value)} aria-label="Filter by category" className="h-9 rounded-lg border border-slate-200 bg-white px-2.5 text-xs text-slate-600 outline-none focus:border-cyan-400">
                <option value="">All categories</option>
                {categories.map((item) => <option key={item} value={item}>{item}</option>)}
              </select>
              <input type="date" value={from} onChange={(event) => setFrom(event.target.value)} aria-label="From date" className="h-9 rounded-lg border border-slate-200 bg-white px-2.5 text-xs text-slate-600 outline-none focus:border-cyan-400" />
              <input type="date" value={to} onChange={(event) => setTo(event.target.value)} aria-label="To date" className="h-9 rounded-lg border border-slate-200 bg-white px-2.5 text-xs text-slate-600 outline-none focus:border-cyan-400" />
              {(category || from || to) && <Button variant="ghost" onClick={() => { setCategory(''); setFrom(''); setTo('') }}>Clear</Button>}
            </>
          }
        />
        {events.length === 0 ? (
          <Empty
            title="No dated events for this property"
            body="The timeline fills itself from deed execution dates, document dates, approval dates, status changes, verification dates and case filing dates. Record any of those and the history appears here."
            icon={History}
          />
        ) : filtered.length === 0 ? (
          <p className="px-5 py-8 text-center text-xs text-slate-500">No event matches these filters.</p>
        ) : (
          <ol className="relative px-5 py-5">
            <span className="absolute bottom-5 left-[34px] top-5 w-px bg-slate-200" aria-hidden="true" />
            {filtered.map((event, index) => {
              const Icon = CATEGORY_ICON[event.category] ?? History
              return (
                <li key={`${event.date}-${index}`} className="relative flex gap-4 pb-5 last:pb-0">
                  <span className="relative z-10 flex size-7 shrink-0 items-center justify-center rounded-full border border-slate-200 bg-white text-primary">
                    <Icon className="size-3.5" />
                  </span>
                  <div className="min-w-0 flex-1 rounded-xl border border-slate-200 bg-white p-3.5 transition hover:border-cyan-200">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-[11px] font-bold tabular-nums text-primary">{event.date.slice(0, 10)}</span>
                      <Badge tone="neutral">{event.category}</Badge>
                      <span className="text-[10px] text-slate-400">{titleCase(event.source)}</span>
                    </div>
                    <p className="mt-1.5 text-xs font-semibold text-[#102d4b]">{event.title}</p>
                    {event.detail && <p className="mt-1 text-[11px] leading-5 text-slate-500">{event.detail}</p>}
                  </div>
                </li>
              )
            })}
          </ol>
        )}
      </Card>
    </div>
  )
}
