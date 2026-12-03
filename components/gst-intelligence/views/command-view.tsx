'use client'

import {
  AlertTriangle, BookOpen, CalendarClock, CheckCircle2, Database, FileText,
  Gavel, Layers, MapPin, RefreshCw, Scale, ShieldCheck, Sparkles, Wallet,
} from 'lucide-react'
import { GST_MENUS } from '@/lib/gst-intelligence/constants'
import { Badge, BarRow, Card, CardHeader, Empty, Metric, ViewHeader, riskTone, severityTone, statusTone } from '../primitives'
import { useSurface, type ViewProps } from './shared'

const KPI_ICONS = [
  Database, BookOpen, FileText, ShieldCheck, MapPin, Sparkles,
  CalendarClock, AlertTriangle, Gavel, Layers, Scale, Wallet,
]

type EngineHealth = {
  checks: { key: string; label: string; status: 'HEALTHY' | 'DEGRADED' | 'UNAVAILABLE'; detail: string; action: string }[]
  overall: 'HEALTHY' | 'DEGRADED' | 'UNAVAILABLE'
  score: number
  warnings: string[]
}

function healthTone(status: string) {
  return status === 'HEALTHY' ? 'success' : status === 'DEGRADED' ? 'warning' : 'danger'
}

/**
 * Menu 02 — the GST Command Center.
 *
 * Every figure is a live count or sum over the caller's own rows, computed by
 * `computeCommandInsights` on the server. The attention queue is the only place
 * the module tells the user what to do next, and each item deep-links to the
 * menu that owns it.
 */
export function CommandView({ insights, onNavigate, onRefresh, scope }: ViewProps) {
  const { result: health, isLoading: healthLoading } = useSurface<EngineHealth>('engine-health', scope)
  const coverage = insights.jurisdictionCoverage
  const library = insights.legalLibrary
  const exposure = insights.exposure

  return (
    <div className="space-y-5">
      <ViewHeader
        eyebrow="Menu 02 · live command computation"
        title="GST Command Center"
        description="Twelve KPIs, the attention queue and engine health, all computed from the records you own. Nothing here is a placeholder count."
      >
        <button onClick={onRefresh} className="inline-flex h-9 items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-600 transition hover:bg-slate-50">
          <RefreshCw className="size-3.5" />Recompute
        </button>
      </ViewHeader>

      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        {insights.kpis.map((kpi, index) => {
          const Icon = KPI_ICONS[index % KPI_ICONS.length]!
          return <Metric key={kpi.key} label={kpi.label} value={kpi.value} detail={kpi.detail} icon={Icon} tone={kpi.tone === 'success' ? 'success' : kpi.tone === 'warning' ? 'warning' : kpi.tone === 'danger' ? 'danger' : kpi.tone === 'info' ? 'info' : 'neutral'} />
        })}
      </div>

      <div className="grid gap-5 xl:grid-cols-[1.4fr_0.6fr]">
        <Card>
          <CardHeader
            title="Attention queue"
            subtitle="Statutory deadlines, open notices and review gates that need a decision, ordered by severity and due date."
            icon={AlertTriangle}
          />
          {insights.attention.length === 0 ? (
            <Empty title="Nothing needs attention" body="No deadline, notice or review gate is currently open for the selected scope. The queue recomputes from live rows on every load." icon={CheckCircle2} />
          ) : (
            <ul className="divide-y divide-slate-100">
              {insights.attention.map((item, index) => (
                <li key={`${item.kind}-${index}`} className="flex flex-wrap items-start gap-3 px-5 py-3.5">
                  <Badge tone={severityTone(item.severity)}>{item.severity.replaceAll('_', ' ')}</Badge>
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-semibold text-[#173a5b]">{item.label}</p>
                    <p className="mt-0.5 text-[11px] leading-4 text-slate-500">{item.detail}</p>
                  </div>
                  <div className="flex items-center gap-2 text-[11px]">
                    {item.jurisdiction && <span className="rounded-md bg-slate-100 px-2 py-1 font-semibold text-slate-600">{item.jurisdiction}</span>}
                    {item.due && <span className="rounded-md bg-amber-50 px-2 py-1 font-semibold text-amber-700">{item.due}</span>}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <div className="space-y-5">
          <Card>
            <CardHeader title="Engine health" subtitle="Deterministic self-checks over the statutory library." icon={ShieldCheck} />
            {healthLoading && !health ? (
              <p className="px-5 py-4 text-[11px] text-slate-400">Running engine self-checks…</p>
            ) : !health ? (
              <p className="px-5 py-4 text-[11px] text-slate-400">Health check unavailable.</p>
            ) : (
              <div className="space-y-3 px-5 py-4">
                <div className="flex items-center justify-between">
                  <Badge tone={healthTone(health.overall)}>{health.overall.replaceAll('_', ' ')}</Badge>
                  <span className="text-[11px] font-semibold tabular-nums text-slate-500">Score {health.score}/100</span>
                </div>
                <BarRow label="Overall health" value={health.score} total={100} tone={healthTone(health.overall)} />
                <ul className="space-y-2">
                  {health.checks.map((check) => (
                    <li key={check.key} className="flex items-start gap-2">
                      <span className={`mt-1.5 size-1.5 shrink-0 rounded-full ${check.status === 'HEALTHY' ? 'bg-emerald-500' : check.status === 'DEGRADED' ? 'bg-amber-500' : 'bg-rose-500'}`} />
                      <div className="min-w-0">
                        <p className="text-[11px] font-semibold text-[#173a5b]">{check.label}</p>
                        <p className="text-[10px] leading-4 text-slate-500">{check.detail}</p>
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </Card>

          <Card>
            <CardHeader title="Jurisdiction coverage" subtitle="States, union territories and the central jurisdiction under monitoring." icon={MapPin} />
            <div className="space-y-3 px-5 py-4">
              <BarRow label="Registered jurisdictions" value={coverage.total} total={Math.max(coverage.expected, coverage.total)} tone="info" />
              <div className="grid grid-cols-2 gap-2 text-[11px]">
                <div className="rounded-lg bg-slate-50 px-3 py-2"><span className="font-bold tabular-nums text-[#102d4b]">{coverage.states}</span> <span className="text-slate-500">states</span></div>
                <div className="rounded-lg bg-slate-50 px-3 py-2"><span className="font-bold tabular-nums text-[#102d4b]">{coverage.unionTerritories}</span> <span className="text-slate-500">UTs</span></div>
                <div className="rounded-lg bg-slate-50 px-3 py-2"><span className="font-bold tabular-nums text-[#102d4b]">{coverage.monitoringEnabled}</span> <span className="text-slate-500">monitored</span></div>
                <div className="rounded-lg bg-slate-50 px-3 py-2"><span className="font-bold tabular-nums text-[#102d4b]">{coverage.termsReviewed}</span> <span className="text-slate-500">terms reviewed</span></div>
              </div>
              <button onClick={() => onNavigate(GST_MENUS[4]!.view)} className="w-full rounded-lg border border-slate-200 py-2 text-[11px] font-semibold text-slate-600 transition hover:bg-slate-50">
                Open State GST Intelligence
              </button>
            </div>
          </Card>
        </div>
      </div>

      <div className="grid gap-5 lg:grid-cols-3">
        <Card>
          <CardHeader title="Legal knowledge library" subtitle="Indexed statutes, provisions, amendments and case law." icon={BookOpen} />
          <dl className="grid grid-cols-2 gap-3 px-5 py-4 text-[11px]">
            {[
              ['Documents', library.documents], ['Provisions', library.provisions],
              ['Provisions verified', library.provisionsVerified], ['Pending source text', library.provisionsPendingText],
              ['Amendments', library.amendments], ['Notifications & circulars', library.notifications],
              ['Judgments', library.judgments], ['Legal relationships', library.relationships],
            ].map(([label, value]) => (
              <div key={String(label)} className="rounded-lg bg-slate-50 px-3 py-2">
                <dt className="text-slate-500">{label}</dt>
                <dd className="mt-0.5 text-sm font-bold tabular-nums text-[#102d4b]">{Number(value).toLocaleString('en-IN')}</dd>
              </div>
            ))}
          </dl>
        </Card>

        <Card>
          <CardHeader title="Compliance & rate schedule" subtitle="Registrations, invoices, returns and verified rates." icon={CalendarClock} />
          <div className="space-y-3 px-5 py-4">
            <BarRow label="Returns filed" value={insights.compliance.returnsFiled} total={Math.max(insights.compliance.invoices, 1)} tone="success" />
            <BarRow label="Rates verified" value={insights.rateSchedule.verified} total={Math.max(insights.rateSchedule.rates, 1)} tone="info" />
            <dl className="grid grid-cols-2 gap-2 text-[11px]">
              {[
                ['Registrations', insights.compliance.registrations], ['Invoices', insights.compliance.invoices],
                ['Open tasks', insights.compliance.openTasks], ['Overdue tasks', insights.compliance.overdueTasks],
                ['Classifications', insights.rateSchedule.classifications], ['Unverified rates', insights.rateSchedule.unverified],
              ].map(([label, value]) => (
                <div key={String(label)} className="rounded-lg bg-slate-50 px-3 py-2">
                  <dt className="text-slate-500">{label}</dt>
                  <dd className="mt-0.5 text-sm font-bold tabular-nums text-[#102d4b]">{Number(value).toLocaleString('en-IN')}</dd>
                </div>
              ))}
            </dl>
          </div>
        </Card>

        <Card>
          <CardHeader title="Exposure & review gates" subtitle="Open demands, appeals and pending professional approvals." icon={Wallet} />
          <div className="space-y-3 px-5 py-4">
            <dl className="grid grid-cols-2 gap-2 text-[11px]">
              {[
                ['Open notices', exposure.openNotices], ['Appeals', exposure.appeals],
                ['Reconciliation differences', exposure.reconciliationDifferences], ['ITC reversal', Math.round(exposure.itcReversal)],
                ['Pending review', insights.review.pending], ['Approved', insights.review.approved],
                ['Queued updates', insights.updates.queued], ['Published', insights.updates.published],
              ].map(([label, value]) => (
                <div key={String(label)} className="rounded-lg bg-slate-50 px-3 py-2">
                  <dt className="text-slate-500">{label}</dt>
                  <dd className="mt-0.5 text-sm font-bold tabular-nums text-[#102d4b]">{Number(value).toLocaleString('en-IN')}</dd>
                </div>
              ))}
            </dl>
            <div className="flex flex-wrap gap-1.5">
              <Badge tone={statusTone('PENDING')}>{insights.review.pending} pending review</Badge>
              <Badge tone={statusTone('IN_REVIEW')}>{insights.review.inReview} in review</Badge>
              <Badge tone={riskTone(exposure.openNotices > 0 ? 'HIGH' : 'LOW')}>{exposure.openNotices} open notices</Badge>
            </div>
          </div>
        </Card>
      </div>
    </div>
  )
}
