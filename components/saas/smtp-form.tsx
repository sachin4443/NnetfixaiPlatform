'use client'

import { useCallback, useEffect, useState } from 'react'
import { api, Badge, Button, Card, Field, fmtDate, inputClass, Message, Table, Td } from './ui'

type Settings = { host: string; port: number; security: 'none' | 'starttls' | 'ssl'; username: string; passwordSet: boolean; fromName: string; fromEmail: string; replyTo: string; enabled: boolean; lastTestAt: string | null; lastTestOk: boolean | null; lastTestError: string | null; updatedBy: string | null }
type LogRow = { id: string; to: string; subject: string; status: string; error: string | null; via: string | null; createdAt: string; organization?: string }

const blank: Settings = { host: '', port: 587, security: 'starttls', username: '', passwordSet: false, fromName: '', fromEmail: '', replyTo: '', enabled: true, lastTestAt: null, lastTestOk: null, lastTestError: null, updatedBy: null }

/**
 * SMTP settings for one scope. `endpoint` is /api/root/smtp (platform),
 * /api/root/smtp?organizationId=... (Root for an organisation) or
 * /api/organization/smtp (the organisation itself).
 */
export function SmtpForm({ endpoint, title, note }: { endpoint: string; title: string; note?: string }) {
  const [form, setForm] = useState<Settings>(blank)
  const [saved, setSaved] = useState<Settings | null>(null)
  const [password, setPassword] = useState('')
  const [testTo, setTestTo] = useState('')
  const [log, setLog] = useState<LogRow[]>([])
  const [platformAvailable, setPlatformAvailable] = useState<boolean | null>(null)
  const [message, setMessage] = useState<{ tone: 'error' | 'ok' | 'info'; text: string } | null>(null)
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    const result = await api<{ settings: Settings | null; log: LogRow[]; platformAvailable?: boolean }>(endpoint)
    if (!result.ok) { setMessage({ tone: 'error', text: result.data.error ?? 'Could not load the settings.' }); return }
    setSaved(result.data.settings)
    setForm(result.data.settings ?? blank)
    setLog(result.data.log ?? [])
    if (result.data.platformAvailable !== undefined) setPlatformAvailable(result.data.platformAvailable)
  }, [endpoint])
  useEffect(() => { void load() }, [load])

  const set = <K extends keyof Settings>(key: K, value: Settings[K]) => setForm((current) => ({ ...current, [key]: value }))
  const save = async () => {
    setBusy(true)
    const result = await api(endpoint, { method: 'PUT', json: { ...form, password } })
    setBusy(false)
    if (!result.ok) { setMessage({ tone: 'error', text: result.data.error ?? 'Could not save.' }); return }
    setPassword('')
    setMessage({ tone: 'ok', text: 'Saved. Send a test email to check it.' })
    await load()
  }
  const test = async () => {
    setBusy(true)
    setMessage({ tone: 'info', text: 'Sending test email…' })
    const result = await api<{ ok: boolean; error?: string; via?: string }>(endpoint, { method: 'POST', json: { to: testTo } })
    setBusy(false)
    setMessage(result.data.ok ? { tone: 'ok', text: `Test email accepted by the server for ${testTo}.` } : { tone: 'error', text: `Test failed: ${result.data.error}` })
    await load()
  }
  const remove = async () => {
    if (!window.confirm('Remove these SMTP settings?')) return
    const result = await api(endpoint, { method: 'DELETE' })
    setMessage(result.ok ? { tone: 'ok', text: 'Removed.' } : { tone: 'error', text: result.data.error ?? 'Could not remove.' })
    await load()
  }

  return (
    <div className="flex flex-col gap-5">
      <Card title={title} actions={saved && <Button variant="secondary" onClick={remove}>Remove</Button>}>
        {note && <p className="mb-4 text-xs text-slate-500">{note}</p>}
        {platformAvailable !== null && !saved && <div className="mb-4"><Message tone="info">{platformAvailable ? 'No own server saved: emails go out through the platform email server.' : 'No own server saved and no platform server is configured: emails cannot be sent yet.'}</Message></div>}
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <Field label="SMTP host" hint="e.g. smtp.gmail.com, smtp.office365.com"><input className={inputClass} value={form.host} onChange={(e) => set('host', e.target.value)} /></Field>
          <Field label="Port" hint="587 (STARTTLS) or 465 (SSL)"><input className={inputClass} type="number" value={form.port} onChange={(e) => set('port', Number(e.target.value))} /></Field>
          <Field label="Security"><select className={inputClass} value={form.security} onChange={(e) => set('security', e.target.value as Settings['security'])}><option value="starttls">STARTTLS</option><option value="ssl">SSL / TLS</option><option value="none">None</option></select></Field>
          <Field label="Username"><input className={inputClass} autoComplete="off" value={form.username} onChange={(e) => set('username', e.target.value)} /></Field>
          <Field label="Password" hint={saved?.passwordSet ? 'Saved (hidden). Leave empty to keep it.' : 'Stored encrypted; never shown again.'}><input className={inputClass} type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} /></Field>
          <Field label="From name"><input className={inputClass} value={form.fromName} onChange={(e) => set('fromName', e.target.value)} /></Field>
          <Field label="From email"><input className={inputClass} type="email" value={form.fromEmail} onChange={(e) => set('fromEmail', e.target.value)} /></Field>
          <Field label="Reply-to (optional)"><input className={inputClass} type="email" value={form.replyTo} onChange={(e) => set('replyTo', e.target.value)} /></Field>
          <Field label="Status"><select className={inputClass} value={form.enabled ? 'on' : 'off'} onChange={(e) => set('enabled', e.target.value === 'on')}><option value="on">Enabled</option><option value="off">Disabled</option></select></Field>
        </div>
        <div className="mt-4 flex flex-wrap items-end gap-3">
          <Button onClick={save} disabled={busy}>Save settings</Button>
          <Field label="Send test email to"><input className={inputClass} type="email" value={testTo} onChange={(e) => setTestTo(e.target.value)} placeholder="you@example.com" /></Field>
          <Button variant="secondary" onClick={test} disabled={busy || !saved || !testTo}>Send test</Button>
        </div>
        {saved?.lastTestAt && <p className="mt-3 text-xs text-slate-500">Last test {fmtDate(saved.lastTestAt)}: {saved.lastTestOk ? <b className="text-emerald-700">OK</b> : <b className="text-red-700">failed – {saved.lastTestError}</b>}{saved.updatedBy ? ` · last changed by ${saved.updatedBy}` : ''}</p>}
        {message && <div className="mt-3"><Message tone={message.tone}>{message.text}</Message></div>}
      </Card>
      <Card title="Email log">
        <Table head={['When', 'To', 'Subject', 'Via', 'Status', 'Error']} empty={!log.length}>
          {log.map((row) => <tr key={row.id}><Td>{fmtDate(row.createdAt)}</Td><Td>{row.to}</Td><Td>{row.subject}{row.organization ? <span className="block text-[10px] text-slate-400">{row.organization}</span> : null}</Td><Td>{row.via ?? '—'}</Td><Td><Badge value={row.status} /></Td><Td className="max-w-[280px] break-words text-red-600">{row.error ?? ''}</Td></tr>)}
        </Table>
      </Card>
    </div>
  )
}
