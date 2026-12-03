'use client'

import { useMemo } from 'react'
import * as Tabs from '@radix-ui/react-tabs'
import { Background, Controls, ReactFlow, type Edge, type Node } from '@xyflow/react'
import { FileCheck2, Files, Landmark, Network, ReceiptText } from 'lucide-react'

type ReportRecord = { id: string; title: string; status: string; createdAt: string; updatedAt: string; data: Record<string, unknown>; section: string }
type AuditEvent = { action: string; actorEmail: string; createdAt: string; sectionKey: string; recordId: string | null; summary: string }
type Company = { id: string; legalName: string; companyCode: string; pan?: string | null; tan?: string | null; gstin?: string | null; cin?: string | null }

const tabGroups = [
  { key: 'all', label: 'All records', icon: Files, sections: [] as string[] },
  { key: 'statutory', label: 'Statutory & filings', icon: FileCheck2, sections: ['registrations', 'income-tax', 'roc-verification', 'compliance', 'licenses'] },
  { key: 'finance', label: 'Banking & statements', icon: Landmark, sections: ['banking'] },
  { key: 'documents', label: 'Documents', icon: ReceiptText, sections: ['documents', 'additional-documents', 'incorporation'] },
]

function formatDate(value: string) {
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? '—' : new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium' }).format(date)
}

function isBankStatement(record: ReportRecord) {
  if (!['documents', 'additional-documents'].includes(record.section)) return false
  const details = [record.title, ...Object.values(record.data)].join(' ').toLowerCase()
  return details.includes('bank statement') || details.includes('account statement')
}

function RelationshipMap({ company, records }: { company: Company; records: ReportRecord[] }) {
  const categories = [
    { id: 'statutory', label: 'Statutory & filings', count: records.filter((record) => tabGroups[1].sections.includes(record.section)).length, x: 30, y: 30, color: '#0e7490', tint: '#ecfeff' },
    { id: 'banking', label: 'Banking & statements', count: records.filter((record) => record.section === 'banking' || isBankStatement(record)).length, x: 320, y: 30, color: '#2563eb', tint: '#eff6ff' },
    { id: 'documents', label: 'Documents & evidence', count: records.filter((record) => tabGroups[3].sections.includes(record.section) && !isBankStatement(record)).length, x: 30, y: 180, color: '#c2410c', tint: '#fff7ed' },
    { id: 'people', label: 'People & governance', count: records.filter((record) => ['people', 'governance'].includes(record.section)).length, x: 320, y: 180, color: '#7c3aed', tint: '#f5f3ff' },
  ]
  const nodes: Node[] = [
    { id: 'company', position: { x: 180, y: 105 }, data: { label: <div className="min-w-40"><p className="font-semibold">{company.legalName}</p><p className="mt-1 text-xs text-muted-foreground">{company.companyCode} · legal entity</p></div> }, style: { border: '2px solid #172554', borderRadius: '14px', background: '#172554', color: '#ffffff', padding: '14px', width: 235, boxShadow: '0 12px 28px rgba(23,37,84,.22)' } },
    ...categories.map((category) => ({ id: category.id, position: { x: category.x, y: category.y }, data: { label: <div className="min-w-36"><div className="mb-1.5 flex items-center gap-2"><span className="size-2 rounded-full" style={{ backgroundColor: category.color }} /><p className="font-semibold">{category.label}</p></div><p className="pl-4 text-xs opacity-70">{category.count} saved records</p></div> }, style: { border: `1px solid ${category.color}55`, borderRadius: '12px', background: category.tint, color: '#172554', padding: '12px', width: 205, boxShadow: `0 6px 18px ${category.color}18` } })),
  ]
  const edges: Edge[] = categories.map((category) => ({ id: `${category.id}-company`, source: category.id, target: 'company', type: 'smoothstep', animated: category.count > 0, style: { stroke: category.color, strokeWidth: 2.2, opacity: category.count > 0 ? 0.88 : 0.38 } }))

  return <div className="h-[380px] w-full overflow-hidden rounded-xl border border-border bg-slate-50" aria-label="Organization data relationship map">
    <ReactFlow nodes={nodes} edges={edges} fitView fitViewOptions={{ padding: 0.2 }} nodesDraggable={false} nodesConnectable={false} elementsSelectable={false} proOptions={{ hideAttribution: true }}>
      <Background color="#cbd5e1" gap={22} size={1} />
      <Controls showInteractive={false} />
    </ReactFlow>
  </div>
}

export function OrganisationReportTabs({ company, records, events, loading }: { company: Company; records: ReportRecord[]; events: AuditEvent[]; loading: boolean }) {
  const creatorByRecord = useMemo(() => new Map(events.filter((event) => event.action === 'created' && event.recordId).map((event) => [event.recordId, event.actorEmail])), [events])

  return <Tabs.Root defaultValue="all" className="mb-5 min-w-0">
    <Tabs.List aria-label="Organisation report sections" className="mb-4 flex gap-1 overflow-x-auto rounded-xl border border-border bg-muted/50 p-1 print:hidden">
      {tabGroups.map(({ key, label, icon: Icon }) => <Tabs.Trigger key={key} value={key} className="inline-flex min-h-10 shrink-0 items-center gap-2 rounded-lg px-3 text-xs font-semibold text-muted-foreground outline-none transition hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring data-[state=active]:bg-card data-[state=active]:text-foreground data-[state=active]:shadow-sm"><Icon className="size-4" />{label}</Tabs.Trigger>)}
      <Tabs.Trigger value="relationships" className="inline-flex min-h-10 shrink-0 items-center gap-2 rounded-lg px-3 text-xs font-semibold text-muted-foreground outline-none transition hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring data-[state=active]:bg-card data-[state=active]:text-foreground data-[state=active]:shadow-sm"><Network className="size-4" />Data map</Tabs.Trigger>
    </Tabs.List>
    {tabGroups.map((group) => {
      const visibleRecords = group.key === 'finance'
        ? records.filter((record) => record.section === 'banking' || isBankStatement(record))
        : group.key === 'documents'
          ? records.filter((record) => group.sections.includes(record.section) && !isBankStatement(record))
          : group.sections.length ? records.filter((record) => group.sections.includes(record.section)) : records
      return <Tabs.Content key={group.key} value={group.key} className="overflow-hidden rounded-xl border border-border bg-card outline-none focus-visible:ring-2 focus-visible:ring-ring">
        <div className="border-b border-border p-4"><h2 className="text-sm font-semibold text-foreground">{group.label}</h2><p className="mt-1 text-xs leading-5 text-muted-foreground">{group.key === 'finance' ? 'Bank account profiles and statement records. Upload actual statements in the organization master; missing periods are not inferred.' : group.key === 'statutory' ? 'Registration identifiers, tax and ROC filing records with their saved review status.' : group.key === 'documents' ? 'Private corporate, tax and supporting document register.' : 'Saved records across this organization, with source and update information.'}</p></div>
        {loading ? <p className="p-5 text-sm text-muted-foreground">Loading records…</p> : visibleRecords.length ? <div className="overflow-x-auto"><table className="w-full min-w-[760px] text-left"><thead className="bg-muted/50 text-xs text-muted-foreground"><tr><th className="px-4 py-3 font-medium">Section</th><th className="px-4 py-3 font-medium">Record</th><th className="px-4 py-3 font-medium">Status</th><th className="px-4 py-3 font-medium">Entered by</th><th className="px-4 py-3 font-medium">Created</th><th className="px-4 py-3 font-medium">Updated</th><th className="px-4 py-3 font-medium">Details</th></tr></thead><tbody>{visibleRecords.map((record) => <tr key={`${record.section}-${record.id}`} className="border-t border-border align-top"><td className="px-4 py-3 text-xs text-muted-foreground">{record.section}</td><td className="px-4 py-3 text-sm font-medium text-foreground">{record.title}</td><td className="px-4 py-3 text-xs text-foreground">{record.status}</td><td className="px-4 py-3 text-xs text-muted-foreground">{creatorByRecord.get(record.id) ?? '—'}</td><td className="px-4 py-3 text-xs text-muted-foreground">{formatDate(record.createdAt)}</td><td className="px-4 py-3 text-xs text-muted-foreground">{formatDate(record.updatedAt)}</td><td className="px-4 py-3"><details><summary className="cursor-pointer text-xs font-medium text-primary">View details</summary><dl className="mt-2 flex max-w-sm flex-col gap-2">{Object.entries(record.data).filter(([key]) => key !== 'filePath').map(([key, value]) => <div key={key}><dt className="text-[10px] font-semibold uppercase text-muted-foreground">{key.replaceAll(/([A-Z])/g, ' $1')}</dt><dd className="break-words text-xs leading-5 text-foreground">{typeof value === 'string' || typeof value === 'number' ? String(value) : JSON.stringify(value)}</dd></div>)}</dl></details></td></tr>)}</tbody></table></div> : <div className="p-6"><p className="text-sm font-medium text-foreground">No {group.key === 'finance' ? 'banking or statement' : group.key === 'statutory' ? 'statutory or filing' : group.key === 'documents' ? 'document' : 'organization'} records saved</p><p className="mt-1 text-xs leading-5 text-muted-foreground">This report shows saved records only. Add source documents in Organization master to include them here.</p></div>}
      </Tabs.Content>
    })}
    <Tabs.Content value="relationships" className="rounded-xl border border-border bg-card p-4 outline-none focus-visible:ring-2 focus-visible:ring-ring"><div className="mb-4"><h2 className="text-sm font-semibold text-foreground">Organization data map</h2><p className="mt-1 text-xs leading-5 text-muted-foreground">A relationship view of the company and its saved record groups. Counts reflect records currently available to this report.</p></div><RelationshipMap company={company} records={records} /></Tabs.Content>
  </Tabs.Root>
}
