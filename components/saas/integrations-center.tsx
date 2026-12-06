'use client'

import { GroupCompanySelect } from '@/components/groups/group-company-select'
import { useCallback, useEffect, useState } from 'react'
import { Plus, RefreshCw } from 'lucide-react'
import { exportRows } from './export'
import { CompanyEmailSenders } from './company-email'
import { SmtpForm } from './smtp-form'
import { api, Badge, Button, Card, Field, fmtDate, fmtMoney, inputClass, Message, Table, Td } from './ui'

type Connection = { id: string; name: string; host: string; port: number; tallyCompany: string; companyId: string | null; product: string | null; productVersion: string | null; requestStyle: string | null; enabled: boolean; syncFrom: string | null; lastTestedAt: string | null; lastTestOk: boolean | null; lastTestMessage: string | null; lastSyncedAt: string | null; ledgers: number; vouchers: number }
type Run = { id: string; connectionId: string; kind: string; status: string; fromDate: string; toDate: string; ledgers: number; vouchers: number; error: string | null; startedBy: string; startedAt: string }

/** Integrations & data sources: Tally and the organisation's own email server. */
export function IntegrationsCenter() {
  const [tab, setTab] = useState<'tally' | 'email'>('tally')
  return (
    <div className="mx-auto flex max-w-[1400px] flex-col gap-5 px-4 py-7 sm:px-7">
      <div><h1 className="text-2xl font-semibold text-[#102d4b]">Integrations & data sources</h1><p className="text-sm text-slate-500">Tally (TallyPrime and Tally.ERP 9, detected automatically) and email (SMTP).</p></div>
      <div className="flex gap-1">{([['tally', 'Tally'], ['email', 'Email (SMTP)']] as const).map(([id, label]) => <button key={id} onClick={() => setTab(id)} className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${tab === id ? 'bg-cyan-50 text-cyan-800' : 'text-slate-500 hover:bg-slate-50'}`}>{label}</button>)}</div>
      {tab === 'tally' ? <TallyPanel /> : (
        <div className="flex flex-col gap-5">
          <SmtpForm endpoint="/api/organization/smtp" title="Your organisation's email server" note="Mails of your organisation (user invitations, alerts) go out through this server. Without one, the platform email server is used. A company with its own email (below) sends from that instead." />
          <CompanyEmailSenders />
        </div>
      )}
    </div>
  )
}

const blank = { name: '', host: '', port: 9000, tallyCompany: '', companyId: '', syncFrom: '', enabled: true }

function TallyPanel() {
  const [connections, setConnections] = useState<Connection[]>([])
  const [runs, setRuns] = useState<Run[]>([])
  const [rights, setRights] = useState({ canManage: false, canSync: false })
  const [form, setForm] = useState<typeof blank & { id?: string }>(blank)
  const [editing, setEditing] = useState(false)
  const [busy, setBusy] = useState<string | null>(null)
  const [message, setMessage] = useState<{ tone: 'error' | 'ok' | 'info'; text: string } | null>(null)
  const [viewing, setViewing] = useState<{ id: string; view: 'ledgers' | 'vouchers' } | null>(null)
  const load = useCallback(async () => {
    const result = await api<{ connections: Connection[]; runs: Run[]; canManage: boolean; canSync: boolean }>('/api/integrations/tally')
    if (!result.ok) { setMessage({ tone: 'error', text: result.data.error ?? 'Could not load.' }); return }
    setConnections(result.data.connections); setRuns(result.data.runs); setRights({ canManage: result.data.canManage, canSync: result.data.canSync })
  }, [])
  useEffect(() => { void load() }, [load])
  // Companies of the chosen group, so a connection can feed one company's books (finance reconciliation).
  const [portalCompanies, setPortalCompanies] = useState<Array<{ id: string; legalName: string; businessGroupId?: string | null }>>([])
  useEffect(() => {
    void api<{ companies: Array<{ id: string; legalName: string; businessGroupId?: string | null }> }>('/api/organization-master?resource=companies&group=all').then((r) => { if (r.ok) setPortalCompanies(r.data.companies ?? []) })
  }, [])

  const save = async () => {
    const result = form.id
      ? await api(`/api/integrations/tally/${form.id}`, { method: 'PATCH', json: form })
      : await api('/api/integrations/tally', { method: 'POST', json: form })
    if (!result.ok) { setMessage({ tone: 'error', text: result.data.error ?? 'Could not save.' }); return }
    setEditing(false); setForm(blank)
    setMessage({ tone: 'ok', text: 'Saved. Use “Test” to detect the Tally edition.' })
    await load()
  }
  const act = async (connection: Connection, action: 'test' | 'sync', kind: 'all' | 'ledgers' | 'vouchers' = 'all') => {
    let from: string | undefined
    let to: string | undefined
    if (action === 'sync' && kind !== 'ledgers') {
      from = window.prompt('Vouchers from (YYYY-MM-DD). Empty = start of this financial year:', connection.syncFrom ?? '') || undefined
      to = window.prompt('Vouchers to (YYYY-MM-DD). Empty = today:', '') || undefined
    }
    setBusy(connection.id)
    setMessage({ tone: 'info', text: action === 'test' ? `Contacting Tally at ${connection.host}:${connection.port}…` : 'Syncing from Tally. Large companies can take a few minutes…' })
    const result = await api<{ ok: boolean; message?: string; error?: string; ledgers?: number; vouchers?: number }>(`/api/integrations/tally/${connection.id}`, { method: 'POST', json: { action, kind, from, to } })
    setBusy(null)
    if (action === 'test') setMessage({ tone: result.data.ok ? 'ok' : 'error', text: result.data.message ?? result.data.error ?? 'Failed.' })
    else setMessage(result.data.ok ? { tone: 'ok', text: `Sync finished: ${result.data.ledgers} ledgers and ${result.data.vouchers} vouchers saved.` } : { tone: 'error', text: `Sync failed after ${result.data.ledgers ?? 0} ledgers / ${result.data.vouchers ?? 0} vouchers: ${result.data.error}` })
    await load()
  }
  const remove = async (connection: Connection) => {
    if (!window.confirm(`Delete “${connection.name}” and its synced ledgers and vouchers?`)) return
    const result = await api(`/api/integrations/tally/${connection.id}`, { method: 'DELETE' })
    setMessage(result.ok ? { tone: 'ok', text: 'Deleted.' } : { tone: 'error', text: result.data.error ?? 'Could not delete.' })
    await load()
  }

  return (
    <div className="flex flex-col gap-5">
      <Card title="Tally connections" actions={<>{rights.canManage && <Button onClick={() => { setForm(blank); setEditing(true) }}><Plus className="size-3.5" />Add Tally</Button>}<Button variant="secondary" onClick={load}><RefreshCw className="size-3.5" />Refresh</Button></>}>
        <p className="mb-3 text-xs text-slate-500">In Tally: F1 Help → Settings → Connectivity (TallyPrime) or F12 Configure → Advanced (Tally.ERP 9): set “TallyPrime/Tally acts as” <b>Both</b> or <b>Server</b> and note the port (default 9000). The computer running this application must reach that computer and port.</p>
        {editing && (
          <div className="mb-4 rounded-lg border border-slate-200 bg-slate-50 p-4">
            <div className="grid gap-3 sm:grid-cols-3">
              <Field label="Name"><input className={inputClass} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Head office Tally" /></Field>
              <Field label="Tally computer (name or IP)"><input className={inputClass} value={form.host} onChange={(e) => setForm({ ...form, host: e.target.value })} placeholder="192.168.1.20" /></Field>
              <Field label="Port"><input className={inputClass} type="number" value={form.port} onChange={(e) => setForm({ ...form, port: Number(e.target.value) })} /></Field>
              <Field label="Company in Tally" hint="Exactly as in Tally. Empty = the company open in Tally."><input className={inputClass} value={form.tallyCompany} onChange={(e) => setForm({ ...form, tallyCompany: e.target.value })} /></Field>
              <div className="md:col-span-2"><GroupCompanySelect companies={portalCompanies.map((p) => ({ id: p.id, name: p.legalName, groupId: p.businessGroupId ?? null }))} value={form.companyId} onChange={(id) => setForm({ ...form, companyId: id })} allLabel="Not linked" companyLabel="Portal company" selectClass={`${inputClass} w-full`} labelClass="flex flex-col gap-1.5 text-xs font-semibold text-slate-600" /><span className="mt-1 block text-[11px] text-slate-400">Vouchers of this connection are used in this company&apos;s bank reconciliation.</span></div>
              <Field label="Sync vouchers from" hint="Default: start of the financial year."><input className={inputClass} type="date" value={form.syncFrom} onChange={(e) => setForm({ ...form, syncFrom: e.target.value })} /></Field>
              <Field label="Status"><select className={inputClass} value={form.enabled ? 'on' : 'off'} onChange={(e) => setForm({ ...form, enabled: e.target.value === 'on' })}><option value="on">Enabled</option><option value="off">Disabled</option></select></Field>
            </div>
            <div className="mt-3 flex gap-2"><Button onClick={save}>Save</Button><Button variant="secondary" onClick={() => setEditing(false)}>Cancel</Button></div>
          </div>
        )}
        {message && <div className="mb-3"><Message tone={message.tone}>{message.text}</Message></div>}
        <Table head={['Connection', 'Tally', 'Last test', 'Synced data', '']} empty={!connections.length}>
          {connections.map((c) => (
            <tr key={c.id}>
              <Td><b>{c.name}</b><span className="block text-[10px] text-slate-400">{c.host}:{c.port}{c.tallyCompany ? ` · ${c.tallyCompany}` : ''}{c.companyId ? ` · linked: ${portalCompanies.find((p) => p.id === c.companyId)?.legalName ?? 'company'}` : ''}{c.enabled ? '' : ' · disabled'}</span></Td>
              <Td>{c.product ?? 'Not detected yet'}<span className="block text-[10px] text-slate-400">{c.productVersion ?? ''}{c.requestStyle ? ` · ${c.requestStyle} requests` : ''}</span></Td>
              <Td>{c.lastTestedAt ? <><Badge value={c.lastTestOk ? 'Ready' : 'Failed'} /><span className="block max-w-[320px] text-[10px] text-slate-500">{fmtDate(c.lastTestedAt)} · {c.lastTestMessage}</span></> : '—'}</Td>
              <Td><button className="text-cyan-700 underline" onClick={() => setViewing({ id: c.id, view: 'ledgers' })}>{c.ledgers} ledgers</button> · <button className="text-cyan-700 underline" onClick={() => setViewing({ id: c.id, view: 'vouchers' })}>{c.vouchers} vouchers</button><span className="block text-[10px] text-slate-400">{c.lastSyncedAt ? `last ${fmtDate(c.lastSyncedAt)}` : 'never synced'}</span></Td>
              <Td>
                <div className="flex flex-wrap gap-1">
                  {rights.canSync && <><Button variant="secondary" disabled={busy === c.id} onClick={() => act(c, 'test')}>Test</Button><Button disabled={busy === c.id || !c.enabled} onClick={() => act(c, 'sync', 'all')}>Sync</Button><Button variant="secondary" disabled={busy === c.id || !c.enabled} onClick={() => act(c, 'sync', 'ledgers')}>Ledgers only</Button></>}
                  {rights.canManage && <><Button variant="secondary" onClick={() => { setForm({ id: c.id, name: c.name, host: c.host, port: c.port, tallyCompany: c.tallyCompany, companyId: c.companyId ?? '', syncFrom: c.syncFrom ?? '', enabled: c.enabled }); setEditing(true) }}>Edit</Button><Button variant="danger" onClick={() => remove(c)}>Delete</Button></>}
                </div>
              </Td>
            </tr>
          ))}
        </Table>
      </Card>
      {viewing && <SyncedData id={viewing.id} view={viewing.view} onClose={() => setViewing(null)} />}
      <Card title="Sync history">
        <Table head={['Started', 'Kind', 'Period', 'Status', 'Ledgers', 'Vouchers', 'By', 'Error']} empty={!runs.length}>
          {runs.map((r) => <tr key={r.id}><Td>{fmtDate(r.startedAt)}</Td><Td>{r.kind}</Td><Td>{r.kind === 'ledgers' ? '—' : `${r.fromDate} → ${r.toDate}`}</Td><Td><Badge value={r.status} /></Td><Td>{r.ledgers}</Td><Td>{r.vouchers}</Td><Td>{r.startedBy}</Td><Td className="max-w-[300px] break-words text-red-600">{r.error ?? ''}</Td></tr>)}
        </Table>
      </Card>
    </div>
  )
}

function SyncedData({ id, view, onClose }: { id: string; view: 'ledgers' | 'vouchers'; onClose: () => void }) {
  const [rows, setRows] = useState<Array<Record<string, unknown>>>([])
  const [q, setQ] = useState('')
  useEffect(() => { void api<{ rows: Array<Record<string, unknown>> }>(`/api/integrations/tally/${id}?view=${view}&q=${encodeURIComponent(q)}`).then((r) => r.ok && setRows(r.data.rows)) }, [id, view, q])
  const columns: Array<[string, string]> = view === 'ledgers' ? [['name', 'Ledger'], ['parent', 'Group'], ['gstin', 'GSTIN'], ['openingBalance', 'Opening'], ['closingBalance', 'Closing']] : [['date', 'Date'], ['type', 'Type'], ['number', 'Number'], ['party', 'Party'], ['amount', 'Amount'], ['narration', 'Narration']]
  return (
    <Card title={view === 'ledgers' ? 'Ledgers from Tally' : 'Vouchers from Tally'} actions={<><input className={inputClass} placeholder="Search" value={q} onChange={(e) => setQ(e.target.value)} /><Button variant="secondary" onClick={() => exportRows('xlsx', `tally-${view}`, view, columns, rows)}>Excel</Button><Button variant="secondary" onClick={onClose}>Close</Button></>}>
      <Table head={columns.map(([, label]) => label)} empty={!rows.length}>
        {rows.map((row, i) => <tr key={i}>{columns.map(([key]) => <Td key={key}>{['openingBalance', 'closingBalance', 'amount'].includes(key) ? fmtMoney(row[key] as number) : String(row[key] ?? '')}</Td>)}</tr>)}
      </Table>
      <p className="mt-2 text-[10px] text-slate-400">Amounts as Tally stores them: negative = debit.</p>
    </Card>
  )
}
