'use client'

import { AlertTriangle, ArrowUpRight, Bell, Building2, CalendarClock, FileCheck2, LandPlot, Layers, MapPin, Scale, ShieldAlert } from 'lucide-react'
import type { ViewContext } from '../workspace'
import { Badge, BarRow, Button, Card, CardHeader, Metric, riskTone } from '../primitives'

/**
 * Menu 01 — Property Dashboard.
 *
 * Every number here comes from `computePortfolioInsights`, the same function the
 * due diligence report and the risk engine read, so the dashboard can never
 * disagree with the record it summarises.
 */
export function DashboardView({ context }: { context: ViewContext }) {
  const { insights, counts, companies, companyId, panel, onNavigate } = context
  const scopeLabel = companyId
    ? companies.find((company) => company.id === companyId)?.name ?? 'Selected company'
    : `Group-wide · ${companies.length} compan${companies.length === 1 ? 'y' : 'ies'}`

  const riskEntries = Object.entries(insights.riskBuckets)
  const riskTotal = riskEntries.reduce((total, [, value]) => total + value, 0)
  const maxDistrict = Math.max(1, ...insights.districts.map((district) => district.properties))

  const attention = [
    { label: 'Documents pending approval', value: insights.documentsPendingApproval, icon: FileCheck2, tone: 'warning' as const, target: 'Document Intelligence & RAG' },
    { label: 'Documents rejected', value: insights.documentsRejected, icon: FileCheck2, tone: 'danger' as const, target: 'Document Intelligence & RAG' },
    { label: 'Government record mismatches', value: insights.verificationMismatches, icon: ShieldAlert, tone: 'danger' as const, target: 'Government Land Records' },
    { label: 'Approvals needing action', value: insights.approvalsNeedingAction, icon: CalendarClock, tone: 'warning' as const, target: 'Planning & Drawing Approvals' },
    { label: 'Renewals due within 30 days', value: insights.renewalsDue, icon: Bell, tone: 'warning' as const, target: 'Compliance & Renewal Tracker' },
    { label: 'Open litigation', value: insights.openLitigation, icon: Scale, tone: 'danger' as const, target: 'Property Litigation & Disputes' },
    { label: 'Non-compliant evaluations', value: insights.complianceNonCompliant, icon: AlertTriangle, tone: 'danger' as const, target: 'DTCP / CMDA / Panchayat Regulations' },
  ].filter((item) => item.value > 0)

  const landBank = [
    { key: 'property', label: 'Properties', icon: Building2 },
    { key: 'parcel', label: 'Land parcels', icon: LandPlot },
    { key: 'survey', label: 'Survey numbers', icon: MapPin },
    { key: 'subdivision', label: 'Subdivisions', icon: Layers },
    { key: 'boundary', label: 'Boundaries', icon: Layers },
    { key: 'document', label: 'Documents', icon: FileCheck2 },
    { key: 'deed', label: 'Title chain links', icon: FileCheck2 },
    { key: 'owner', label: 'Owners', icon: Building2 },
  ]

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3">
        <p className="text-xs font-semibold text-[#102d4b]">
          Reporting scope: <span className="text-primary">{scopeLabel}</span>
        </p>
        <p className="text-[11px] text-slate-500">Panel · {panel}</p>
      </div>

      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <Metric label="Properties governed" value={insights.properties} detail={`${insights.assessedProperties} risk-assessed`} icon={Building2} />
        <Metric label="Land bank" value={`${insights.totalAcres.toLocaleString('en-IN', { maximumFractionDigits: 2 })} ac`} detail={`${insights.parcels} parcels recorded`} icon={LandPlot} />
        <Metric label="Needs attention" value={attention.reduce((total, item) => total + item.value, 0)} detail={`${attention.length} alert categories`} icon={AlertTriangle} tone={attention.length > 0 ? 'warning' : 'success'} />
        <Metric label="Open litigation" value={insights.openLitigation} detail={`${insights.renewalsDue} renewals due`} icon={Scale} tone={insights.openLitigation > 0 ? 'danger' : 'success'} />
      </div>

      <div className="grid gap-5 xl:grid-cols-[1.35fr_0.65fr]">
        <Card>
          <CardHeader
            title="Attention queue"
            subtitle="Every item links to the menu that owns the underlying record."
            icon={AlertTriangle}
            action={<Badge tone={attention.length > 0 ? 'warning' : 'success'}>{attention.length} open</Badge>}
          />
          {attention.length === 0 ? (
            <p className="px-5 py-8 text-center text-xs text-slate-500">Nothing needs attention in this scope. Approvals, verifications, renewals and litigation are all clear.</p>
          ) : (
            <ul className="divide-y divide-slate-50">
              {attention.map((item) => {
                const Icon = item.icon
                return (
                  <li key={item.label}>
                    <button onClick={() => onNavigate(item.target)} className="flex w-full items-center gap-3 px-5 py-3.5 text-left transition hover:bg-slate-50/70">
                      <span className={`flex size-8 shrink-0 items-center justify-center rounded-lg ${item.tone === 'danger' ? 'bg-rose-50 text-rose-600' : 'bg-amber-50 text-amber-600'}`}>
                        <Icon className="size-4" />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-xs font-semibold text-[#173a5b]">{item.label}</span>
                        <span className="mt-0.5 block text-[10px] text-slate-400">{item.target}</span>
                      </span>
                      <span className={`text-lg font-semibold tabular-nums ${item.tone === 'danger' ? 'text-rose-600' : 'text-amber-600'}`}>{item.value}</span>
                      <ArrowUpRight className="size-3.5 shrink-0 text-slate-300" />
                    </button>
                  </li>
                )
              })}
            </ul>
          )}
        </Card>

        <Card>
          <CardHeader title="Risk distribution" subtitle="Latest assessment per property" icon={ShieldAlert} />
          <div className="space-y-3 p-5">
            {riskEntries.length === 0 ? (
              <div className="text-center">
                <p className="text-xs text-slate-500">No property has been risk-assessed yet.</p>
                <Button variant="secondary" className="mt-3" onClick={() => onNavigate('Legal Risk & Due Diligence')}>Open risk engine</Button>
              </div>
            ) : (
              riskEntries.map(([level, value]) => (
                <BarRow key={level} label={level} value={value} total={riskTotal} tone={riskTone(level)} />
              ))
            )}
          </div>
        </Card>
      </div>

      <div className="grid gap-5 xl:grid-cols-2">
        <Card>
          <CardHeader title="District-wise holdings" subtitle="Property count and extent by district" icon={MapPin} />
          {insights.districts.length === 0 ? (
            <p className="px-5 py-8 text-center text-xs text-slate-500">No district data recorded yet.</p>
          ) : (
            <div className="space-y-3 p-5">
              {insights.districts.map((district) => (
                <div key={district.district} className="flex items-center gap-3">
                  <span className="w-36 shrink-0 truncate text-[11px] font-medium text-slate-600" title={district.district}>{district.district}</span>
                  <span className="h-2 flex-1 overflow-hidden rounded-full bg-slate-100">
                    <span className="block h-full rounded-full bg-cyan-500 transition-all" style={{ width: `${Math.max(3, (district.properties / maxDistrict) * 100)}%` }} />
                  </span>
                  <span className="w-24 shrink-0 text-right text-[11px] font-semibold tabular-nums text-[#102d4b]">
                    {district.properties} · {district.acres.toLocaleString('en-IN', { maximumFractionDigits: 1 })} ac
                  </span>
                </div>
              ))}
            </div>
          )}
        </Card>

        <Card>
          <CardHeader title="Land bank record coverage" subtitle="How much of the land bank is actually documented" icon={Layers} />
          <div className="grid grid-cols-2 gap-3 p-5 sm:grid-cols-4">
            {landBank.map((item) => {
              const Icon = item.icon
              const value = counts[item.key] ?? 0
              return (
                <div key={item.key} className="rounded-xl border border-slate-200 bg-[#f8fbfd] p-3">
                  <Icon className={`size-4 ${value > 0 ? 'text-primary' : 'text-slate-300'}`} />
                  <div className="mt-2 text-xl font-semibold tabular-nums text-[#102d4b]">{value}</div>
                  <div className="mt-0.5 text-[10px] leading-4 text-slate-500">{item.label}</div>
                </div>
              )
            })}
          </div>
        </Card>
      </div>
    </div>
  )
}
