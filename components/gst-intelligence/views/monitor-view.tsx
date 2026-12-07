'use client'

import { useState } from 'react'
import useSWR from 'swr'
import { Activity, Radar, ScanSearch } from 'lucide-react'
import { Button, Card, CardHeader, Metric, ViewHeader, formatDate } from '../primitives'
import { postGst, type SurfaceProps } from './shared'
import { Outcome, Pill, SimpleTable } from './bits'

type Source = {
  id: string; source_code: string; name: string; jurisdiction_code: string; listing_url: string | null; link_pattern: string | null; monitor_enabled: boolean
  poll_minutes: number | null; auto_ingest: boolean; health: string; last_checked_at: string | null; last_success_at: string | null; last_change_at: string | null
  failure_reason: string | null; consecutive_failures: number | null; official_owner: string | null; items: number; pending: number; queued: number
}
type Run = { id: string; source_code: string; trigger: string; started_at: string; finished_at: string | null; status: string; links_found: number; new_items: number; ingested: number; error: string | null }
type Item = { id: string; source_code: string; url: string; title: string; status: string; first_seen_at: string; queue_id: string | null; error: string | null }
type Status = { sources: Source[]; runs: Run[]; items: Item[]; scheduler: { running: boolean; startedAt: string | null; lastTickAt: string | null; tickMinutes: number; reason?: string } }

const fetcher = (url: string) => fetch(url, { cache: 'no-store' }).then(async (response) => {
  const body = await response.json()
  if (!response.ok) throw new Error(body?.error ?? 'Request failed')
  return body
})
const healthTone = (health: string) => (health === 'HEALTHY' ? 'success' : health === 'FAILING' || health === 'BLOCKED' ? 'danger' : health === 'DEGRADED' ? 'warning' : 'neutral') as 'success' | 'danger' | 'warning' | 'neutral'
const every = (minutes: number | null) => (!minutes ? '—' : minutes % 1440 === 0 ? `${minutes / 1440} day(s)` : minutes % 60 === 0 ? `${minutes / 60} h` : `${minutes} min`)
const POLLS = [30, 60, 120, 360, 720, 1440, 10080]

/** Monitored official sources (menu 11) and their health (menu 01). */
export function MonitorView({ panel, onNotice, onRefresh }: SurfaceProps) {
  const { data, mutate } = useSWR<Status>('/api/gst-intelligence/sources', fetcher, { refreshInterval: 60_000 })
  const [busy, setBusy] = useState<string | null>(null)
  const [outcome, setOutcome] = useState<{ kind: 'ok' | 'error'; message: string } | null>(null)

  async function act(id: string, body: Record<string, unknown>, describe: (result: Record<string, unknown>) => string) {
    setBusy(id)
    setOutcome(null)
    try {
      const result = await postGst<Record<string, unknown>>('/api/gst-intelligence/sources', body)
      const message = describe(result)
      setOutcome({ kind: 'ok', message })
      onNotice(message)
      void mutate()
      onRefresh()
    } catch (error) {
      setOutcome({ kind: 'error', message: error instanceof Error ? error.message : 'The request failed' })
    } finally {
      setBusy(null)
    }
  }

  const sources = data?.sources ?? []
  const healthView = panel === 'Source health'
  const failing = sources.filter((item) => item.health === 'FAILING' || item.health === 'BLOCKED').length
  const healthy = sources.filter((item) => item.health === 'HEALTHY').length
  const scheduler = data?.scheduler

  return (
    <div className="space-y-5" data-monitor-view>
      <ViewHeader eyebrow={healthView ? 'Menu 01 · National Engine' : 'Menu 11 · Automatic Legal Updates'} title={panel}
        description="The server checks each official publisher on its own schedule (robots.txt respected, government hosts only). New notifications and circulars go to the update queue for expert review — nothing is published automatically. The first check of a source records what is already there as the baseline." />
      <div className="grid gap-3 sm:grid-cols-4">
        <Metric label="Monitored sources" value={sources.filter((item) => item.monitor_enabled).length} />
        <Metric label="Healthy" value={healthy} tone="success" />
        <Metric label="Failing / blocked" value={failing} tone={failing ? 'danger' : 'success'} />
        <Metric label="Scheduler" value={scheduler?.running ? 'Running' : 'Off'} detail={scheduler?.running ? `every ${scheduler.tickMinutes} min · last ${scheduler.lastTickAt ? formatDate(scheduler.lastTickAt) : 'not yet'}` : scheduler?.reason} />
      </div>
      {outcome && <Outcome kind={outcome.kind} message={outcome.message} />}

      <Card>
        <CardHeader title={healthView ? 'Source health' : 'Monitored sources'} subtitle="Scan now checks the publisher immediately. Auto-ingest sends new documents straight to the review pipeline." icon={healthView ? Activity : Radar} />
        <div className="flex flex-wrap items-center gap-3 border-b border-slate-100 px-5 py-3">
          <Button variant="primary" onClick={() => void act('all', { action: 'scan_all' }, (result) => {
            const list = (result.results as { status: string; newItems: number }[]) ?? []
            return `${list.length} source(s) checked: ${list.filter((item) => item.status === 'OK').length} OK, ${list.filter((item) => item.status !== 'OK').length} failed, ${list.reduce((sum, item) => sum + item.newItems, 0)} new item(s).`
          })} disabled={busy !== null}>{busy === 'all' ? 'Checking all publishers…' : 'Scan all now'}</Button>
        </div>
        <SimpleTable
          empty="No official sources registered."
          head={healthView ? ['Source', 'Health', 'Last success', 'Failures', 'Problem'] : ['Source', 'Health', 'Checks', 'Found', 'Settings', '']}
          rows={sources.map((source) => {
            const title = <span key="n" className="block max-w-[260px]"><span className="font-semibold text-[#173a5b]">{source.name}</span><span className="block truncate text-[10px] text-slate-400" title={source.listing_url ?? ''}>{source.source_code} · {source.listing_url ?? 'no listing page'}</span></span>
            const health = <Pill key="h" tone={healthTone(source.health)}>{source.health}</Pill>
            if (healthView) {
              return [title, health, source.last_success_at ? formatDate(source.last_success_at) : 'never', String(source.consecutive_failures ?? 0),
                <span key="p" className="block max-w-[340px] text-[10px] leading-4 text-slate-500">{source.failure_reason ?? '—'}</span>]
            }
            return [
              title, health,
              <span key="c" className="text-[10px] leading-4">every {every(source.poll_minutes)}<span className="block text-slate-400">last {source.last_checked_at ? formatDate(source.last_checked_at) : 'never'}</span></span>,
              <span key="f" className="text-[10px] leading-4">{source.items} link(s)<span className="block text-slate-400">{source.pending} new · {source.queued} queued</span></span>,
              <span key="s" className="flex flex-col gap-1 text-[10px]">
                <label className="flex items-center gap-1.5"><input type="checkbox" checked={source.monitor_enabled} disabled={busy !== null} onChange={(event) => void act(`${source.id}:on`, { action: 'configure', sourceId: source.id, monitorEnabled: event.target.checked }, () => `${source.name}: monitoring ${event.target.checked ? 'on' : 'off'}.`)} />Monitor</label>
                <label className="flex items-center gap-1.5"><input type="checkbox" checked={source.auto_ingest} disabled={busy !== null || !source.link_pattern} onChange={(event) => void act(`${source.id}:auto`, { action: 'configure', sourceId: source.id, autoIngest: event.target.checked }, () => `${source.name}: auto-ingest ${event.target.checked ? 'on' : 'off'}.`)} />Auto-ingest</label>
                <select value={source.poll_minutes ?? 60} disabled={busy !== null} onChange={(event) => void act(`${source.id}:poll`, { action: 'configure', sourceId: source.id, pollMinutes: Number(event.target.value) }, () => `${source.name}: checked every ${every(Number(event.target.value))}.`)} className="rounded border border-slate-200 px-1 py-0.5">
                  {[...new Set([...POLLS, source.poll_minutes ?? 60])].sort((a, b) => a - b).map((minutes) => <option key={minutes} value={minutes}>every {every(minutes)}</option>)}
                </select>
              </span>,
              <Button key="b" onClick={() => void act(source.id, { action: 'scan', sourceId: source.id }, (result) => `${source.name}: ${String(result.message)}`)} disabled={busy !== null || !source.listing_url}>{busy === source.id ? 'Checking…' : 'Scan now'}</Button>,
            ]
          })}
        />
      </Card>

      {!healthView && (
        <Card>
          <CardHeader title="Found on the sources" subtitle="Documents that appeared after the baseline, and page changes." icon={ScanSearch} />
          <SimpleTable
            empty="Nothing new since the baseline. New notifications appear here after the next check that finds them."
            head={['Found', 'Source', 'Document', 'Status', '']}
            rows={(data?.items ?? []).map((item) => [
              formatDate(item.first_seen_at), item.source_code,
              <a key="t" href={item.url.replace(/#.*$/, '')} target="_blank" rel="noreferrer noopener" className="block max-w-[360px] text-[11px] text-primary hover:underline">{item.title}</a>,
              <span key="s" className="text-[10px]"><Pill tone={item.status === 'QUEUED' ? 'success' : item.status === 'FAILED' ? 'danger' : 'warning'}>{item.status}</Pill>{item.error && <span className="block max-w-[220px] text-slate-400">{item.error}</span>}</span>,
              item.status === 'NEW' || item.status === 'CHANGED' || item.status === 'FAILED'
                ? <Button key="q" onClick={() => void act(item.id, { action: 'queue_item', itemId: item.id }, (result) => (result.state === 'DUPLICATE' ? 'Already in the update queue.' : 'Sent to the update queue for review.'))} disabled={busy !== null}>{busy === item.id ? '…' : 'Send for review'}</Button>
                : <span key="q" className="text-[10px] text-slate-400">—</span>,
            ])}
          />
        </Card>
      )}

      <Card>
        <CardHeader title="Recent checks" subtitle="Every scan is recorded with what it found." icon={Activity} />
        <SimpleTable
          empty="No checks yet."
          head={['Started', 'Source', 'Trigger', 'Result', 'Links', 'New', 'Queued', 'Error']}
          rows={(data?.runs ?? []).slice(0, healthView ? 20 : 12).map((run) => [
            formatDate(run.started_at), run.source_code, run.trigger.toLowerCase(), <Pill key="r" tone={run.status === 'OK' ? 'success' : run.status === 'RUNNING' ? 'info' : 'danger'}>{run.status}</Pill>,
            String(run.links_found), String(run.new_items), String(run.ingested), <span key="e" className="block max-w-[260px] text-[10px] text-slate-500">{run.error ?? '—'}</span>,
          ])}
        />
      </Card>
    </div>
  )
}
