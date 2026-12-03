'use client'

import useSWR from 'swr'
import { Activity, ArrowUpRight, Building2, FileCheck2, Landmark, ReceiptIndianRupee, ScanText, ShieldCheck } from 'lucide-react'

type DashboardData = {
  metrics: { organizations: number; activeOrganizations: number; records: number; documents: number; reviews: number }
  companies: Array<{
    id: string
    legalName: string
    tradeName: string | null
    companyCode: string
    status: string
    recordStatus: string
    statutoryIds: number
    updatedAt: string
  }>
  sectionCounts: Record<string, number>
  recentActivity: Array<{ id: string; action: string; section: string; summary: string; createdAt: string }>
  generatedAt: string
}

const fetcher = async (url: string): Promise<DashboardData> => {
  const response = await fetch(url)
  if (!response.ok) throw new Error('Dashboard data could not be loaded.')
  return response.json()
}

const sections = [
  { key: 'registrations', label: 'Tax registrations', icon: ReceiptIndianRupee },
  { key: 'banking', label: 'Banking & finance', icon: Landmark },
  { key: 'documents', label: 'Corporate documents', icon: FileCheck2 },
  { key: 'people', label: 'People & ownership', icon: Building2 },
]

function Metric({ label, value, detail, icon: Icon }: { label: string; value: string; detail: string; icon: typeof Activity }) {
  return <div className="group relative overflow-hidden rounded-2xl border border-white/80 bg-white/90 p-4 shadow-[0_8px_28px_rgba(24,57,88,0.07),inset_0_1px_0_rgba(255,255,255,0.95)] backdrop-blur transition duration-200 hover:-translate-y-0.5 hover:shadow-[0_14px_34px_rgba(24,57,88,0.12)]"><div className="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-sky-300/70 to-transparent"/><div className="flex items-start justify-between"><span className="flex size-10 items-center justify-center rounded-xl bg-sky-50 text-primary shadow-[inset_0_1px_0_white]"><Icon className="size-[18px]" /></span><span className="mt-1 size-1.5 rounded-full bg-emerald-400 ring-4 ring-emerald-50" aria-label="Current" /></div><p className="mt-5 text-[27px] font-semibold tracking-[-0.05em] text-[#102d4b]">{value}</p><p className="mt-1 text-xs font-semibold text-[#173a5b]">{label}</p><p className="mt-2 text-[11px] text-slate-400">{detail}</p></div>
}

function formatDate(value: string) {
  return new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium' }).format(new Date(value))
}

export function OrganisationDashboard({ onAction }: { onAction: (message: string) => void }) {
  const { data, error, isLoading, mutate } = useSWR<DashboardData>('/api/executive-dashboard', fetcher, { refreshInterval: 60_000 })

  if (isLoading) return <main className="mx-auto max-w-[1500px] px-4 py-10 sm:px-7 lg:px-9"><p className="text-sm text-slate-500" role="status">Loading executive dashboard from your database…</p></main>
  if (error || !data) return <main className="mx-auto max-w-[1500px] px-4 py-10 sm:px-7 lg:px-9"><section className="rounded-xl border border-red-200 bg-red-50 p-5"><h1 className="text-lg font-semibold text-red-900">Dashboard data unavailable</h1><p className="mt-1 text-sm text-red-800">{error?.message ?? 'Please try again.'}</p><button onClick={() => void mutate()} className="mt-4 rounded-lg bg-[#08233f] px-4 py-2 text-sm font-semibold text-white">Retry</button></section></main>

  const recordsBySection = data.sectionCounts
  return <div className="mx-auto max-w-[1500px] px-4 py-7 sm:px-7 lg:px-9">
    <div className="relative mb-7 flex flex-col justify-between gap-5 overflow-hidden rounded-[24px] border border-white/90 bg-gradient-to-br from-white via-white to-sky-50/80 p-5 shadow-[0_12px_36px_rgba(24,57,88,0.07),inset_0_1px_0_white] sm:flex-row sm:items-end sm:p-7"><div className="pointer-events-none absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-sky-300 via-cyan-500 to-blue-700" />
      <div><div className="mb-3 inline-flex items-center gap-2 rounded-full border border-sky-100 bg-white/80 px-3 py-1.5 text-[10px] font-bold uppercase tracking-[0.15em] text-primary shadow-sm"><span className="size-1.5 rounded-full bg-emerald-400 shadow-[0_0_0_3px_rgba(52,211,153,0.15)]" />Executive intelligence · live database</div><h1 className="text-balance text-[28px] font-semibold tracking-[-0.045em] text-[#102d4b] sm:text-[34px]">Executive dashboard<span className="text-cyan-500">.</span></h1><p className="mt-2 max-w-2xl text-[13px] leading-relaxed text-slate-500">A current view of the organizations and records actually saved in your workspace.</p></div>
      <div className="flex flex-wrap items-center gap-3"><span className="rounded-lg border border-slate-100 bg-white/70 px-3 py-2 text-[11px] text-slate-500 shadow-sm">Updated {formatDate(data.generatedAt)}</span><button onClick={() => void mutate()} aria-label="Refresh dashboard data" className="inline-flex h-10 items-center gap-2 rounded-xl bg-gradient-to-br from-[#173e61] to-[#08233f] px-4 text-xs font-semibold text-white shadow-[0_6px_16px_rgba(8,35,63,0.18),inset_0_1px_0_rgba(255,255,255,0.18)] transition hover:-translate-y-0.5 hover:shadow-lg"><Activity className="size-3.5" />Refresh</button></div>
    </div>

    <div className="mb-5 grid grid-cols-2 gap-3 xl:grid-cols-4">
      <Metric label="Organizations" value={String(data.metrics.organizations)} detail={`${data.metrics.activeOrganizations} active in your account`} icon={Building2} />
      <Metric label="Organization records" value={String(data.metrics.records)} detail="Across saved organization sections" icon={ShieldCheck} />
      <Metric label="Documents" value={String(data.metrics.documents)} detail="Saved in document sections" icon={ScanText} />
      <Metric label="Needs review" value={String(data.metrics.reviews)} detail="Draft or review-needed company profiles" icon={FileCheck2} />
    </div>

    <div className="grid gap-5 xl:grid-cols-[1.35fr_0.65fr]">
      <section className="overflow-hidden rounded-2xl border border-white/90 bg-white/90 shadow-[0_8px_28px_rgba(24,57,88,0.06),inset_0_1px_0_white] backdrop-blur">
        <div className="border-b border-slate-100 px-5 py-4"><h2 className="text-sm font-bold text-[#102d4b]">Organization portfolio</h2><p className="mt-1 text-[11px] text-slate-400">Company profiles owned by your signed-in account</p></div>
        {data.companies.length ? <div className="overflow-x-auto"><table className="w-full min-w-[620px] text-left"><thead><tr className="border-b border-slate-100 text-[10px] uppercase tracking-[0.13em] text-slate-400"><th className="px-5 py-3">Organization</th><th className="px-3 py-3">Status</th><th className="px-3 py-3">Profile</th><th className="px-3 py-3">IDs recorded</th><th className="px-5 py-3">Last updated</th></tr></thead><tbody>{data.companies.map((company) => <tr key={company.id} className="border-b border-slate-50 last:border-0"><td className="px-5 py-4"><div className="text-xs font-semibold text-[#173a5b]">{company.legalName}</div><div className="mt-1 text-[10px] text-slate-400">{company.tradeName || company.companyCode}</div></td><td className="px-3 py-4 text-[11px] text-slate-600">{company.status}</td><td className="px-3 py-4"><span className="rounded-full bg-slate-100 px-2 py-1 text-[10px] font-semibold text-slate-600">{company.recordStatus}</span></td><td className="px-3 py-4 text-[11px] text-slate-500">{company.statutoryIds} recorded</td><td className="px-5 py-4 text-[11px] text-slate-500">{formatDate(company.updatedAt)}</td></tr>)}</tbody></table></div> : <div className="px-5 py-12 text-center"><p className="text-sm font-semibold text-[#173a5b]">No organizations saved yet</p><p className="mt-1 text-xs text-slate-500">Create an organization in Organization Master to see it here.</p></div>}
      </section>

      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"><div className="mb-4"><h2 className="text-sm font-bold text-[#102d4b]">Record coverage</h2><p className="mt-1 text-[11px] text-slate-400">Actual records by database section</p></div>{sections.map(({ key, label, icon: Icon }) => <div key={key} className="flex items-center justify-between border-t border-slate-100 py-3"><span className="flex items-center gap-2 text-xs font-medium text-slate-600"><Icon className="size-4 text-primary" />{label}</span><span className="text-xs font-semibold text-[#173a5b]">{recordsBySection[key] ?? 0}</span></div>)}<div className="mt-3 rounded-lg bg-slate-50 p-3 text-[11px] leading-relaxed text-slate-500">Financial exposure, case counts and compliance scores are not shown because those values are not currently stored as structured records in this database.</div></section>
    </div>

    <div className="mt-5 grid gap-5 xl:grid-cols-2">
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"><h2 className="text-sm font-bold text-[#102d4b]">Recent database activity</h2><p className="mt-1 text-[11px] text-slate-400">Latest audit events for your organizations</p>{data.recentActivity.length ? <div className="mt-3">{data.recentActivity.map((event) => <div key={event.id} className="border-t border-slate-100 py-3"><p className="text-xs font-semibold text-[#173a5b]">{event.summary}</p><p className="mt-1 text-[10px] text-slate-400">{event.action} · {event.section} · {formatDate(event.createdAt)}</p></div>)}</div> : <p className="mt-4 rounded-lg bg-slate-50 p-4 text-xs text-slate-500">No audit activity has been recorded yet.</p>}</section>
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"><div className="flex items-center gap-2"><ShieldCheck className="size-4 text-primary" /><h2 className="text-sm font-bold text-[#102d4b]">Data integrity</h2></div><p className="mt-2 text-xs leading-relaxed text-slate-500">Dashboard metrics are calculated from records owned by your authenticated account. No seeded organization names, filing figures, risk scores, or financial exposures are presented as live data.</p><button onClick={() => onAction('Dashboard values are read directly from your account-scoped organization master records.')} className="mt-4 inline-flex items-center gap-1 text-xs font-semibold text-primary">How this works <ArrowUpRight className="size-3" /></button></section>
    </div>
  </div>
}
