'use client'
import { Can } from '@/components/permissions-provider'

import { useMemo, useState } from 'react'
import useSWR from 'swr'
import { BarChart3, Building2, FileSpreadsheet, Printer, RefreshCw, ShieldCheck } from 'lucide-react'
import { OrganisationReportTabs } from '@/components/organisation-report-tabs'

type Company = { id: string; legalName: string; companyCode: string; entityType: string; status: string; recordStatus: string; createdAt: string; updatedAt: string; tradeName?: string | null; cin?: string | null; pan?: string | null; tan?: string | null; gstin?: string | null; email?: string | null; phone?: string | null; registeredAddressLine1?: string | null; city?: string | null; state?: string | null; postalCode?: string | null; country?: string | null; industry?: string | null; website?: string | null }
type ReportRecord = { id: string; title: string; status: string; createdAt: string; updatedAt: string; data: Record<string, unknown> }
type AuditEvent = { action: string; actorEmail: string; createdAt: string; sectionKey: string; recordId: string | null; summary: string }
type ReportData = { sections: Record<string, ReportRecord[]>; events: AuditEvent[]; viewedAt: string }

async function fetchJson<T>(url: string): Promise<T> {
  const response = await fetch(url, { cache: 'no-store' })
  const result = await response.json().catch(() => null)
  if (!response.ok) throw new Error(result?.error ?? 'Unable to load organization report.')
  return result as T
}

async function fetchGraphqlReport(organizationId: string): Promise<ReportData> {
  const response = await fetch('/api/graphql', {
    method: 'POST',
    cache: 'no-store',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      query: `query OrganizationReport($organizationId: ID!) {
        organizationReport(organizationId: $organizationId) {
          sections { key records { id title status data createdAt updatedAt } }
          events { action actorEmail createdAt sectionKey recordId summary }
          viewedAt
        }
      }`,
      variables: { organizationId },
    }),
  })
  const result = await response.json().catch(() => null)
  if (!response.ok || result?.errors?.length) throw new Error(result?.errors?.[0]?.message ?? 'Unable to load organization report.')
  const report = result?.data?.organizationReport
  if (!report) throw new Error('Organization report was not found.')
  return {
    sections: Object.fromEntries(report.sections.map((section: { key: string; records: Array<Omit<ReportRecord, 'data'> & { data: string }> }) => [
      section.key,
      section.records.map((record) => ({ ...record, data: JSON.parse(record.data) as Record<string, unknown> })),
    ])),
    events: report.events,
    viewedAt: report.viewedAt,
  }
}

function formatDate(value: string) {
  return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value))
}

function downloadExcelView(company: Company, records: Array<ReportRecord & { section: string }>) {
  const rows = [['Organisation', 'Section', 'Record', 'Status', 'Created at', 'Last updated', 'Details'], ...records.map((record) => [company.legalName, record.section, record.title, record.status, record.createdAt, record.updatedAt, JSON.stringify(record.data)])]
  const csv = rows.map((row) => row.map((value) => `"${String(value ?? '').replaceAll('"', '""')}"`).join(',')).join('\r\n')
  const url = URL.createObjectURL(new Blob(['\ufeff', csv], { type: 'text/csv;charset=utf-8' }))
  const link = document.createElement('a')
  link.href = url
  link.download = `${company.companyCode}-organisation-report-${new Date().toISOString().slice(0, 10)}.csv`
  link.click()
  URL.revokeObjectURL(url)
}

export function OrganisationReport({ onAction }: { onAction: (message: string) => void }) {
  const [selectedId, setSelectedId] = useState('')
  const { data: companyData, error: companiesError, isLoading: loadingCompanies, mutate: refreshCompanies } = useSWR<{ companies: Company[] }>('/api/organization-master?resource=companies', fetchJson)
  const companies = companyData?.companies ?? []
  const activeId = companies.some((company) => company.id === selectedId) ? selectedId : companies[0]?.id ?? ''
  const selected = companies.find((company) => company.id === activeId)
  const reportKey = selected?.id ?? null
  const { data, error: reportError, isLoading: loadingReport, mutate: refreshReport } = useSWR<ReportData>(reportKey, fetchGraphqlReport)
  const records = useMemo(() => Object.entries(data?.sections ?? {}).flatMap(([section, sectionRecords]) => sectionRecords.map((record) => ({ ...record, section }))), [data?.sections])
  const views = (data?.events ?? []).filter((event) => event.action === 'viewed')
  const verificationRecords = records.filter((record) => /verified|complete|approved/i.test(record.status)).length
  const verificationRate = records.length ? Math.round((verificationRecords / records.length) * 100) : 0
  const statusCounts = records.reduce<Record<string, number>>((counts, record) => ({ ...counts, [record.status]: (counts[record.status] ?? 0) + 1 }), {})
  const refresh = async () => { await Promise.all([refreshCompanies(), refreshReport()]); onAction('Organization report refreshed from saved records.') }
  const print = () => { window.print(); onAction('Organization report print / save as PDF opened.') }

  return <main className="organisation-report report-watermark mx-auto max-w-[1500px] px-4 py-7 sm:px-7 lg:px-9">
    <header className="mb-6 flex flex-col justify-between gap-4 lg:flex-row lg:items-end"><div><div className="mb-2 flex items-center gap-2 text-[10px] font-bold uppercase tracking-[0.16em] text-primary"><span className="size-1.5 rounded-full bg-primary" />Governed reporting · organisation intelligence</div><h1 className="text-balance text-3xl font-semibold tracking-tight text-foreground">Organisation report</h1><p className="mt-2 max-w-3xl text-sm leading-6 text-muted-foreground">Live summary, register, view history and export of saved organization master records.</p></div><div className="flex flex-wrap gap-2 print:hidden"><button type="button" onClick={refresh} className="inline-flex h-10 items-center gap-2 rounded-lg border border-border bg-card px-3 text-xs font-semibold text-foreground"><RefreshCw className="size-4" />Refresh</button><button type="button" disabled={!selected || !records.length} onClick={() => selected && downloadExcelView(selected, records)} className="inline-flex h-10 items-center gap-2 rounded-lg border border-border bg-card px-3 text-xs font-semibold text-foreground disabled:opacity-50"><FileSpreadsheet className="size-4" />Excel / CSV</button><Can surface="Organisation records" action="print"><button type="button" disabled={!selected} onClick={print} className="inline-flex h-10 items-center gap-2 rounded-lg bg-primary px-3 text-xs font-semibold text-primary-foreground disabled:opacity-50"><Printer className="size-4" />Print / PDF</button></Can></div></header>
    <section className="mb-5 flex flex-col gap-3 rounded-xl border border-border bg-card p-4 sm:flex-row sm:items-center sm:justify-between print:hidden"><div><h2 className="text-sm font-semibold text-foreground">Report scope</h2><p className="mt-1 text-xs text-muted-foreground">Choose a saved organization to view its master records and access history.</p></div><select aria-label="Select organization" value={activeId} onChange={(event) => { setSelectedId(event.target.value); onAction('Organization report scope changed.') }} className="h-10 min-w-64 rounded-lg border border-input bg-background px-3 text-sm text-foreground" disabled={!companies.length}><option value="">{loadingCompanies ? 'Loading organizations…' : 'No organization saved'}</option>{companies.map((company) => <option key={company.id} value={company.id}>{company.legalName} · {company.companyCode}</option>)}</select></section>
    {(companiesError || reportError) && <p role="alert" className="mb-4 rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">{companiesError?.message ?? reportError?.message}</p>}
    {!loadingCompanies && companies.length === 0 && <section className="mb-5 flex flex-col items-start gap-3 rounded-xl border border-dashed border-border bg-card p-6"><div><h2 className="text-base font-semibold text-foreground">No organization data yet</h2><p className="mt-1 max-w-2xl text-sm leading-6 text-muted-foreground">Register your group company and add client organisations in the Organisation master module. This report updates live from the saved records.</p></div></section>}
    {selected && <>
      <div className="mb-5 hidden items-center justify-between border-b border-border pb-4 print:flex"><div className="flex items-center gap-3"><img src="/icon.svg" alt="NETFIX AI" className="size-9" /><div><p className="text-xs font-bold uppercase tracking-widest text-primary">NETFIX AI · Governed report</p><p className="text-sm text-muted-foreground">Confidential · generated {data?.viewedAt ? formatDate(data.viewedAt) : '—'}</p></div></div><p className="text-sm font-semibold text-foreground">{selected.legalName}</p></div>
      <section className="mb-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-4" aria-label="Organization report summary"><SummaryCard icon={Building2} title="Organization" value={selected.legalName} detail={`${selected.companyCode} · ${selected.entityType}`} /><SummaryCard icon={FileSpreadsheet} title="Saved records" value={loadingReport ? '—' : String(records.length)} detail={`${Object.keys(data?.sections ?? {}).length} master sections`} /><SummaryCard icon={ShieldCheck} title="Verified / completed" value={`${verificationRate}%`} detail={`${verificationRecords} records marked verified, complete, or approved`} /><SummaryCard icon={BarChart3} title="Section views" value={String(views.length)} detail="Each report or section view is timestamped" /></section>
      <section className="mb-5 rounded-xl border border-border bg-card p-5"><h2 className="text-sm font-semibold text-foreground">Legal identity & contact details</h2><dl className="mt-4 grid gap-x-6 gap-y-4 sm:grid-cols-2 xl:grid-cols-4">{[['Legal name', selected.legalName], ['Trade name', selected.tradeName], ['Entity type', selected.entityType], ['Company code', selected.companyCode], ['CIN / registration', selected.cin], ['PAN', selected.pan], ['TAN', selected.tan], ['GSTIN', selected.gstin], ['Email', selected.email], ['Phone', selected.phone], ['Industry', selected.industry], ['Website', selected.website], ['Registered address', [selected.registeredAddressLine1, selected.city, selected.state, selected.postalCode, selected.country].filter(Boolean).join(', ')], ['Record created', formatDate(selected.createdAt)], ['Last profile update', formatDate(selected.updatedAt)]] .map(([label, value]) => <div key={label}><dt className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">{label}</dt><dd className="mt-1 break-words text-sm text-foreground">{value || '—'}</dd></div>)}</dl></section>
      <section className="mb-5 grid gap-5 xl:grid-cols-[1fr_0.8fr]"><div className="rounded-xl border border-border bg-card p-5"><h2 className="text-sm font-semibold text-foreground">Records by status</h2><p className="mb-5 mt-1 text-xs text-muted-foreground">Distribution based on the saved records below.</p>{Object.entries(statusCounts).length ? <div className="flex flex-col gap-4">{Object.entries(statusCounts).sort((a, b) => b[1] - a[1]).map(([status, count]) => <div key={status}><div className="mb-1.5 flex justify-between text-xs"><span className="font-medium text-foreground">{status}</span><span className="text-muted-foreground">{count}</span></div><div className="h-2 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-primary" style={{ width: `${records.length ? count / records.length * 100 : 0}%` }} /></div></div>)}</div> : <p className="text-sm text-muted-foreground">No master records have been entered.</p>}</div><div className="rounded-xl border border-border bg-card p-5"><h2 className="text-sm font-semibold text-foreground">View and change history</h2><p className="mb-4 mt-1 text-xs text-muted-foreground">Who accessed or changed this organization, and when.</p><div className="max-h-64 overflow-y-auto">{data?.events?.length ? <ol className="flex flex-col gap-3">{data.events.slice(0, 30).map((event, index) => <li key={`${event.createdAt}-${index}`} className="flex items-start justify-between gap-3 border-b border-border/70 pb-3 text-xs"><div><p className="font-medium text-foreground">{event.action === 'viewed' ? 'Viewed' : event.action} · {event.sectionKey}</p><p className="mt-1 text-muted-foreground">{event.actorEmail}</p></div><time className="shrink-0 text-muted-foreground">{formatDate(event.createdAt)}</time></li>)}</ol> : <p className="text-sm text-muted-foreground">No access history yet.</p>}</div></div></section>
      <OrganisationReportTabs company={selected} records={records} events={data?.events ?? []} loading={loadingReport} />
      <footer className="mt-5 flex items-center justify-between border-t border-border pt-3 text-xs text-muted-foreground"><span>NETFIX AI · {selected.legalName} · Confidential</span><span>Generated {data?.viewedAt ? formatDate(data.viewedAt) : '—'}</span></footer>
    </>}
    {loadingCompanies && <p className="text-sm text-muted-foreground">Loading organizations…</p>}
  </main>
}

function SummaryCard({ icon: Icon, title, value, detail }: { icon: typeof Building2; title: string; value: string; detail: string }) {
  return <article className="min-w-0 rounded-xl border border-border bg-card p-4"><div className="flex items-center gap-2 text-xs font-medium text-muted-foreground"><Icon className="size-4 text-primary" />{title}</div><p className="mt-3 break-words text-xl font-semibold text-foreground">{value}</p><p className="mt-1 text-xs leading-5 text-muted-foreground">{detail}</p></article>
}
