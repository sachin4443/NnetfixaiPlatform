'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { AlertTriangle, CheckCircle2, Download, FileSpreadsheet, Files, RotateCcw, Undo2, Upload, X, XCircle } from 'lucide-react'
import { api, Badge, Button, Card, fmtDate, Message, Table, Td } from '@/components/saas/ui'

/**
 * Company data migration: several Excel files at once (company profiles, directors,
 * addresses, any other Organisation master tab, group companies). The server recognises
 * each sheet from its headings, cleans and links the rows, and shows what will happen.
 * Nothing is saved until "Import"; an import can be undone from the history.
 */

type Note = { message: string; rows: number[] }
type Issue = { row: number; message: string }
type Sheet = { file: string; sheet: string; kind: string | null; label: string; headerRow: number; rows: number; ready: number; skipped: number; created: number; updated: number; matchedColumns: string[]; ignoredColumns: string[]; warnings: Note[]; errors: Issue[] }
type Plan = { sheets: Sheet[]; totals: { groupsNew: number; companiesNew: number; companiesUpdated: number; recordsNew: number; recordsUpdated: number; rowsSkipped: number; warnings: number }; sections: Record<string, { label: string; created: number; updated: number }> }
type Run = { id: string; createdBy: string; files: string[]; summary: { totals?: Plan['totals'] }; status: string; undoneBy: string | null; undoneAt: string | null; createdAt: string }

const rowsText = (rows: number[]) => rows.length > 8 ? `${rows.slice(0, 8).join(', ')} … (${rows.length} rows)` : rows.join(', ')

export function DataMigration() {
  const [files, setFiles] = useState<File[]>([])
  const [plan, setPlan] = useState<Plan | null>(null)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [done, setDone] = useState('')
  const [runs, setRuns] = useState<Run[]>([])
  const [confirmUndo, setConfirmUndo] = useState<Run | null>(null)
  const input = useRef<HTMLInputElement>(null)
  // Business group the new companies join ('' = the group chosen at the top).
  const [groups, setGroups] = useState<Array<{ id: string; name: string }>>([])
  const [groupId, setGroupId] = useState('')
  useEffect(() => {
    void api<{ groups: Array<{ id: string; name: string }>; active: string | null }>('/api/business-groups').then((r) => {
      if (r.ok) { setGroups(r.data.groups); setGroupId(r.data.active ?? '') }
    })
  }, [])

  const loadRuns = useCallback(async () => {
    const r = await api<{ runs: Run[] }>('/api/organization-master/import/migration')
    if (r.ok) setRuns(r.data.runs)
  }, [])
  useEffect(() => { void loadRuns() }, [loadRuns])

  const addFiles = (list: FileList | null) => {
    if (!list) return
    const next = [...files]
    for (const f of Array.from(list)) if (!next.some((x) => x.name === f.name && x.size === f.size)) next.push(f)
    setFiles(next); setPlan(null); setDone(''); setError('')
    if (input.current) input.current.value = ''
  }
  const send = async (commit: boolean) => {
    setBusy(commit ? 'import' : 'check'); setError(''); setDone('')
    const form = new FormData()
    for (const f of files) form.append('files', f)
    form.set('commit', commit ? '1' : '0')
    form.set('groupId', groupId || 'none')
    const r = await api<{ plan?: Plan; runId?: string }>('/api/organization-master/import/migration', { method: 'POST', body: form })
    setBusy('')
    if (r.data.plan) setPlan(r.data.plan)
    if (!r.ok) { setError(r.data.error ?? 'Could not read the files.'); return }
    if (commit) {
      const t = r.data.plan!.totals
      setDone(`Imported: ${t.companiesNew} new companies, ${t.companiesUpdated} updated, ${t.groupsNew} group companies, ${t.recordsNew} new records, ${t.recordsUpdated} updated.`)
      setFiles([]); setPlan(null); void loadRuns()
    }
  }
  const undo = async (run: Run) => {
    setBusy(`undo:${run.id}`); setError(''); setDone('')
    const r = await api<{ removed: { records: number; companies: number; groups: number } }>('/api/organization-master/import/migration/undo', { method: 'POST', json: { runId: run.id } })
    setBusy(''); setConfirmUndo(null)
    if (!r.ok) { setError(r.data.error ?? 'Could not undo.'); return }
    setDone(`Undone: removed ${r.data.removed.companies} companies, ${r.data.removed.groups} group companies and ${r.data.removed.records} records.`)
    void loadRuns()
  }
  const report = () => {
    if (!plan) return
    const lines = [['File', 'Sheet', 'Type', 'Kind', 'Rows', 'Message']]
    for (const s of plan.sheets) {
      for (const e of s.errors) lines.push([s.file, s.sheet, s.label, 'Skipped', String(e.row), e.message])
      for (const w of s.warnings) lines.push([s.file, s.sheet, s.label, 'Fixed / note', w.rows.join(' '), w.message])
    }
    const csv = lines.map((l) => l.map((c) => `"${c.replace(/"/g, '""')}"`).join(',')).join('\r\n')
    const url = URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv' }))
    const a = Object.assign(document.createElement('a'), { href: url, download: 'migration-check.csv' })
    a.click(); URL.revokeObjectURL(url)
  }

  const t = plan?.totals
  const importable = t ? t.groupsNew + t.companiesNew + t.companiesUpdated + t.recordsNew + t.recordsUpdated : 0

  return (
    <div className="space-y-5">
      <Card title={<span className="inline-flex items-center gap-2"><Files className="size-4 text-primary" />Company data migration — several files at once</span>}>
        <p className="mb-3 text-xs leading-5 text-slate-500">
          Add all your Excel files together — for example <b>company profiles</b>, <b>directors</b> and <b>addresses</b> (and any other Organisation master tab, or group companies).
          The portal recognises each sheet from its column headings, links rows to their company by <b>company code</b>, <b>group company code</b> or <b>company name</b>,
          cleans common problems (dates, PAN written as &quot;Not Available&quot;, DIN and name in one cell, extra spaces) and shows you everything before saving.
        </p>
        <div onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); addFiles(e.dataTransfer.files) }}
          className="flex flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-cyan-200 bg-cyan-50/40 px-4 py-6 text-center">
          <FileSpreadsheet className="size-7 text-primary" />
          <div className="text-sm font-semibold text-[#102d4b]">Drop Excel files here</div>
          <input ref={input} aria-label="Migration files" type="file" multiple accept=".xlsx,.xls,.xlsm,.csv" className="hidden" onChange={(e) => addFiles(e.target.files)} />
          <Button variant="secondary" onClick={() => input.current?.click()}><Upload className="size-3.5" />Choose files</Button>
          <div className="text-[11px] text-slate-400">.xlsx, .xls or .csv · up to 20 files, 15 MB each</div>
        </div>
        {groups.length > 0 && (
          <label className="mt-3 flex flex-wrap items-center gap-2 text-xs font-semibold text-slate-600">
            New companies go to group
            <select aria-label="New companies go to group" value={groupId} onChange={(e) => setGroupId(e.target.value)} className="h-8 rounded-lg border border-slate-200 bg-white px-2 text-xs font-normal">
              <option value="">No group</option>
              {groups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
            </select>
            <span className="font-normal text-slate-400">Companies already in the portal keep their group.</span>
          </label>
        )}
        {files.length > 0 && <ul className="mt-3 divide-y divide-slate-100 rounded-lg border border-slate-100">
          {files.map((f) => <li key={f.name + f.size} className="flex items-center gap-2 px-3 py-2 text-xs"><FileSpreadsheet className="size-3.5 text-emerald-600" /><span className="flex-1 truncate font-medium text-slate-700">{f.name}</span><span className="text-slate-400">{Math.ceil(f.size / 1024)} KB</span>
            <button aria-label={`Remove ${f.name}`} onClick={() => { setFiles(files.filter((x) => x !== f)); setPlan(null) }} className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-red-600"><X className="size-3.5" /></button></li>)}
        </ul>}
        <div className="mt-4 flex flex-wrap gap-2">
          <Button disabled={!files.length || Boolean(busy)} onClick={() => void send(false)}><CheckCircle2 className="size-3.5" />{busy === 'check' ? 'Checking…' : 'Check files'}</Button>
          {plan && <Button variant="secondary" onClick={report}><Download className="size-3.5" />Download check report</Button>}
          {(files.length > 0 || plan) && <Button variant="secondary" onClick={() => { setFiles([]); setPlan(null); setError('') }}><RotateCcw className="size-3.5" />Start again</Button>}
        </div>
      </Card>

      {error && <Message tone="error">{error}</Message>}
      {done && <Message tone="ok">{done}</Message>}

      {plan && t && <Card title="What will be imported" actions={<Button disabled={!importable || Boolean(busy)} onClick={() => void send(true)}><Upload className="size-3.5" />{busy === 'import' ? 'Importing…' : 'Import now'}</Button>}>
        <div className="mb-4 grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
          <Stat label="New companies" value={t.companiesNew} tone="ok" />
          <Stat label="Companies updated" value={t.companiesUpdated} />
          <Stat label="New group companies" value={t.groupsNew} tone="ok" />
          <Stat label="New records" value={t.recordsNew} tone="ok" />
          <Stat label="Records updated" value={t.recordsUpdated} />
          <Stat label="Rows skipped" value={t.rowsSkipped} tone={t.rowsSkipped ? 'error' : undefined} />
        </div>
        {Object.keys(plan.sections).length > 0 && <p className="mb-4 text-xs text-slate-500">Records: {Object.values(plan.sections).map((s) => `${s.label} ${s.created} new${s.updated ? `, ${s.updated} updated` : ''}`).join(' · ')}</p>}
        <div className="space-y-3">
          {plan.sheets.map((s) => <div key={s.file + s.sheet} data-migration-sheet className="rounded-xl border border-slate-200 p-4">
            <div className="flex flex-wrap items-center gap-2">
              {s.kind ? <CheckCircle2 className="size-4 text-emerald-600" /> : <XCircle className="size-4 text-red-600" />}
              <span className="text-sm font-semibold text-[#102d4b]">{s.file}</span>
              <span className="text-xs text-slate-400">sheet “{s.sheet}”</span>
              <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${s.kind ? 'bg-cyan-50 text-cyan-800' : 'bg-red-50 text-red-700'}`}>{s.label}</span>
            </div>
            {s.kind && <div className="mt-2 text-xs text-slate-600">{s.rows} rows · <b className="text-emerald-700">{s.ready} ready</b> ({s.created} new, {s.updated} update) · {s.skipped ? <b className="text-red-700">{s.skipped} skipped</b> : '0 skipped'}{s.headerRow > 1 ? ` · headings on row ${s.headerRow}` : ''}</div>}
            {s.ignoredColumns.length > 0 && <div className="mt-1 text-[11px] text-slate-400">Columns not used: {s.ignoredColumns.join(', ')}</div>}
            {s.errors.length > 0 && <details open={s.errors.length <= 5} className="mt-2 text-xs"><summary className="cursor-pointer font-semibold text-red-700">Skipped rows ({s.errors.length})</summary>
              <ul className="mt-1 max-h-48 space-y-0.5 overflow-auto text-red-700">{s.errors.map((e, i) => <li key={i}>{e.row ? `Row ${e.row}: ` : ''}{e.message}</li>)}</ul></details>}
            {s.warnings.length > 0 && <details className="mt-2 text-xs"><summary className="cursor-pointer font-semibold text-amber-700"><AlertTriangle className="mr-1 inline size-3.5" />Fixed automatically / notes ({s.warnings.reduce((n, w) => n + w.rows.length, 0)})</summary>
              <ul className="mt-1 max-h-56 space-y-1 overflow-auto text-slate-600">{s.warnings.map((w, i) => <li key={i}>• {w.message} <span className="text-slate-400">— row {rowsText(w.rows)}</span></li>)}</ul></details>}
          </div>)}
        </div>
      </Card>}

      <Card title="Migration history">
        <Table head={['When', 'Files', 'Result', 'By', 'Status', '']} empty={!runs.length}>
          {runs.map((r) => <tr key={r.id}>
            <Td className="whitespace-nowrap">{fmtDate(r.createdAt)}</Td>
            <Td className="max-w-[320px]">{r.files.join(', ')}</Td>
            <Td>{r.summary.totals ? `${r.summary.totals.companiesNew} companies, ${r.summary.totals.groupsNew} groups, ${r.summary.totals.recordsNew} records new` : '—'}</Td>
            <Td>{r.createdBy}</Td>
            <Td><Badge value={r.status === 'undone' ? 'Undone' : 'Completed'} />{r.undoneAt && <div className="text-[11px] text-slate-400">{fmtDate(r.undoneAt)}</div>}</Td>
            <Td>{r.status !== 'undone' && <Button variant="secondary" disabled={Boolean(busy)} onClick={() => setConfirmUndo(r)}><Undo2 className="size-3.5" />Undo</Button>}</Td>
          </tr>)}
        </Table>
        <p className="mt-2 text-[11px] text-slate-400">Undo removes the companies, group companies and records this import created (with everything later added to those companies). Rows it only updated keep their new values.</p>
      </Card>

      {confirmUndo && <div role="dialog" aria-label="Undo import" className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-900/30 p-4">
        <div className="w-full max-w-md rounded-2xl bg-white p-5 shadow-2xl">
          <div className="text-base font-semibold text-[#102d4b]">Undo this import?</div>
          <p className="mt-2 text-sm text-slate-600">{fmtDate(confirmUndo.createdAt)} — {confirmUndo.files.join(', ')}</p>
          <p className="mt-2 text-sm text-slate-600">This deletes {confirmUndo.summary.totals?.companiesNew ?? 0} companies, {confirmUndo.summary.totals?.groupsNew ?? 0} group companies and {confirmUndo.summary.totals?.recordsNew ?? 0} records it created. It cannot be reversed.</p>
          <div className="mt-4 flex justify-end gap-2"><Button variant="secondary" onClick={() => setConfirmUndo(null)}>Cancel</Button><Button variant="danger" disabled={Boolean(busy)} onClick={() => void undo(confirmUndo)}>{busy ? 'Undoing…' : 'Yes, undo import'}</Button></div>
        </div>
      </div>}
    </div>
  )
}

function Stat({ label, value, tone }: { label: string; value: number; tone?: 'ok' | 'error' }) {
  return <div className="rounded-xl border border-slate-100 bg-slate-50/60 p-3"><div className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">{label}</div><div className={`mt-1 text-xl font-semibold ${tone === 'ok' ? 'text-emerald-700' : tone === 'error' ? 'text-red-700' : 'text-[#102d4b]'}`}>{value}</div></div>
}
