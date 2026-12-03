'use client'

import { useState } from 'react'
import useSWR from 'swr'
import {
  Activity, BarChart3, Brain, Building2, Clock, Paperclip, RefreshCw, ShieldAlert,
  Sparkles, Users,
} from 'lucide-react'
import {
  Badge, BarRow, Button, Card, CardHeader, Empty, ErrorNotice, Loading, Metric, ViewHeader, titleCase,
} from './primitives'
import { apiFetch, buildQuery, formatBytes, formatDateTime, type CompanyRow } from './types'

type AnalyticsResponse = {
  windowDays: number
  role: string
  categoryScope: string[] | '*'
  volume: { week: string; total: number; inbound: number; outbound: number; internal: number; withAttachments: number; risky: number }[]
  categoryMix: { category: string; count: number; avgConfidence: number }[]
  departmentLoad: { department: string; total: number; p0: number; p1: number; actionRequired: number; needsReview: number }[]
  quality: {
    records: number; aiRecords: number; fallbackRecords: number; avgConfidence: number
    highConfidence: number; lowConfidence: number; needsReview: number; tokensUsed: number
  }
  confidenceBuckets: { bucket: string; count: number }[]
  sentimentMix: { sentiment: string; count: number }[]
  intentMix: { intent: string; count: number }[]
  security: {
    alerts: number; critical: number; highRisk: number; suspicious: number
    quarantined: number; resolved: number; falsePositive: number; avgRisk: number
  }
  threatTimeline: { day: string; count: number; critical: number }[]
  tasks: { created: number; completed: number; overdue: number; fromAi: number; fromRules: number; avgCompletionHours: number }
  attachments: { total: number; bytes: number; withText: number; pendingOcr: number; risky: number }
  threads: { total: number; avgMessages: number; longest: number; withOpenAction: number }
  topContacts: { sender: string; senderName: string | null; count: number; lastAt: string | null }[]
  hourly: { hour: number; count: number }[]
}

type CompaniesResponse = { companies: CompanyRow[]; total: number }

const WINDOWS = [7, 30, 90, 365]

/**
 * Analytics. Reads the aggregate endpoint rather than re-computing in the
 * browser, so the numbers match what the API enforces for the actor's role and
 * category scope.
 */
export function AnalyticsView() {
  const [days, setDays] = useState(30)
  const { data, error, isLoading, mutate } = useSWR<AnalyticsResponse>(
    `/api/email-intelligence/analytics${buildQuery({ days })}`, apiFetch, { keepPreviousData: true },
  )

  const totalVolume = data?.volume.reduce((sum, week) => sum + week.total, 0) ?? 0
  const categoryTotal = data?.categoryMix.reduce((sum, row) => sum + row.count, 0) ?? 0
  const departmentTotal = data?.departmentLoad.reduce((sum, row) => sum + row.total, 0) ?? 0
  const peakHour = data?.hourly.reduce((best, row) => (row.count > (best?.count ?? 0) ? row : best), data.hourly[0])

  return (
    <div className="mx-auto max-w-[1440px] px-4 py-6 sm:px-7 lg:px-9">
      <ViewHeader
        eyebrow="V-INTEL MAIL · ANALYTICS"
        title="Analytics"
        description="Volume, classification quality, department load, security posture and task throughput across the connected mailboxes."
      >
        <div className="flex items-center gap-1 rounded-lg border border-slate-200 bg-white p-1">
          {WINDOWS.map((window) => (
            <button
              key={window}
              onClick={() => setDays(window)}
              aria-pressed={days === window}
              className={`rounded-md px-2.5 py-1.5 text-[11px] font-semibold transition ${days === window ? 'bg-[#08233f] text-white' : 'text-slate-500 hover:bg-slate-50'}`}
            >
              {window}d
            </button>
          ))}
        </div>
        <Button onClick={() => void mutate()}><RefreshCw className="size-3.5" />Refresh</Button>
      </ViewHeader>

      {error && <ErrorNotice message={error.message} onRetry={() => void mutate()} />}
      {isLoading && <Loading label="Building the analytics report" />}

      {data && (
        <>
          <div className="mb-4 flex flex-wrap items-center gap-2">
            <Badge tone="info">Window: last {data.windowDays} days</Badge>
            <Badge tone="muted">Role: {titleCase(data.role)}</Badge>
            <Badge tone="muted">
              Scope: {data.categoryScope === '*' ? 'all categories' : `${data.categoryScope.length} categories`}
            </Badge>
          </div>

          <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Metric label="Emails in window" value={totalVolume} icon={Activity} detail={`${data.volume.length} week(s) of activity`} />
            <Metric label="Security alerts" value={data.security.alerts} icon={ShieldAlert} tone={data.security.critical > 0 ? 'danger' : 'neutral'} detail={`${data.security.critical} critical · ${data.security.quarantined} quarantined`} />
            <Metric label="Action items" value={data.tasks.created} icon={Clock} tone={data.tasks.overdue > 0 ? 'warning' : 'neutral'} detail={`${data.tasks.completed} completed · ${data.tasks.overdue} overdue`} />
            <Metric label="Attachments" value={data.attachments.total} icon={Paperclip} detail={`${formatBytes(data.attachments.bytes)} · ${data.attachments.risky} risky`} />
          </div>

          <div className="mb-5 grid gap-4 lg:grid-cols-2">
            <Card>
              <CardHeader title="Weekly volume" subtitle="Inbound, outbound and internal by ISO week" icon={BarChart3} />
              {data.volume.length === 0 ? (
                <Empty title="No volume in this window" body="Widen the window or sync a mailbox to populate the trend." icon={BarChart3} />
              ) : (
                <div className="space-y-2.5 p-4">
                  {data.volume.map((week) => (
                    <div key={week.week}>
                      <BarRow label={week.week} value={week.total} total={Math.max(...data.volume.map((row) => row.total))} />
                      <p className="ml-35 text-[10px] text-slate-400">
                        {week.inbound} in · {week.outbound} out · {week.internal} internal · {week.withAttachments} with files · {week.risky} risky
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </Card>

            <Card>
              <CardHeader title="Category mix" subtitle={`${categoryTotal} classified email(s)`} icon={Brain} />
              {categoryTotal === 0 ? (
                <Empty title="Nothing classified yet" body="Categories appear once the pipeline has processed mail." icon={Brain} />
              ) : (
                <div className="space-y-2.5 p-4">
                  {data.categoryMix.filter((row) => row.count > 0).map((row) => (
                    <BarRow key={row.category} label={row.category} value={row.count} total={data.categoryMix[0]?.count ?? 1} />
                  ))}
                </div>
              )}
            </Card>

            <Card>
              <CardHeader title="Department load" subtitle={`${departmentTotal} email(s) routed to teams`} icon={Users} />
              {departmentTotal === 0 ? (
                <Empty title="No department routing yet" body="Departments appear once mail is routed by rule or AI classification." icon={Users} />
              ) : (
                <div className="space-y-3 p-4">
                  {data.departmentLoad.filter((row) => row.total > 0).map((row) => (
                    <div key={row.department}>
                      <BarRow label={row.department} value={row.total} total={data.departmentLoad[0]?.total ?? 1} tone={row.p0 > 0 ? 'danger' : 'info'} />
                      <p className="ml-35 text-[10px] text-slate-400">
                        {row.p0} P0 · {row.p1} P1 · {row.actionRequired} action required · {row.needsReview} needs review
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </Card>

            <Card>
              <CardHeader title="Classification quality" subtitle="How the AI and rule engines agreed" icon={Sparkles} />
              <div className="space-y-3 p-4">
                <div className="grid grid-cols-2 gap-3">
                  <QualityStat label="Intelligence records" value={data.quality.records} />
                  <QualityStat label="Avg confidence" value={`${Math.round(data.quality.avgConfidence * 100)}%`} />
                  <QualityStat label="AI + rules" value={data.quality.aiRecords} />
                  <QualityStat label="Rules fallback" value={data.quality.fallbackRecords} />
                  <QualityStat label="High confidence" value={data.quality.highConfidence} tone="success" />
                  <QualityStat label="Low confidence" value={data.quality.lowConfidence} tone={data.quality.lowConfidence > 0 ? 'warning' : undefined} />
                  <QualityStat label="Needs review" value={data.quality.needsReview} />
                  <QualityStat label="Tokens used" value={data.quality.tokensUsed.toLocaleString()} />
                </div>
                {data.confidenceBuckets.length > 0 && (
                  <div className="space-y-2 border-t border-slate-100 pt-3">
                    {data.confidenceBuckets.map((bucket) => (
                      <BarRow
                        key={bucket.bucket}
                        label={bucket.bucket}
                        value={bucket.count}
                        total={Math.max(...data.confidenceBuckets.map((row) => row.count), 1)}
                        tone={bucket.bucket.includes('low') ? 'warning' : bucket.bucket.includes('high') ? 'success' : 'info'}
                      />
                    ))}
                  </div>
                )}
              </div>
            </Card>

            <Card>
              <CardHeader title="Sentiment & intent" subtitle="Derived from AI analysis of message bodies" icon={Brain} />
              <div className="grid gap-4 p-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Sentiment</p>
                  {data.sentimentMix.length === 0
                    ? <p className="text-[11px] text-slate-400">No sentiment data.</p>
                    : data.sentimentMix.map((row) => (
                      <BarRow
                        key={row.sentiment}
                        label={titleCase(row.sentiment)}
                        value={row.count}
                        total={Math.max(...data.sentimentMix.map((entry) => entry.count), 1)}
                        tone={row.sentiment === 'negative' ? 'danger' : row.sentiment === 'positive' ? 'success' : 'info'}
                      />
                    ))}
                </div>
                <div className="space-y-2">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Intent</p>
                  {data.intentMix.length === 0
                    ? <p className="text-[11px] text-slate-400">No intent data.</p>
                    : data.intentMix.map((row) => (
                      <BarRow key={row.intent} label={titleCase(row.intent)} value={row.count} total={Math.max(...data.intentMix.map((entry) => entry.count), 1)} />
                    ))}
                </div>
              </div>
            </Card>

            <Card>
              <CardHeader title="Security posture" subtitle="Alert severity and resolution in this window" icon={ShieldAlert} />
              <div className="grid grid-cols-2 gap-3 p-4 sm:grid-cols-4">
                <QualityStat label="Critical" value={data.security.critical} tone={data.security.critical > 0 ? 'danger' : undefined} />
                <QualityStat label="High risk" value={data.security.highRisk} tone={data.security.highRisk > 0 ? 'warning' : undefined} />
                <QualityStat label="Suspicious" value={data.security.suspicious} />
                <QualityStat label="Avg risk" value={Math.round(data.security.avgRisk)} />
                <QualityStat label="Quarantined" value={data.security.quarantined} />
                <QualityStat label="Resolved" value={data.security.resolved} tone="success" />
                <QualityStat label="False positive" value={data.security.falsePositive} />
                <QualityStat label="Threat days" value={data.threatTimeline.length} />
              </div>
              {data.threatTimeline.length > 0 && (
                <div className="space-y-2 border-t border-slate-100 p-4">
                  {data.threatTimeline.slice(-10).map((day) => (
                    <BarRow key={day.day} label={day.day} value={day.count} total={Math.max(...data.threatTimeline.map((row) => row.count), 1)} tone={day.critical > 0 ? 'danger' : 'warning'} />
                  ))}
                </div>
              )}
            </Card>

            <Card>
              <CardHeader title="Task throughput" subtitle="Action items created from mail" icon={Clock} />
              <div className="grid grid-cols-2 gap-3 p-4 sm:grid-cols-3">
                <QualityStat label="Created" value={data.tasks.created} />
                <QualityStat label="Completed" value={data.tasks.completed} tone="success" />
                <QualityStat label="Overdue" value={data.tasks.overdue} tone={data.tasks.overdue > 0 ? 'danger' : undefined} />
                <QualityStat label="From AI" value={data.tasks.fromAi} />
                <QualityStat label="From rules" value={data.tasks.fromRules} />
                <QualityStat label="Avg hours to close" value={Math.round(data.tasks.avgCompletionHours)} />
              </div>
            </Card>

            <Card>
              <CardHeader title="Threads & attachments" subtitle="Conversation depth and file processing" icon={Paperclip} />
              <div className="grid grid-cols-2 gap-3 p-4 sm:grid-cols-3">
                <QualityStat label="Threads" value={data.threads.total} />
                <QualityStat label="Avg messages" value={data.threads.avgMessages.toFixed(1)} />
                <QualityStat label="Longest thread" value={data.threads.longest} />
                <QualityStat label="Open action" value={data.threads.withOpenAction} tone={data.threads.withOpenAction > 0 ? 'warning' : undefined} />
                <QualityStat label="Files with text" value={data.attachments.withText} />
                <QualityStat label="Pending OCR" value={data.attachments.pendingOcr} tone={data.attachments.pendingOcr > 0 ? 'warning' : undefined} />
              </div>
            </Card>

            <Card>
              <CardHeader title="Top contacts" subtitle="Most frequent senders in this window" icon={Users} />
              {data.topContacts.length === 0 ? (
                <Empty title="No contacts yet" body="Senders appear once mail has been ingested." icon={Users} />
              ) : (
                <ul className="max-h-[300px] divide-y divide-slate-100 overflow-y-auto">
                  {data.topContacts.map((contact) => (
                    <li key={contact.sender} className="flex items-center justify-between gap-3 px-4 py-2.5">
                      <div className="min-w-0">
                        <p className="truncate text-xs font-semibold text-[#173a5b]">{contact.senderName || contact.sender}</p>
                        <p className="truncate text-[10px] text-slate-400">{contact.sender}{contact.lastAt ? ` · last ${formatDateTime(contact.lastAt)}` : ''}</p>
                      </div>
                      <Badge tone="info">{contact.count}</Badge>
                    </li>
                  ))}
                </ul>
              )}
            </Card>

            <Card>
              <CardHeader title="Arrival pattern" subtitle={`Emails by hour of day${peakHour ? ` · peak ${peakHour.hour}:00` : ''}`} icon={Activity} />
              {data.hourly.length === 0 ? (
                <Empty title="No hourly data" body="Hourly distribution appears once mail has been ingested." icon={Activity} />
              ) : (
                <div className="flex h-[140px] items-end gap-1 p-4">
                  {Array.from({ length: 24 }, (_, hour) => {
                    const row = data.hourly.find((entry) => entry.hour === hour)
                    const count = row?.count ?? 0
                    const max = Math.max(...data.hourly.map((entry) => entry.count), 1)
                    return (
                      <div key={hour} className="group relative flex flex-1 flex-col items-center justify-end">
                        <span
                          className={`w-full rounded-t transition-all ${count === 0 ? 'bg-slate-100' : hour === peakHour?.hour ? 'bg-cyan-600' : 'bg-cyan-400'}`}
                          style={{ height: `${Math.max((count / max) * 100, 2)}%` }}
                          title={`${hour}:00 — ${count} email(s)`}
                        />
                      </div>
                    )
                  })}
                </div>
              )}
            </Card>
          </div>

          <CompanyIntelligencePanel />
        </>
      )}
    </div>
  )
}

/**
 * Company intelligence, kept inside Analytics because it is the same aggregate
 * question viewed per legal entity rather than per category. Exported so the
 * "Company intelligence" nav entry can render it standalone without a second
 * implementation of the same query.
 */
export function CompanyIntelligencePanel() {
  const { data, error, isLoading, mutate } = useSWR<CompaniesResponse>('/api/email-intelligence/companies?limit=50', apiFetch)
  const companies = data?.companies ?? []

  return (
    <Card>
      <CardHeader
        title="Company intelligence"
        subtitle="Mail volume, unread load and risk per legal entity"
        icon={Building2}
        action={<Button onClick={() => void mutate()}><RefreshCw className="size-3.5" />Refresh</Button>}
      />
      {error && <div className="p-4"><ErrorNotice message={error.message} onRetry={() => void mutate()} /></div>}
      {isLoading ? (
        <Loading label="Loading companies" />
      ) : companies.length === 0 ? (
        <Empty
          title="No companies with mail"
          body="Companies are matched from the organisation master against sender domains and mailbox mappings. Add companies or sync mail to populate this view."
          icon={Building2}
        />
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-100 bg-slate-50/60 text-[10px] font-bold uppercase tracking-wider text-slate-400">
              <tr>
                <th className="px-4 py-2.5">Company</th>
                <th className="px-4 py-2.5">Identifiers</th>
                <th className="px-4 py-2.5 text-right">Total</th>
                <th className="px-4 py-2.5 text-right">Unread</th>
                <th className="px-4 py-2.5 text-right">P0</th>
                <th className="px-4 py-2.5 text-right">P1</th>
                <th className="px-4 py-2.5 text-right">Risky</th>
                <th className="px-4 py-2.5">Last received</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {companies.map((company) => (
                <tr key={company.id} className="hover:bg-slate-50/60">
                  <td className="px-4 py-3">
                    <p className="font-semibold text-[#173a5b]">{company.legalName}</p>
                    {company.tradeName && <p className="text-[10px] text-slate-400">{company.tradeName}</p>}
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex flex-wrap gap-1">
                      {company.companyCode && <Badge tone="muted">{company.companyCode}</Badge>}
                      {company.gstin && <Badge tone="muted">GSTIN</Badge>}
                      {company.pan && <Badge tone="muted">PAN</Badge>}
                      {company.cin && <Badge tone="muted">CIN</Badge>}
                      {company.groupCode && <Badge tone="info">{company.groupCode}</Badge>}
                    </div>
                  </td>
                  <td className="px-4 py-3 text-right font-semibold tabular-nums text-[#173a5b]">{company.volume.total}</td>
                  <td className="px-4 py-3 text-right tabular-nums text-slate-500">{company.volume.unread}</td>
                  <td className={`px-4 py-3 text-right font-semibold tabular-nums ${company.volume.p0 > 0 ? 'text-rose-600' : 'text-slate-400'}`}>{company.volume.p0}</td>
                  <td className={`px-4 py-3 text-right tabular-nums ${company.volume.p1 > 0 ? 'text-amber-600' : 'text-slate-400'}`}>{company.volume.p1}</td>
                  <td className={`px-4 py-3 text-right tabular-nums ${company.volume.risky > 0 ? 'text-rose-600' : 'text-slate-400'}`}>{company.volume.risky}</td>
                  <td className="px-4 py-3 text-[10px] text-slate-400">{formatDateTime(company.volume.lastReceivedAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  )
}

function QualityStat({ label, value, tone }: { label: string; value: string | number; tone?: 'success' | 'warning' | 'danger' }) {
  return (
    <div className="rounded-lg border border-slate-200 bg-[#f8fbfd] p-3">
      <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">{label}</p>
      <p className={`mt-1.5 text-base font-bold tabular-nums ${tone === 'danger' ? 'text-rose-600' : tone === 'warning' ? 'text-amber-600' : tone === 'success' ? 'text-emerald-600' : 'text-[#173a5b]'}`}>
        {value}
      </p>
    </div>
  )
}
