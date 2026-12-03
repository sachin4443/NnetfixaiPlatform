'use client'

import { useMemo, useState } from 'react'
import useSWR from 'swr'
import {
  Background, BackgroundVariant, Controls, ReactFlow, type Edge, type Node,
} from '@xyflow/react'
import '@xyflow/react/dist/style.css'
import { AlertTriangle, CheckCircle2, FileText, GitCommitVertical, Link2Off, Search, Share2 } from 'lucide-react'
import type { ViewContext } from '../workspace'
import { Badge, Button, Card, CardHeader, Empty, ErrorNotice, Loading, Metric, approvalTone, severityTone, titleCase } from '../primitives'
import { useSurface } from './use-surface'

const fetcher = (url: string) => fetch(url).then((response) => response.json())

type DeedRow = {
  id: string
  sequence_number: number | string | null
  document_type: string | null
  document_number: string | null
  registration_year: string | number | null
  sro: string | null
  execution_date: string | null
  seller_name: string | null
  purchaser_name: string | null
  parent_document_reference: string | null
  previous_link_id: string | null
  extent_conveyed: number | string | null
  extent_retained: number | string | null
  extent_unit: string | null
  consideration: number | string | null
  nature_of_transfer: string | null
  document_id: string | null
  authenticity_status: string | null
  verification_status: string | null
}

type Contradiction = { left: string; right: string; detail: string; severity: 'High' | 'Medium' | 'Low' }

type Gap = { link: DeedRow; reasons: string[] }

/**
 * Menu 12 · Ownership chain and title search.
 *
 * Reads the stored title chain links and answers the four questions a title
 * search actually turns on: is the chain continuous, does each link's seller
 * match the previous purchaser, is every link backed by a document, and do
 * independent records contradict each other.
 */
export function TitleSearchView({ context }: { context: ViewContext }) {
  const { companyId, propertyId, panel, onNavigate } = context
  const [query, setQuery] = useState('')

  const params = new URLSearchParams({ entity: 'deed', pageSize: '300', sort: 'sequence_number', direction: 'asc' })
  if (companyId) params.set('companyId', companyId)
  if (propertyId) params.set('propertyId', propertyId)

  const deeds = useSWR<{ rows: DeedRow[] }>(propertyId ? `/api/property-intelligence/records?${params.toString()}` : null, fetcher, { keepPreviousData: true })
  const contradictions = useSurface<{ contradictions: Contradiction[] }>('contradictions', { companyId, propertyId })

  const rows = deeds.data?.rows ?? []

  const chain = useMemo(() => {
    const ordered = [...rows].sort((a, b) => (Number(a.sequence_number ?? 0) || 0) - (Number(b.sequence_number ?? 0) || 0))
    const breaks: { index: number; expected: string; actual: string }[] = []
    for (let index = 1; index < ordered.length; index += 1) {
      const previousPurchaser = (ordered[index - 1].purchaser_name ?? '').trim().toLowerCase()
      const currentSeller = (ordered[index].seller_name ?? '').trim().toLowerCase()
      if (previousPurchaser && currentSeller && previousPurchaser !== currentSeller) {
        breaks.push({ index, expected: ordered[index - 1].purchaser_name ?? '', actual: ordered[index].seller_name ?? '' })
      }
    }
    return { ordered, breaks }
  }, [rows])

  const gaps: Gap[] = useMemo(() => chain.ordered
    .map((link) => {
      const reasons: string[] = []
      if (!link.document_id) reasons.push('No document file attached to this link')
      if (!link.document_number) reasons.push('No registration number recorded')
      if (!link.sro) reasons.push('Sub-Registrar Office not recorded')
      if (!link.execution_date) reasons.push('Execution date missing')
      if (!link.parent_document_reference && Number(link.sequence_number ?? 0) > 1) reasons.push('No parent document reference linking it to the previous deed')
      if (link.verification_status !== 'Verified against original') reasons.push(`Authenticity is "${titleCase(link.verification_status)}", not verified against the original`)
      return { link, reasons }
    })
    .filter((entry) => entry.reasons.length > 0), [chain])

  const graph = useMemo(() => {
    const nodes: Node[] = []
    const edges: Edge[] = []
    chain.ordered.forEach((link, index) => {
      const y = index * 132
      const broken = chain.breaks.some((item) => item.index === index)
      nodes.push({
        id: `seller-${link.id}`,
        position: { x: 0, y },
        data: { label: link.seller_name || 'Seller not recorded' },
        style: nodeStyle(broken ? 'danger' : 'neutral'),
      })
      nodes.push({
        id: `buyer-${link.id}`,
        position: { x: 300, y },
        data: { label: link.purchaser_name || 'Purchaser not recorded' },
        style: nodeStyle('info'),
      })
      edges.push({
        id: `transfer-${link.id}`,
        source: `seller-${link.id}`,
        target: `buyer-${link.id}`,
        label: `${titleCase(link.document_type)}${link.document_number ? ` · ${link.document_number}` : ''}`,
        labelStyle: { fontSize: 10, fill: '#475569' },
        style: { stroke: broken ? '#e11d48' : '#08aac8', strokeWidth: 1.6 },
      })
      if (index > 0) {
        edges.push({
          id: `link-${link.id}`,
          source: `buyer-${chain.ordered[index - 1].id}`,
          target: `seller-${link.id}`,
          label: broken ? 'Break in chain' : 'Continues',
          labelStyle: { fontSize: 10, fill: broken ? '#e11d48' : '#059669' },
          style: { stroke: broken ? '#e11d48' : '#10b981', strokeWidth: 1.4, strokeDasharray: broken ? '4 3' : undefined },
        })
      }
    })
    return { nodes, edges }
  }, [chain])

  if (!propertyId) {
    return (
      <Card>
        <Empty
          title="Select a property to run its title search"
          body="The ownership chain is built from the title chain links stored for one property. Choose the property in the scope bar above."
          icon={GitCommitVertical}
        />
        <div className="flex justify-center pb-6">
          <Button variant="secondary" onClick={() => onNavigate('Company Selection & Property Master')}>Open property master</Button>
        </div>
      </Card>
    )
  }

  if (deeds.error) return <ErrorNotice message="Could not load the title chain" onRetry={() => void deeds.mutate()} />
  if (deeds.isLoading && !deeds.data) return <Loading label="Loading the ownership chain" />

  const filtered = query.trim()
    ? chain.ordered.filter((link) => [link.document_number, link.seller_name, link.purchaser_name, link.sro, link.document_type].some((value) => String(value ?? '').toLowerCase().includes(query.trim().toLowerCase())))
    : chain.ordered

  const currentOwner = chain.ordered.length > 0 ? chain.ordered[chain.ordered.length - 1].purchaser_name : null
  const matrix = contradictions.data?.contradictions ?? []

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <Metric label="Chain links" value={chain.ordered.length} detail={currentOwner ? `Current owner: ${currentOwner}` : 'No link recorded'} icon={GitCommitVertical} />
        <Metric label="Continuity breaks" value={chain.breaks.length} detail="Seller does not match previous purchaser" icon={AlertTriangle} tone={chain.breaks.length > 0 ? 'danger' : 'success'} />
        <Metric label="Links with gaps" value={gaps.length} detail="Missing document, number or verification" icon={Link2Off} tone={gaps.length > 0 ? 'warning' : 'success'} />
        <Metric label="Contradictions" value={matrix.length} detail="Independent records that disagree" icon={Search} tone={matrix.length > 0 ? 'danger' : 'success'} />
      </div>

      <Card>
        <CardHeader
          title="Title search"
          subtitle={`Panel · ${panel}. Every registered transfer held for this property, in sequence.`}
          icon={FileText}
          action={
            <>
              <div className="relative hidden sm:block">
                <Search className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-slate-400" />
                <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Document number, party, SRO" aria-label="Search the title chain" className="h-9 w-56 rounded-lg border border-slate-200 bg-[#f8fbfd] pl-9 pr-3 text-xs outline-none transition focus:border-cyan-400 focus:ring-4 focus:ring-cyan-500/10" />
              </div>
              <Button variant="secondary" onClick={() => onNavigate('Title Deed & Ownership Records')}>Manage links</Button>
            </>
          }
        />
        {chain.ordered.length === 0 ? (
          <Empty
            title="No title chain links recorded"
            body="Add the mother deed first, then each subsequent transfer in sequence. The continuity check, the ownership graph and the due diligence report all read these rows."
            icon={GitCommitVertical}
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[940px] text-left">
              <thead>
                <tr className="border-b border-slate-100 text-[10px] uppercase tracking-[0.13em] text-slate-400">
                  <th className="px-5 py-3 font-semibold">#</th>
                  <th className="px-3 py-3 font-semibold">Document</th>
                  <th className="px-3 py-3 font-semibold">Seller</th>
                  <th className="px-3 py-3 font-semibold">Purchaser</th>
                  <th className="px-3 py-3 font-semibold">Extent</th>
                  <th className="px-3 py-3 font-semibold">SRO / year</th>
                  <th className="px-5 py-3 font-semibold">Verification</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((link) => {
                  const index = chain.ordered.findIndex((item) => item.id === link.id)
                  const broken = chain.breaks.some((item) => item.index === index)
                  return (
                    <tr key={link.id} className={`border-b border-slate-50 text-xs text-[#173a5b] last:border-0 hover:bg-slate-50/70 ${broken ? 'bg-rose-50/40' : ''}`}>
                      <td className="px-5 py-3 font-bold tabular-nums text-slate-400">{link.sequence_number ?? index + 1}</td>
                      <td className="px-3 py-3">
                        <span className="block font-semibold">{titleCase(link.document_type)}</span>
                        <span className="mt-0.5 block text-[10px] text-slate-400">{link.document_number || 'No number'} · {link.execution_date ? String(link.execution_date).slice(0, 10) : 'No date'}</span>
                      </td>
                      <td className="px-3 py-3 text-slate-600">{link.seller_name || '—'}</td>
                      <td className="px-3 py-3 text-slate-600">{link.purchaser_name || '—'}</td>
                      <td className="px-3 py-3 tabular-nums text-slate-600">
                        {link.extent_conveyed ? `${Number(link.extent_conveyed).toLocaleString('en-IN')} ${titleCase(link.extent_unit)}` : '—'}
                        {link.extent_retained ? <span className="mt-0.5 block text-[10px] text-slate-400">Retained {Number(link.extent_retained).toLocaleString('en-IN')}</span> : null}
                      </td>
                      <td className="px-3 py-3 text-slate-600">{[link.sro, link.registration_year].filter(Boolean).join(' · ') || '—'}</td>
                      <td className="px-5 py-3">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Badge tone={approvalTone(link.verification_status ?? '')}>{titleCase(link.verification_status)}</Badge>
                          {broken && <Badge tone="danger"><AlertTriangle className="size-3" />Break</Badge>}
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <div className="grid gap-5 xl:grid-cols-2">
        <Card>
          <CardHeader
            title="Chain continuity"
            subtitle="Each purchaser must become the next link's seller. A break means an unexplained transfer."
            icon={CheckCircle2}
            action={<Badge tone={chain.breaks.length > 0 ? 'danger' : 'success'}>{chain.breaks.length === 0 ? 'Continuous' : `${chain.breaks.length} break${chain.breaks.length === 1 ? '' : 's'}`}</Badge>}
          />
          {chain.ordered.length < 2 ? (
            <p className="px-5 py-8 text-center text-xs text-slate-500">At least two links are needed to test continuity.</p>
          ) : chain.breaks.length === 0 ? (
            <div className="flex items-center gap-3 px-5 py-6">
              <span className="flex size-9 items-center justify-center rounded-lg bg-emerald-50 text-emerald-600"><CheckCircle2 className="size-4" /></span>
              <p className="text-xs leading-5 text-slate-600">
                All {chain.ordered.length} links connect: every seller matches the purchaser of the preceding deed. The chain runs from {chain.ordered[0].seller_name || 'the first recorded seller'} to {currentOwner || 'the current owner'}.
              </p>
            </div>
          ) : (
            <ul className="divide-y divide-slate-50">
              {chain.breaks.map((item) => (
                <li key={item.index} className="px-5 py-4">
                  <p className="text-xs font-bold text-rose-700">Break before link {chain.ordered[item.index].sequence_number ?? item.index + 1}</p>
                  <p className="mt-1 text-[11px] leading-5 text-slate-600">
                    Link {item.index} conveys to <strong className="font-semibold text-[#173a5b]">{item.expected}</strong>, but link {item.index + 1} is executed by <strong className="font-semibold text-[#173a5b]">{item.actual}</strong>.
                  </p>
                  <p className="mt-1.5 text-[11px] leading-4 text-slate-500">Obtain the intervening deed, or a legal heir certificate, power of attorney or court order that explains how {item.actual} acquired the right to sell.</p>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card>
          <CardHeader
            title="Link document gaps"
            subtitle="What each link is missing before it can support a title opinion"
            icon={Link2Off}
            action={<Badge tone={gaps.length > 0 ? 'warning' : 'success'}>{gaps.length} link{gaps.length === 1 ? '' : 's'} incomplete</Badge>}
          />
          {gaps.length === 0 ? (
            <p className="px-5 py-8 text-center text-xs text-slate-500">Every link carries its document, registration number, SRO, date and verification.</p>
          ) : (
            <ul className="max-h-[340px] divide-y divide-slate-50 overflow-y-auto">
              {gaps.map(({ link, reasons }) => (
                <li key={link.id} className="px-5 py-3.5">
                  <p className="text-xs font-semibold text-[#173a5b]">
                    Link {link.sequence_number ?? '—'} · {titleCase(link.document_type)}{link.document_number ? ` · ${link.document_number}` : ''}
                  </p>
                  <ul className="mt-1.5 space-y-1">
                    {reasons.map((reason) => (
                      <li key={reason} className="flex items-start gap-1.5 text-[11px] leading-4 text-slate-500">
                        <span className="mt-1.5 size-1 shrink-0 rounded-full bg-amber-400" />{reason}
                      </li>
                    ))}
                  </ul>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      <Card>
        <CardHeader
          title="Ownership graph"
          subtitle="Seller to purchaser per link, with continuity breaks highlighted. Drag to rearrange."
          icon={Share2}
          action={<Badge tone="info">{graph.nodes.length} nodes · {graph.edges.length} edges</Badge>}
        />
        {graph.nodes.length === 0 ? (
          <p className="px-5 py-8 text-center text-xs text-slate-500">Record title chain links to build the graph.</p>
        ) : (
          <div className="h-[460px] w-full bg-[#f8fbfd]">
            <ReactFlow nodes={graph.nodes} edges={graph.edges} fitView proOptions={{ hideAttribution: true }} nodesDraggable nodesConnectable={false} elementsSelectable={false}>
              <Background variant={BackgroundVariant.Dots} gap={16} size={1} color="#cbd5e1" />
              <Controls showInteractive={false} />
            </ReactFlow>
          </div>
        )}
      </Card>

      <Card>
        <CardHeader
          title="Contradiction matrix"
          subtitle="Independent records that disagree with each other — the intelligence a single document hides."
          icon={AlertTriangle}
          action={
            contradictions.error
              ? <Badge tone="danger">Unavailable</Badge>
              : <Badge tone={matrix.length > 0 ? 'danger' : 'success'}>{matrix.length} found</Badge>
          }
        />
        {contradictions.isLoading && !contradictions.data ? (
          <Loading label="Comparing records" />
        ) : matrix.length === 0 ? (
          <p className="px-5 py-8 text-center text-xs text-slate-500">No contradiction detected between the deed, government, approval, valuation and litigation records held for this property.</p>
        ) : (
          <ul className="divide-y divide-slate-50">
            {matrix.map((item, index) => (
              <li key={`${item.left}-${index}`} className="flex flex-col gap-2 px-5 py-4 sm:flex-row sm:items-start">
                <Badge tone={severityTone(item.severity)}>{item.severity}</Badge>
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-bold text-[#102d4b]">{item.left} <span className="font-normal text-slate-400">versus</span> {item.right}</p>
                  <p className="mt-1 text-[11px] leading-5 text-slate-600">{item.detail}</p>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  )
}

function nodeStyle(tone: 'neutral' | 'info' | 'danger'): Node['style'] {
  const palette = tone === 'danger'
    ? { border: '#fecdd3', background: '#fff1f2', color: '#9f1239' }
    : tone === 'info'
      ? { border: '#a5f3fc', background: '#ecfeff', color: '#155e75' }
      : { border: '#e2e8f0', background: '#ffffff', color: '#173a5b' }
  return {
    border: `1px solid ${palette.border}`,
    background: palette.background,
    color: palette.color,
    borderRadius: 10,
    padding: '8px 12px',
    fontSize: 11,
    fontWeight: 600,
    width: 220,
  }
}
