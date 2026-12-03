'use client'

import { useMemo, useState } from 'react'
import useSWR from 'swr'
import {
  AlertTriangle, CheckCircle2, FileWarning, Link2, LoaderCircle, RefreshCw,
  ShieldAlert, ShieldCheck, ShieldX, XCircle,
} from 'lucide-react'
import {
  Badge, BarRow, Button, Card, CardHeader, Empty, ErrorNotice, Loading, Metric, ViewHeader,
  inputClass, severityTone, statusTone, titleCase,
} from './primitives'
import {
  apiFetch, apiSend, buildQuery, formatBytes, formatDateTime, formatRelative,
  type RiskyAttachment, type SecurityAlert,
} from './types'

type SecurityResponse = {
  alerts: SecurityAlert[]
  total: number
  summary: {
    total: number; critical: number; highRisk: number; suspicious: number; informational: number
    open: number; quarantined: number; resolved: number; falsePositive: number; avgRisk: number
  }
  threatCounts: { type: string; count: number }[]
  riskyAttachments: RiskyAttachment[]
  threatVocabulary: string[]
  canManageSecurity: boolean
}

const SEVERITIES = ['critical', 'high_risk', 'suspicious', 'informational']
const STATUSES = ['open', 'investigating', 'quarantined', 'resolved', 'false_positive']

/**
 * Security & DLP console. Shows every alert the scanner raised, the threat mix,
 * and risky attachments, and lets a privileged actor quarantine, release,
 * resolve or mark a false positive. Each transition is audited server-side.
 */
export function SecurityView({ onNotice }: { onNotice: (message: string) => void }) {
  const [filters, setFilters] = useState({ severity: '', status: '', threatType: '' })
  const [busyId, setBusyId] = useState<string | null>(null)
  const [noteFor, setNoteFor] = useState<string | null>(null)
  const [note, setNote] = useState('')

  const query = useMemo(() => buildQuery({ limit: 100, ...filters }), [filters])
  const { data, error, isLoading, mutate } = useSWR<SecurityResponse>(
    `/api/email-intelligence/security${query}`, apiFetch, { keepPreviousData: true },
  )

  const alerts = data?.alerts ?? []
  const summary = data?.summary
  const threatCounts = data?.threatCounts ?? []
  const threatTotal = threatCounts.reduce((sum, entry) => sum + entry.count, 0)
  const canManage = data?.canManageSecurity ?? false

  async function transition(alert: SecurityAlert, status: string, resolutionNote?: string) {
    setBusyId(alert.id)
    const result = await apiSend('/api/email-intelligence/security', 'PATCH', {
      alertId: alert.id, status, note: resolutionNote ?? null,
    })
    setBusyId(null)
    setNoteFor(null)
    setNote('')
    if (!result.ok) { onNotice(result.error ?? 'Unable to update this alert.'); return }
    onNotice(`Alert moved to ${titleCase(status)}.`)
    await mutate()
  }

  return (
    <div className="mx-auto max-w-[1440px] px-4 py-6 sm:px-7 lg:px-9">
      <ViewHeader
        eyebrow="V-INTEL MAIL · SECURITY & DLP"
        title="Security & DLP"
        description="Every phishing, malware, spoofing, data-leak and dangerous-attachment finding across connected mailboxes, with quarantine and resolution controls."
      >
        <Button onClick={() => void mutate()}><RefreshCw className="size-3.5" />Refresh</Button>
      </ViewHeader>

      {!canManage && (
        <div className="mb-5 flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50/60 p-4">
          <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-600" />
          <p className="text-[11px] leading-5 text-amber-800">
            Your role can review security findings but cannot resolve them. Only Super Admin, Admin or IT Administrator may quarantine, release or close an alert.
          </p>
        </div>
      )}

      {summary && (
        <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Metric label="Total findings" value={summary.total} icon={ShieldAlert} />
          <Metric label="Critical" value={summary.critical} icon={ShieldX} tone={summary.critical > 0 ? 'danger' : 'neutral'} detail={`${summary.highRisk} high risk`} />
          <Metric label="Open" value={summary.open} icon={AlertTriangle} tone={summary.open > 0 ? 'warning' : 'neutral'} detail={`${summary.quarantined} quarantined`} />
          <Metric label="Resolved" value={summary.resolved} icon={ShieldCheck} tone="success" detail={`${summary.falsePositive} false positive · avg risk ${Math.round(summary.avgRisk)}`} />
        </div>
      )}

      <div className="mb-5 grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-1">
          <CardHeader title="Threat mix" subtitle="Findings by threat type" icon={ShieldAlert} />
          <div className="space-y-2.5 p-4">
            {threatCounts.length === 0 ? (
              <p className="py-6 text-center text-[11px] text-slate-400">No threats recorded yet.</p>
            ) : threatCounts.map((entry) => (
              <BarRow
                key={entry.type}
                label={titleCase(entry.type)}
                value={entry.count}
                total={threatCounts[0]?.count ?? 1}
                tone={entry.type === 'phishing' || entry.type === 'malware' ? 'danger' : entry.type === 'data_leak' ? 'warning' : 'info'}
              />
            ))}
            {threatTotal > 0 && <p className="pt-1 text-[10px] text-slate-400">{threatTotal} threat tag(s) across all alerts.</p>}
          </div>
        </Card>

        <Card className="lg:col-span-2">
          <CardHeader title="Risky attachments" subtitle="Medium, high and critical risk files received" icon={FileWarning} />
          {isLoading ? (
            <Loading label="Loading attachments" />
          ) : (data?.riskyAttachments.length ?? 0) === 0 ? (
            <Empty title="No risky attachments" body="Attachments are scanned on ingest for dangerous types, archives, password protection and executable content." icon={FileWarning} />
          ) : (
            <ul className="max-h-[320px] divide-y divide-slate-100 overflow-y-auto">
              {data!.riskyAttachments.map((attachment) => (
                <li key={attachment.id} className="flex items-center justify-between gap-3 px-4 py-3">
                  <div className="min-w-0">
                    <p className="truncate text-xs font-semibold text-[#173a5b]">{attachment.filename}</p>
                    <p className="mt-0.5 truncate text-[10px] text-slate-400">
                      {attachment.sender ?? 'unknown sender'} · {formatBytes(attachment.sizeBytes)}
                      {attachment.isArchive ? ' · archive' : ''}{attachment.isPasswordProtected ? ' · password protected' : ''}
                      {attachment.receivedAt ? ` · ${formatRelative(attachment.receivedAt)}` : ''}
                    </p>
                  </div>
                  <Badge tone={attachment.riskLevel === 'critical' ? 'danger' : attachment.riskLevel === 'high' ? 'warning' : 'info'}>
                    {titleCase(attachment.riskLevel)}
                  </Badge>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      <Card className="mb-5">
        <div className="flex flex-wrap items-end gap-3 p-4">
          <label className="flex flex-col gap-1.5">
            <span className="text-[11px] font-semibold text-slate-600">Severity</span>
            <select value={filters.severity} onChange={(event) => setFilters((current) => ({ ...current, severity: event.target.value }))} className={`${inputClass} min-w-[140px]`}>
              <option value="">All</option>
              {SEVERITIES.map((severity) => <option key={severity} value={severity}>{titleCase(severity)}</option>)}
            </select>
          </label>
          <label className="flex flex-col gap-1.5">
            <span className="text-[11px] font-semibold text-slate-600">Status</span>
            <select value={filters.status} onChange={(event) => setFilters((current) => ({ ...current, status: event.target.value }))} className={`${inputClass} min-w-[140px]`}>
              <option value="">All</option>
              {STATUSES.map((status) => <option key={status} value={status}>{titleCase(status)}</option>)}
            </select>
          </label>
          <label className="flex flex-col gap-1.5">
            <span className="text-[11px] font-semibold text-slate-600">Threat type</span>
            <select value={filters.threatType} onChange={(event) => setFilters((current) => ({ ...current, threatType: event.target.value }))} className={`${inputClass} min-w-[180px]`}>
              <option value="">All</option>
              {(data?.threatVocabulary ?? []).map((threat) => <option key={threat} value={threat}>{titleCase(threat)}</option>)}
            </select>
          </label>
          {(filters.severity || filters.status || filters.threatType) && (
            <Button variant="ghost" onClick={() => setFilters({ severity: '', status: '', threatType: '' })}>Clear filters</Button>
          )}
        </div>
      </Card>

      {error && <ErrorNotice message={error.message} onRetry={() => void mutate()} />}

      <Card>
        <CardHeader title="Security alerts" subtitle={`${data?.total ?? 0} finding(s) matching the current filter`} icon={ShieldAlert} />
        {isLoading ? (
          <Loading label="Loading security alerts" />
        ) : alerts.length === 0 ? (
          <Empty
            title="No security findings"
            body="Nothing matched this filter. Inbound mail is scanned on ingest for phishing, spoofing, authentication failures, dangerous attachments and data-leak patterns."
            icon={ShieldCheck}
          />
        ) : (
          <ul className="divide-y divide-slate-100">
            {alerts.map((alert) => {
              const busy = busyId === alert.id
              const threats = Array.isArray(alert.threatTypes) ? alert.threatTypes : []
              const urls = Array.isArray(alert.suspiciousUrls) ? alert.suspiciousUrls.map(String) : []
              return (
                <li key={alert.id} className="p-5">
                  <div className="flex flex-col justify-between gap-3 lg:flex-row lg:items-start">
                    <div className="min-w-0 flex-1">
                      <div className="mb-2 flex flex-wrap items-center gap-1.5">
                        <Badge tone={severityTone(alert.severity)}>{titleCase(alert.severity)}</Badge>
                        <Badge tone={statusTone(alert.status)}>{titleCase(alert.status)}</Badge>
                        <Badge tone="muted">Risk {alert.riskScore}</Badge>
                        {alert.classification && <Badge tone="info">{titleCase(alert.classification)}</Badge>}
                        {threats.map((threat) => <Badge key={threat} tone="danger">{titleCase(threat)}</Badge>)}
                      </div>
                      <h3 className="truncate text-sm font-semibold text-[#102d4b]">{alert.subject || '(no subject)'}</h3>
                      <p className="mt-0.5 truncate text-xs text-slate-500">
                        {alert.senderName ? `${alert.senderName} <${alert.sender}>` : alert.sender}
                        {alert.senderDomain ? ` · ${alert.senderDomain}` : ''}
                      </p>
                      {alert.explanation && <p className="mt-2 text-xs leading-5 text-slate-600">{alert.explanation}</p>}
                      {urls.length > 0 && (
                        <div className="mt-2 flex flex-wrap items-center gap-1.5">
                          <Link2 className="size-3 text-rose-500" />
                          {urls.slice(0, 4).map((url) => (
                            <code key={url} className="max-w-[280px] truncate rounded bg-rose-50 px-1.5 py-0.5 text-[10px] text-rose-700">{url}</code>
                          ))}
                        </div>
                      )}
                      <p className="mt-2 text-[10px] text-slate-400">
                        {formatDateTime(alert.receivedAt ?? alert.createdAt)} · {alert.category ?? 'uncategorised'} · {alert.department ?? 'unassigned'}
                        {alert.resolvedBy ? ` · resolved by ${alert.resolvedBy}` : ''}
                      </p>
                      {alert.resolutionNote && (
                        <p className="mt-1.5 rounded-lg bg-slate-50 px-3 py-2 text-[11px] leading-4 text-slate-600">
                          <span className="font-semibold">Resolution note:</span> {alert.resolutionNote}
                        </p>
                      )}
                    </div>

                    {canManage && (
                      <div className="flex shrink-0 flex-wrap items-center gap-2">
                        {alert.status !== 'quarantined' && (
                          <Button variant="danger" onClick={() => void transition(alert, 'quarantined')} disabled={busy}>
                            {busy ? <LoaderCircle className="size-3.5 animate-spin" /> : <ShieldX className="size-3.5" />}Quarantine
                          </Button>
                        )}
                        {alert.status === 'quarantined' && (
                          <Button onClick={() => void transition(alert, 'resolved')} disabled={busy}>
                            {busy ? <LoaderCircle className="size-3.5 animate-spin" /> : <CheckCircle2 className="size-3.5" />}Release
                          </Button>
                        )}
                        {alert.status !== 'resolved' && alert.status !== 'false_positive' && (
                          <Button onClick={() => void transition(alert, 'resolved')} disabled={busy}>
                            <CheckCircle2 className="size-3.5" />Resolve
                          </Button>
                        )}
                        <Button
                          variant="ghost"
                          onClick={() => { setNoteFor(noteFor === alert.id ? null : alert.id); setNote(alert.resolutionNote ?? '') }}
                          disabled={busy}
                        >
                          <XCircle className="size-3.5" />False positive
                        </Button>
                      </div>
                    )}
                  </div>

                  {noteFor === alert.id && canManage && (
                    <div className="mt-3 rounded-lg border border-slate-200 bg-slate-50 p-3">
                      <label className="flex flex-col gap-1.5">
                        <span className="text-[11px] font-semibold text-slate-600">Resolution note</span>
                        <textarea
                          value={note}
                          onChange={(event) => setNote(event.target.value)}
                          rows={2}
                          maxLength={1000}
                          placeholder="Why this is a false positive, or what action was taken."
                          className="w-full rounded-lg border border-slate-200 bg-white p-2.5 text-xs leading-5 text-slate-700 outline-none focus:border-cyan-400"
                        />
                      </label>
                      <div className="mt-2 flex items-center gap-2">
                        <Button variant="primary" onClick={() => void transition(alert, 'false_positive', note)} disabled={busy}>
                          Confirm false positive
                        </Button>
                        <Button variant="ghost" onClick={() => setNoteFor(null)}>Cancel</Button>
                      </div>
                    </div>
                  )}
                </li>
              )
            })}
          </ul>
        )}
      </Card>
    </div>
  )
}
