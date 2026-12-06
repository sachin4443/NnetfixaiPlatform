'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { api, Badge, Button, Card, Field, fmtDate, inputClass, Message, Table, Td } from './ui'

type Via = 'company' | 'organization' | 'platform' | 'none'
type CompanyRow = { id: string; legalName: string; companyCode: string; status: string | null; mode: 'smtp' | 'mailbox' | null; fromEmail: string | null; enabled: boolean | null; lastTestOk: boolean | null; lastTestAt: string | null; sendsFrom: string | null; via: Via }
type Mailbox = { id: string; emailAddress: string; displayName: string; canSend: boolean; active: boolean }
type Overview = { companies: CompanyRow[]; mailboxes: Mailbox[]; fallback: { via: Via; fromEmail: string | null } }
type Settings = { mode: 'smtp' | 'mailbox'; mailboxId: string | null; mailboxAddress: string | null; host: string; port: number | null; security: 'none' | 'starttls' | 'ssl'; username: string; passwordSet: boolean; fromName: string; fromEmail: string; replyTo: string; enabled: boolean; lastTestAt: string | null; lastTestOk: boolean | null; lastTestError: string | null; updatedBy: string | null }
type LogRow = { id: string; to: string; subject: string; status: string; error: string | null; via: string | null; createdAt: string }
type Mode = 'default' | 'mailbox' | 'smtp'

const VIA_LABEL: Record<Via, string> = { company: 'Own email', organization: 'Organisation server', platform: 'Platform server', none: 'Not set up' }

/**
 * Integrations → Email → Company email: each company of the organisation can
 * send its mails (alerts, notices) from its own address, through a mailbox
 * connected in Email Intelligence or its own SMTP server.
 */
export function CompanyEmailSenders() {
  const [data, setData] = useState<Overview | null>(null)
  const [error, setError] = useState('')
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<'all' | 'own' | 'default'>('all')
  const [open, setOpen] = useState<CompanyRow | null>(null)

  const load = useCallback(async () => {
    const result = await api<Overview>('/api/organization/company-email')
    if (!result.ok) { setError(result.data.error ?? 'Could not load the companies.'); return }
    setError('')
    setData(result.data)
  }, [])
  useEffect(() => { void load() }, [load])

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase()
    return (data?.companies ?? []).filter((row) =>
      (!q || row.legalName.toLowerCase().includes(q) || row.companyCode.toLowerCase().includes(q) || (row.sendsFrom ?? '').toLowerCase().includes(q))
      && (filter === 'all' || (filter === 'own' ? row.via === 'company' : row.via !== 'company')))
  }, [data, query, filter])
  const own = data?.companies.filter((row) => row.via === 'company').length ?? 0

  return (
    <Card title="Company email (each company sends from its own address)">
      <p className="mb-4 text-xs text-slate-500">
        Mails of a company (alerts, reminders, notices) go out from the address set here. Choose a mailbox already connected in
        {' '}<a className="font-semibold text-cyan-700 underline" href="/?view=Mailboxes">Email Intelligence → Mailboxes</a>{' '}
        (Gmail, Outlook / Microsoft 365 or any IMAP/SMTP mailbox), or enter the company&apos;s own SMTP server.
        A company without its own email uses {data?.fallback.via === 'organization' ? <>the organisation server (<b>{data.fallback.fromEmail}</b>)</> : data?.fallback.via === 'platform' ? <>the platform server (<b>{data.fallback.fromEmail}</b>)</> : 'the organisation server above (not set up yet)'}.
      </p>
      {error && <div className="mb-3"><Message tone="error">{error}</Message></div>}
      <div className="mb-3 flex flex-wrap items-end gap-3">
        <Field label="Search company"><input aria-label="Search company" className={`${inputClass} w-72`} value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Name, code or email" /></Field>
        <Field label="Show">
          <select aria-label="Show" className={inputClass} value={filter} onChange={(e) => setFilter(e.target.value as typeof filter)}>
            <option value="all">All companies</option><option value="own">With own email</option><option value="default">Using the default</option>
          </select>
        </Field>
        {data && <p className="pb-2 text-xs text-slate-500">{own} of {data.companies.length} companies send from their own email.</p>}
      </div>
      <Table head={['Company', 'Code', 'Sends from', 'Through', 'Last test', '']} empty={Boolean(data) && !rows.length}>
        {rows.slice(0, 300).map((row) => (
          <tr key={row.id} data-testid="company-email-row">
            <Td className="font-semibold">{row.legalName}</Td>
            <Td>{row.companyCode}</Td>
            <Td>{row.sendsFrom ?? <span className="text-slate-400">—</span>}{row.mode && !row.enabled ? <span className="block text-[10px] text-amber-600">Own email saved but disabled</span> : null}</Td>
            <Td><span className={`inline-flex rounded-full px-2 py-0.5 text-[11px] font-semibold ${row.via === 'company' ? 'bg-emerald-50 text-emerald-700' : row.via === 'none' ? 'bg-red-50 text-red-700' : 'bg-slate-100 text-slate-600'}`}>{VIA_LABEL[row.via]}{row.via === 'company' ? (row.mode === 'mailbox' ? ' · mailbox' : ' · SMTP') : ''}</span></Td>
            <Td>{row.lastTestAt ? <>{row.lastTestOk ? <b className="text-emerald-700">OK</b> : <b className="text-red-700">Failed</b>} <span className="text-slate-400">{fmtDate(row.lastTestAt)}</span></> : '—'}</Td>
            <Td><Button variant="secondary" onClick={() => setOpen(row)}>{row.mode ? 'Change' : 'Set up'}</Button></Td>
          </tr>
        ))}
      </Table>
      {rows.length > 300 && <p className="mt-2 text-xs text-slate-500">Showing 300 of {rows.length}. Search to find a company.</p>}
      {open && data && <CompanyEmailDialog company={open} mailboxes={data.mailboxes} onClose={() => setOpen(null)} onSaved={load} />}
    </Card>
  )
}

const blankSmtp = { host: '', port: 587, security: 'starttls' as const, username: '', fromName: '', fromEmail: '', replyTo: '' }

function CompanyEmailDialog({ company, mailboxes, onClose, onSaved }: { company: CompanyRow; mailboxes: Mailbox[]; onClose: () => void; onSaved: () => Promise<void> }) {
  const endpoint = `/api/organization/company-email/${company.id}`
  const [saved, setSaved] = useState<Settings | null>(null)
  const [log, setLog] = useState<LogRow[]>([])
  const [mode, setMode] = useState<Mode>('default')
  const [mailboxId, setMailboxId] = useState('')
  const [smtp, setSmtp] = useState<{ host: string; port: number; security: 'none' | 'starttls' | 'ssl'; username: string; fromName: string; fromEmail: string; replyTo: string }>(blankSmtp)
  const [fromName, setFromName] = useState('')
  const [replyTo, setReplyTo] = useState('')
  const [password, setPassword] = useState('')
  const [enabled, setEnabled] = useState(true)
  const [testTo, setTestTo] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<{ tone: 'error' | 'ok' | 'info'; text: string } | null>(null)

  const load = useCallback(async () => {
    const result = await api<{ settings: Settings | null; log: LogRow[] }>(endpoint)
    if (!result.ok) { setMessage({ tone: 'error', text: result.data.error ?? 'Could not load the settings.' }); return }
    const s = result.data.settings
    setSaved(s)
    setLog(result.data.log ?? [])
    setMode(s ? s.mode : 'default')
    setEnabled(s?.enabled ?? true)
    setMailboxId(s?.mailboxId ?? '')
    setFromName(s?.fromName ?? company.legalName)
    setReplyTo(s?.replyTo ?? '')
    setSmtp(s?.mode === 'smtp' ? { host: s.host, port: s.port ?? 587, security: s.security, username: s.username, fromName: s.fromName, fromEmail: s.fromEmail, replyTo: s.replyTo } : { ...blankSmtp, fromName: company.legalName })
  }, [endpoint, company.legalName])
  useEffect(() => { void load() }, [load])

  const save = async () => {
    setBusy(true)
    let result
    if (mode === 'default') {
      result = saved ? await api(endpoint, { method: 'DELETE' }) : { ok: true, data: {} as { error?: string } }
    } else {
      const json = mode === 'mailbox'
        ? { mode, mailboxId, fromName, replyTo, enabled }
        : { mode, ...smtp, password, enabled }
      result = await api(endpoint, { method: 'PUT', json })
    }
    setBusy(false)
    if (!result.ok) { setMessage({ tone: 'error', text: result.data.error ?? 'Could not save.' }); return }
    setPassword('')
    setMessage({ tone: 'ok', text: mode === 'default' ? 'Saved. This company now uses the default email server.' : 'Saved. Send a test email to check it.' })
    await load()
    await onSaved()
  }
  const test = async () => {
    setBusy(true)
    setMessage({ tone: 'info', text: 'Sending test email…' })
    const result = await api<{ ok: boolean; error?: string }>(endpoint, { method: 'POST', json: { to: testTo } })
    setBusy(false)
    setMessage(result.data.ok ? { tone: 'ok', text: `Test email accepted by the server for ${testTo}.` } : { tone: 'error', text: `Test failed: ${result.data.error ?? 'unknown error'}` })
    await load()
    await onSaved()
  }

  const usable = mailboxes.filter((m) => m.canSend)
  const set = <K extends keyof typeof smtp>(key: K, value: (typeof smtp)[K]) => setSmtp((current) => ({ ...current, [key]: value }))

  return (
    <div role="dialog" aria-modal="true" aria-label="Company email" className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-slate-900/40 p-4 sm:p-10">
      <div className="w-full max-w-3xl rounded-2xl bg-white p-6 shadow-xl">
        <div className="mb-4 flex items-start justify-between gap-4">
          <div>
            <h2 className="text-lg font-semibold text-[#102d4b]">Email for {company.legalName}</h2>
            <p className="text-xs text-slate-500">{company.companyCode} · mails of this company (alerts, reminders, notices) go out from the address chosen here.</p>
          </div>
          <Button variant="secondary" onClick={onClose}>Close</Button>
        </div>

        <fieldset className="mb-4 grid gap-2 sm:grid-cols-3" aria-label="Send through">
          {([
            ['default', 'Default server', 'Organisation / platform email server'],
            ['mailbox', 'Connected mailbox', 'A mailbox from Email Intelligence'],
            ['smtp', 'Own SMTP server', "The company's mail server"],
          ] as const).map(([value, label, hint]) => (
            <label key={value} className={`cursor-pointer rounded-xl border p-3 text-xs ${mode === value ? 'border-cyan-500 bg-cyan-50' : 'border-slate-200'}`}>
              <input type="radio" name="mode" value={value} checked={mode === value} onChange={() => setMode(value)} className="mr-2" />
              <b>{label}</b><span className="mt-1 block text-slate-500">{hint}</span>
            </label>
          ))}
        </fieldset>

        {mode === 'mailbox' && (
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Mailbox" hint={usable.length ? 'Only mailboxes with SMTP and a saved sign-in are listed.' : undefined}>
              <select aria-label="Mailbox" className={inputClass} value={mailboxId} onChange={(e) => setMailboxId(e.target.value)}>
                <option value="">Choose a mailbox</option>
                {usable.map((m) => <option key={m.id} value={m.id}>{m.emailAddress}{m.displayName && m.displayName !== m.emailAddress ? ` (${m.displayName})` : ''}{m.active ? '' : ' – paused'}</option>)}
              </select>
            </Field>
            <Field label="From name"><input aria-label="From name" className={inputClass} value={fromName} onChange={(e) => setFromName(e.target.value)} /></Field>
            <Field label="Reply-to (optional)"><input aria-label="Reply-to" className={inputClass} type="email" value={replyTo} onChange={(e) => setReplyTo(e.target.value)} /></Field>
            <Field label="Status"><select aria-label="Status" className={inputClass} value={enabled ? 'on' : 'off'} onChange={(e) => setEnabled(e.target.value === 'on')}><option value="on">Enabled</option><option value="off">Disabled (use the default)</option></select></Field>
            {!usable.length && <div className="sm:col-span-2"><Message tone="info">No mailbox can send yet. Connect the company&apos;s mailbox in <a className="underline" href="/?view=Mailboxes">Email Intelligence → Mailboxes</a> (Google or Microsoft sign-in, or an app password with its SMTP server), then come back.</Message></div>}
          </div>
        )}

        {mode === 'smtp' && (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <Field label="SMTP host" hint="e.g. smtp.gmail.com, smtp.office365.com"><input aria-label="SMTP host" className={inputClass} value={smtp.host} onChange={(e) => set('host', e.target.value)} /></Field>
            <Field label="Port" hint="587 (STARTTLS) or 465 (SSL)"><input aria-label="Port" className={inputClass} type="number" value={smtp.port} onChange={(e) => set('port', Number(e.target.value))} /></Field>
            <Field label="Security"><select aria-label="Security" className={inputClass} value={smtp.security} onChange={(e) => set('security', e.target.value as typeof smtp.security)}><option value="starttls">STARTTLS</option><option value="ssl">SSL / TLS</option><option value="none">None</option></select></Field>
            <Field label="Username"><input aria-label="Username" className={inputClass} autoComplete="off" value={smtp.username} onChange={(e) => set('username', e.target.value)} /></Field>
            <Field label="Password" hint={saved?.mode === 'smtp' && saved.passwordSet ? 'Saved (hidden). Leave empty to keep it.' : 'Stored encrypted; never shown again.'}><input aria-label="Password" className={inputClass} type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} /></Field>
            <Field label="From name"><input aria-label="From name" className={inputClass} value={smtp.fromName} onChange={(e) => set('fromName', e.target.value)} /></Field>
            <Field label="From email"><input aria-label="From email" className={inputClass} type="email" value={smtp.fromEmail} onChange={(e) => set('fromEmail', e.target.value)} /></Field>
            <Field label="Reply-to (optional)"><input aria-label="Reply-to" className={inputClass} type="email" value={smtp.replyTo} onChange={(e) => set('replyTo', e.target.value)} /></Field>
            <Field label="Status"><select aria-label="Status" className={inputClass} value={enabled ? 'on' : 'off'} onChange={(e) => setEnabled(e.target.value === 'on')}><option value="on">Enabled</option><option value="off">Disabled (use the default)</option></select></Field>
          </div>
        )}

        {mode === 'default' && <Message tone="info">This company&apos;s mails use the organisation email server (or the platform server when the organisation has none).{saved ? ' Saving removes the company’s own settings.' : ''}</Message>}

        <div className="mt-4 flex flex-wrap items-end gap-3">
          <Button onClick={save} disabled={busy || (mode === 'mailbox' && !mailboxId)}>Save</Button>
          {saved && mode !== 'default' && <>
            <Field label="Send test email to"><input aria-label="Send test email to" className={inputClass} type="email" value={testTo} onChange={(e) => setTestTo(e.target.value)} placeholder="you@example.com" /></Field>
            <Button variant="secondary" onClick={test} disabled={busy || !testTo}>Send test</Button>
          </>}
        </div>
        {saved?.lastTestAt && <p className="mt-3 text-xs text-slate-500">Last test {fmtDate(saved.lastTestAt)}: {saved.lastTestOk ? <b className="text-emerald-700">OK</b> : <b className="text-red-700">failed – {saved.lastTestError}</b>}{saved.updatedBy ? ` · last changed by ${saved.updatedBy}` : ''}</p>}
        {message && <div className="mt-3"><Message tone={message.tone}>{message.text}</Message></div>}

        <h3 className="mb-2 mt-6 text-sm font-semibold text-[#102d4b]">Emails of this company</h3>
        <Table head={['When', 'To', 'Subject', 'Via', 'Status', 'Error']} empty={!log.length}>
          {log.map((row) => <tr key={row.id}><Td>{fmtDate(row.createdAt)}</Td><Td>{row.to}</Td><Td>{row.subject}</Td><Td>{row.via ?? '—'}</Td><Td><Badge value={row.status} /></Td><Td className="max-w-[240px] break-words text-red-600">{row.error ?? ''}</Td></tr>)}
        </Table>
      </div>
    </div>
  )
}
