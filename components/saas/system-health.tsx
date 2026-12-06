'use client'

import { useCallback, useEffect, useState } from 'react'
import { RefreshCw } from 'lucide-react'
import { api, Button, Card, fmtDate, Message, Table, Td } from './ui'

type Level = 'ok' | 'warning' | 'critical'
type Org = { id: string; name: string; status: string; error?: string; bytes?: number; sources?: { monitored: number; failing: number; never: number; last_success: string | null }; reviews?: { open: number; overdue: number; oldest_days: number | null }; mcp?: { calls: number; failed: number }; alerts7d?: number; lawSections?: number; passages?: { total: number; embedded: number } }
type Health = {
  generatedAt: string; overall: Level
  checks: { key: string; label: string; level: Level; detail: string }[]
  backups: { directory: string; history: { finishedAt: string; ok: boolean; databases: number; bytes: number }[]; drills: { at: string; set: string; ok: boolean }[] }
  organisations: Org[]
  process: { uptimeHours: number; rssMb: number; heapMb: number; node: string }
}

const TONE: Record<Level, string> = { ok: 'bg-emerald-50 text-emerald-700 ring-emerald-200', warning: 'bg-amber-50 text-amber-800 ring-amber-200', critical: 'bg-rose-50 text-rose-700 ring-rose-200' }
const LABEL: Record<Level, string> = { ok: 'OK', warning: 'Attention', critical: 'Action needed' }
const Pill = ({ level }: { level: Level }) => <span className={`rounded-md px-2 py-0.5 text-[10px] font-bold ring-1 ${TONE[level]}`}>{LABEL[level]}</span>
const mb = (bytes?: number) => `${((bytes ?? 0) / 1048576).toFixed(1)} MB`

/** Root → System health (spec §20.4 backups and DR, §21 observability). */
export function SystemHealth() {
  const [data, setData] = useState<Health | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const load = useCallback(async () => {
    setBusy(true)
    const result = await api<Health>('/api/root/health')
    if (result.ok) { setData(result.data); setError(null) } else setError(result.data.error ?? 'Health check failed')
    setBusy(false)
  }, [])
  useEffect(() => { void load(); const timer = setInterval(() => void load(), 120_000); return () => clearInterval(timer) }, [load])

  if (error) return <Message tone="error">{error}</Message>
  if (!data) return <p className="text-xs text-slate-400">Checking the platform…</p>
  return (
    <div className="space-y-5" data-system-health>
      <Card title={<span className="flex items-center gap-2">Platform status <Pill level={data.overall} /></span>} actions={<Button variant="secondary" onClick={() => void load()} disabled={busy}><RefreshCw className="mr-1 inline size-3.5" />{busy ? 'Checking…' : 'Check again'}</Button>}>
        <div className="grid gap-2 md:grid-cols-2">
          {data.checks.map((check) => (
            <div key={check.key} data-health-check={check.key} className="rounded-xl border border-slate-100 p-3">
              <div className="mb-1 flex items-center justify-between"><span className="text-xs font-bold text-[#102d4b]">{check.label}</span><Pill level={check.level} /></div>
              <p className="text-[11px] leading-4 text-slate-500">{check.detail}</p>
            </div>
          ))}
        </div>
        <p className="mt-3 text-[10px] text-slate-400">Checked {fmtDate(data.generatedAt)} · server up {data.process.uptimeHours} h · memory {data.process.rssMb} MB · Node {data.process.node}</p>
      </Card>

      <Card title="Organisations">
        <Table head={['Organisation', 'Status', 'Database', 'Sources (failing)', 'Open reviews (overdue)', 'MCP 24 h (failed)', 'High alerts 7 d', 'Law sections', 'Passages with vectors']} empty={!data.organisations.length}>
          {data.organisations.map((org) => (
            <tr key={org.id}>
              <Td>{org.name}</Td><Td>{org.status}</Td>
              {org.error ? <Td className="text-rose-600">unreachable: {org.error}</Td> : <>
                <Td>{mb(org.bytes)}</Td>
                <Td>{org.sources?.monitored ?? 0} ({org.sources?.failing ?? 0})</Td>
                <Td>{org.reviews?.open ?? 0} ({org.reviews?.overdue ?? 0})</Td>
                <Td>{org.mcp?.calls ?? 0} ({org.mcp?.failed ?? 0})</Td>
                <Td>{org.alerts7d ?? 0}</Td>
                <Td>{org.lawSections ?? 0}</Td>
                <Td>{org.passages?.embedded ?? 0} / {org.passages?.total ?? 0}</Td>
              </>}
            </tr>
          ))}
        </Table>
      </Card>

      <Card title="Backups and restore drills">
        <p className="mb-3 text-[11px] text-slate-500">Backups are made by <code>node scripts/ops/backup.mjs</code> (nightly via Task Scheduler: <code>scripts/ops/register-backup-task.ps1</code>); drills by <code>node scripts/ops/restore.mjs --drill</code>. See docs/operations/backup-restore.md.</p>
        <Table head={['Backup finished', 'Result', 'Databases', 'Size']} empty={!data.backups.history.length}>
          {data.backups.history.map((item) => <tr key={item.finishedAt}><Td>{fmtDate(item.finishedAt)}</Td><Td>{item.ok ? 'OK' : 'FAILED'}</Td><Td>{item.databases}</Td><Td>{mb(item.bytes)}</Td></tr>)}
        </Table>
        <div className="mt-4" />
        <Table head={['Restore drill', 'Backup set', 'Result']} empty={!data.backups.drills.length}>
          {data.backups.drills.map((item) => <tr key={item.at}><Td>{fmtDate(item.at)}</Td><Td>{item.set}</Td><Td>{item.ok ? 'Passed' : 'FAILED'}</Td></tr>)}
        </Table>
      </Card>
    </div>
  )
}
