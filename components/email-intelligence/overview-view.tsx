'use client'

import { useState } from 'react'
import useSWR from 'swr'
import {
  Activity, AlertTriangle, ArrowRight, Bot, Clock, Database, Inbox, Mail,
  Paperclip, RefreshCw, ShieldAlert, ShieldCheck, Users,
} from 'lucide-react'
import {
  Badge, BarRow, Button, Card, CardHeader, Empty, ErrorNotice, Loading, Metric,
  ViewHeader, severityTone, statusTone, titleCase,
} from './primitives'
import { apiFetch, buildQuery, formatBytes, formatDateTime, formatRelative } from './types'

type OverviewResponse = {
  role: string
  department: string | null
  categoryScope: string[] | '*'
  windowDays: number
  totals: {
    total: number; unread: number; starred: number; withAttachments: number; needsReview: number
    aiCompleted: number; aiFallback: number; aiPending: number; quarantined: number
    actionRequired: number; oldest: string | null; newest: string | null
  }
  byCategory: { category: string; count: number }[]
  byDepartment: { department: string; count: number }[]
  byPriority: { priority: string; count: number }[]
  bySecurity: { securityStatus: string; count: number; avgRisk: number }[]
  byFolder: { folder: string; count: number }[]
  timeline: { day: string; count: number; risky: number }[]
  topSenders: { sender: string; senderName: string | null; count: number }[]
  security: {
    alerts: number; critical: number; high: number; open: number; quarantined: number; resolved: number
    threatCounts: { type: string; count: number }[]
  }
  attachments: { total: number; bytes: number; risky: number; pendingOcr: number }
  actionItems: { open: number; inProgress: number; overdue: number; completed: number }
  threads: { total: number; withOpenAction: number }
  intelligence: { records: number; avgConfidence: number; lowConfidence: number; tokens: number }
  accounts: {
    id: string; provider: string; emailAddress: string; connectionStatus: string; syncStatus: string
    lastSyncedAt: string | null; isActive: boolean; syncError: string | null
    totalMessages: number; unreadMessages: number; pendingProcessing: number; securityAlerts: number
  }[]
  recentAlerts: {
    id: string; messageId: string | null; severity: string; riskScore: number; threatTypes: string[]
    explanation: string | null; status: string; createdAt: string; subject: string | null
    sender: string | null; senderName: string | null; receivedAt: string | null; category: string | null
  }[]
}

const WINDOWS = [7, 30, 90]

/**
 * Email Intelligence overview. The landing surface for the module: one call to
 * the aggregate endpoint gives volume, pipeline health, security posture, task
 * load and mailbox state, so the operator sees the whole system before drilling
 * into a specific view.
 */
export function OverviewView({ onNavigate, onNotice }: {
  onNavigate: (view: string) => void
  onNotice: (message: string) => void
}) {
  const [days, setDays] = useState(30)
  const { data, error, isLoading, mutate } = useSWR<OverviewResponse>(
    `/api/email-intelligence/intelligence${buildQuery({ days })}`, apiFetch, { keepPreviousData: true },
  )

  if (isLoading) {
    return (
      <div className="mx-auto max-w-[1440px] px-4 py-6 sm:px-7 lg:px-9">
        <Card><Loading label="Building the Email Intelligence overview" /></Card>
      </div>
    )
  }

  return (
    <div className="mx-auto max-w-[1440px] px-4 py-6 sm:px-7 lg:px-9">
      <ViewHeader
        eyebrow="V-INTEL MAIL · EMAIL INTELLIGENCE 360"
        title="Email intelligence overview"
        description="Every connected mailbox in one governed view: volume, classification quality, security posture, task load and pipeline health."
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

      {data && (
        <>
          <div className="mb-4 flex flex-wrap items-center gap-2">
            <Badge tone="info">Window: last {data.windowDays} days</Badge>
            <Badge tone="muted">Role: {titleCase(data.role)}</Badge>
            {data.department && <Badge tone="muted">Department: {data.department}</Badge>}
            <Badge tone="muted">Scope: {data.categoryScope === '*' ? 'all categories' : `${data.categoryScope.length} categories`}</Badge>
            {data.totals.newest && <Badge tone="muted">Newest mail {formatRelative(data.totals.newest)}</Badge>}
          </div>

          <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Metric label="Emails" value={data.totals.total} icon={Inbox} detail={`${data.totals.unread} unread · ${data.totals.starred} important`} />
            <Metric
              label="Security alerts"
              value={data.security.alerts}
              icon={ShieldAlert}
              tone={data.security.critical > 0 ? 'danger' : data.security.open > 0 ? 'warning' : 'success'}
              detail={`${data.security.critical} critical · ${data.security.open} open · ${data.totals.quarantined} quarantined`}
            />
            <Metric
              label="Action items"
              value={data.actionItems.open + data.actionItems.inProgress}
              icon={Clock}
              tone={data.actionItems.overdue > 0 ? 'danger' : 'neutral'}
              detail={`${data.actionItems.overdue} overdue · ${data.actionItems.completed} completed`}
            />
            <Metric
              label="AI pipeline"
              value={`${data.intelligence.records}`}
              icon={Bot}
              tone={data.totals.aiPending > 0 ? 'warning' : 'success'}
              detail={`${data.totals.aiCompleted} done · ${data.totals.aiPending} pending · ${Math.round(data.intelligence.avgConfidence * 100)}% avg confidence`}
            />
          </div>

          {data.accounts.length === 0 && (
            <Card className="mb-5 border-cyan-200 bg-cyan-50/40">
              <div className="flex flex-col gap-3 p-5 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-start gap-3">
                  <Mail className="mt-0.5 size-5 shrink-0 text-primary" />
                  <div>
                    <h2 className="text-sm font-bold text-[#102d4b]">No mailboxes connected yet</h2>
                    <p className="mt-1 max-w-xl text-xs leading-5 text-slate-600">
                      Connect an IMAP mailbox to sync live mail, or import .eml / .mbox files to populate the workspace without storing credentials.
                    </p>
                  </div>
                </div>
                <Button variant="primary" onClick={() => onNavigate('Mailboxes')} className="shrink-0">
                  Connect a mailbox<ArrowRight className="size-3.5" />
                </Button>
              </div>
            </Card>
          )}

          <div className="mb-5 grid gap-4 lg:grid-cols-3">
            <Card className="lg:col-span-2">
              <CardHeader
                title="Mailbox health"
                subtitle="Connection state, sync state and per-mailbox backlog"
                icon={Mail}
                action={<Button onClick={() => onNavigate('Mailboxes')}>Manage<ArrowRight className="size-3.5" /></Button>}
              />
              {data.accounts.length === 0 ? (
                <Empty title="No mailboxes" body="Connect a mailbox or import files to begin." icon={Mail} />
              ) : (
                <ul className="divide-y divide-slate-100">
                  {data.accounts.map((account) => (
                    <li key={account.id} className="flex flex-col justify-between gap-3 px-5 py-3.5 sm:flex-row sm:items-center">
                      <div className="min-w-0">
                        <p className="truncate text-xs font-semibold text-[#173a5b]">{account.emailAddress}</p>
                        <p className="mt-0.5 text-[10px] text-slate-400">
                          {account.provider} · last sync {account.lastSyncedAt ? formatRelative(account.lastSyncedAt) : 'never'}
                        </p>
                        {account.syncError && <p className="mt-1 text-[10px] text-rose-600">{account.syncError}</p>}
                      </div>
                      <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                        <Badge tone={statusTone(account.connectionStatus)}>{titleCase(account.connectionStatus)}</Badge>
                        <Badge tone={statusTone(account.syncStatus)}>{titleCase(account.syncStatus)}</Badge>
                        <Badge tone="muted">{account.totalMessages} msgs</Badge>
                        {account.pendingProcessing > 0 && <Badge tone="warning">{account.pendingProcessing} pending</Badge>}
                        {account.securityAlerts > 0 && <Badge tone="danger">{account.securityAlerts} alerts</Badge>}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </Card>

            <Card>
              <CardHeader
                title="Latest security findings"
                subtitle="Highest risk first"
                icon={ShieldAlert}
                action={<Button onClick={() => onNavigate('Security & DLP')}>Review<ArrowRight className="size-3.5" /></Button>}
              />
              {data.recentAlerts.length === 0 ? (
                <Empty title="No findings" body="Inbound mail is scanned on ingest for phishing, spoofing and dangerous attachments." icon={ShieldCheck} />
              ) : (
                <ul className="max-h-[300px] divide-y divide-slate-100 overflow-y-auto">
                  {data.recentAlerts.map((alert) => (
                    <li key={alert.id} className="px-4 py-3">
                      <div className="mb-1 flex flex-wrap items-center gap-1.5">
                        <Badge tone={severityTone(alert.severity)}>{titleCase(alert.severity)}</Badge>
                        <Badge tone={statusTone(alert.status)}>{titleCase(alert.status)}</Badge>
                        <Badge tone="muted">Risk {alert.riskScore}</Badge>
                      </div>
                      <p className="truncate text-xs font-semibold text-[#173a5b]">{alert.subject || '(no subject)'}</p>
                      <p className="mt-0.5 truncate text-[10px] text-slate-400">
                        {alert.senderName || alert.sender} · {formatRelative(alert.receivedAt ?? alert.createdAt)}
                      </p>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </div>

          <div className="mb-5 grid gap-4 lg:grid-cols-3">
            <Card>
              <CardHeader title="By category" subtitle="Classification across the window" icon={Database} />
              <Distribution rows={data.byCategory} labelKey="category" empty="Nothing classified yet." />
            </Card>
            <Card>
              <CardHeader title="By department" subtitle="Routing load per team" icon={Users} />
              <Distribution rows={data.byDepartment} labelKey="department" empty="Nothing routed yet." />
            </Card>
            <Card>
              <CardHeader title="By priority" subtitle="Triage pressure" icon={AlertTriangle} />
              {data.byPriority.length === 0 ? (
                <p className="p-4 text-center text-[11px] text-slate-400">No prioritised mail yet.</p>
              ) : (
                <div className="space-y-2.5 p-4">
                  {data.byPriority.map((row) => (
                    <BarRow
                      key={row.priority}
                      label={row.priority}
                      value={row.count}
                      total={Math.max(...data.byPriority.map((entry) => entry.count), 1)}
                      tone={row.priority === 'P0' ? 'danger' : row.priority === 'P1' ? 'warning' : 'info'}
                    />
                  ))}
                </div>
              )}
            </Card>
          </div>

          <div className="mb-5 grid gap-4 lg:grid-cols-3">
            <Card className="lg:col-span-2">
              <CardHeader title="Daily volume" subtitle="Emails per day, with the risky subset highlighted" icon={Activity} />
              {data.timeline.length === 0 ? (
                <Empty title="No activity in this window" body="Widen the window or sync a mailbox to populate the trend." icon={Activity} />
              ) : (
                <div className="flex h-[160px] items-end gap-1 p-4">
                  {data.timeline.map((day) => {
                    const max = Math.max(...data.timeline.map((entry) => entry.count), 1)
                    return (
                      <div key={day.day} className="flex flex-1 flex-col items-center justify-end gap-0.5">
                        {day.risky > 0 && (
                          <span
                            className="w-full rounded-t bg-rose-500"
                            style={{ height: `${Math.max((day.risky / max) * 100, 2)}%` }}
                            title={`${day.day} — ${day.risky} risky`}
                          />
                        )}
                        <span
                          className={`w-full ${day.risky > 0 ? 'rounded-b' : 'rounded-t'} bg-cyan-400`}
                          style={{ height: `${Math.max(((day.count - day.risky) / max) * 100, day.count > 0 ? 2 : 0)}%` }}
                          title={`${day.day} — ${day.count} email(s), ${day.risky} risky`}
                        />
                      </div>
                    )
                  })}
                </div>
              )}
            </Card>

            <Card>
              <CardHeader title="Top senders" subtitle="Most frequent in the window" icon={Users} />
              {data.topSenders.length === 0 ? (
                <Empty title="No senders yet" body="Senders appear once mail has been ingested." icon={Users} />
              ) : (
                <ul className="max-h-[220px] divide-y divide-slate-100 overflow-y-auto">
                  {data.topSenders.map((sender) => (
                    <li key={sender.sender} className="flex items-center justify-between gap-3 px-4 py-2.5">
                      <div className="min-w-0">
                        <p className="truncate text-xs font-semibold text-[#173a5b]">{sender.senderName || sender.sender}</p>
                        <p className="truncate text-[10px] text-slate-400">{sender.sender}</p>
                      </div>
                      <Badge tone="info">{sender.count}</Badge>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </div>

          <div className="grid gap-4 lg:grid-cols-4">
            <Card>
              <CardHeader title="Pipeline health" icon={Bot} />
              <div className="grid grid-cols-2 gap-2.5 p-4">
                <SmallStat label="AI completed" value={data.totals.aiCompleted} />
                <SmallStat label="Rules fallback" value={data.totals.aiFallback} />
                <SmallStat label="Pending" value={data.totals.aiPending} tone={data.totals.aiPending > 0 ? 'warning' : undefined} />
                <SmallStat label="Needs review" value={data.totals.needsReview} tone={data.totals.needsReview > 0 ? 'warning' : undefined} />
                <SmallStat label="Low confidence" value={data.intelligence.lowConfidence} />
                <SmallStat label="Tokens" value={data.intelligence.tokens.toLocaleString()} />
              </div>
            </Card>

            <Card>
              <CardHeader title="Attachments" icon={Paperclip} />
              <div className="grid grid-cols-2 gap-2.5 p-4">
                <SmallStat label="Files" value={data.attachments.total} />
                <SmallStat label="Size" value={formatBytes(data.attachments.bytes)} />
                <SmallStat label="Risky" value={data.attachments.risky} tone={data.attachments.risky > 0 ? 'danger' : undefined} />
                <SmallStat label="Pending OCR" value={data.attachments.pendingOcr} tone={data.attachments.pendingOcr > 0 ? 'warning' : undefined} />
              </div>
            </Card>

            <Card>
              <CardHeader title="Threads" icon={Inbox} />
              <div className="grid grid-cols-2 gap-2.5 p-4">
                <SmallStat label="Conversations" value={data.threads.total} />
                <SmallStat label="Open action" value={data.threads.withOpenAction} tone={data.threads.withOpenAction > 0 ? 'warning' : undefined} />
                <SmallStat label="Folders" value={data.byFolder.length} />
                <SmallStat label="Action required" value={data.totals.actionRequired} tone={data.totals.actionRequired > 0 ? 'warning' : undefined} />
              </div>
            </Card>

            <Card>
              <CardHeader title="Security posture" icon={ShieldCheck} />
              <div className="grid grid-cols-2 gap-2.5 p-4">
                <SmallStat label="Critical" value={data.security.critical} tone={data.security.critical > 0 ? 'danger' : undefined} />
                <SmallStat label="High risk" value={data.security.high} tone={data.security.high > 0 ? 'warning' : undefined} />
                <SmallStat label="Quarantined" value={data.security.quarantined} />
                <SmallStat label="Resolved" value={data.security.resolved} tone="success" />
              </div>
              {data.security.threatCounts.length > 0 && (
                <div className="space-y-2 border-t border-slate-100 p-4">
                  {data.security.threatCounts.slice(0, 4).map((threat) => (
                    <BarRow
                      key={threat.type}
                      label={titleCase(threat.type)}
                      value={threat.count}
                      total={data.security.threatCounts[0]?.count ?? 1}
                      tone="danger"
                    />
                  ))}
                </div>
              )}
            </Card>
          </div>

          {data.totals.total === 0 && (
            <Card className="mt-5">
              <Empty
                title="The workspace is empty"
                body="Nothing has been ingested in this window. Connect a mailbox and run a sync, or import an .eml / .mbox export — each message then runs classification, security scanning, RAG indexing and action-item extraction."
                icon={Inbox}
              />
              <div className="flex flex-wrap justify-center gap-2 border-t border-slate-100 p-4">
                <Button variant="primary" onClick={() => onNavigate('Mailboxes')}>Connect a mailbox</Button>
                <Button onClick={() => onNavigate('Search & discovery')}>Search</Button>
                <Button onClick={() => onNavigate('Mail settings')}>Governance</Button>
              </div>
            </Card>
          )}

          {data.totals.oldest && (
            <p className="mt-5 text-center text-[10px] text-slate-400">
              Coverage {formatDateTime(data.totals.oldest)} to {formatDateTime(data.totals.newest)}
            </p>
          )}
        </>
      )}
    </div>
  )
}

/**
 * Renders one aggregate bucket list. The intelligence endpoint returns several
 * distributions that differ only in their label key, so they share this rather
 * than each view re-implementing the same bar list.
 */
function Distribution({ rows, labelKey, empty }: {
  rows: Record<string, unknown>[]
  labelKey: string
  empty: string
}) {
  const buckets = rows
    .map((row) => ({ label: String(row[labelKey] ?? ''), count: Number(row.count ?? 0) }))
    .filter((bucket) => bucket.count > 0)

  if (buckets.length === 0) {
    return <p className="p-4 text-center text-[11px] text-slate-400">{empty}</p>
  }
  const max = Math.max(...buckets.map((bucket) => bucket.count), 1)
  return (
    <div className="space-y-2.5 p-4">
      {buckets.map((bucket) => (
        <BarRow key={bucket.label} label={titleCase(bucket.label)} value={bucket.count} total={max} />
      ))}
    </div>
  )
}

function SmallStat({ label, value, tone }: { label: string; value: string | number; tone?: 'success' | 'warning' | 'danger' }) {
  return (
    <div className="rounded-lg border border-slate-200 bg-[#f8fbfd] p-2.5">
      <p className="text-[9px] font-semibold uppercase tracking-wider text-slate-400">{label}</p>
      <p className={`mt-1 text-sm font-bold tabular-nums ${tone === 'danger' ? 'text-rose-600' : tone === 'warning' ? 'text-amber-600' : tone === 'success' ? 'text-emerald-600' : 'text-[#173a5b]'}`}>
        {value}
      </p>
    </div>
  )
}
