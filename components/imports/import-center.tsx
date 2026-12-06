'use client'

import { useCallback, useEffect, useState } from 'react'
import { CheckCircle2, Download, FileSpreadsheet, RotateCcw, Upload, XCircle } from 'lucide-react'
import { api, Badge, Button, Card, Field, fmtDate, inputClass, Message, Table, Td } from '@/components/saas/ui'
import { DataMigration } from './data-migration'

/**
 * Reusable Excel import: Select type → Download template → Upload → Map / validate columns
 * → Preview with row errors → Confirm → Import → Summary. Every import is kept in history.
 */

type ColumnInfo = { key: string; label: string; required: boolean; help: string | null; sensitive: boolean }
type TypeInfo = { key: string; label: string; description: string; surface: string; columns: ColumnInfo[] }
type Preview = { row: number; values: Record<string, string>; errors: string[] }
type Validation = { batchId: string; type: TypeInfo; headers: string[]; mapping: Record<string, string | null>; total: number; valid: number; errors: number; preview: Preview[]; errorRows: Array<{ row: number; errors: string[] }> }
type Summary = { status: string; mode: string; total: number; imported: number; failed: number; warnings: string[]; errorRows: Array<{ row: number; errors: string[] }>; error?: string }
type History = { id: string; type: string; fileName: string; status: string; mode: string | null; total: number; valid: number; errors: number; imported: number; failure: string | null; createdBy: string; createdAt: string }

const STEPS = ['Type', 'Upload', 'Columns', 'Preview', 'Summary']

export function ImportCenter({ initialType }: { initialType?: string }) {
  const [types, setTypes] = useState<TypeInfo[]>([])
  const [history, setHistory] = useState<History[]>([])
  const [loaded, setLoaded] = useState(false)
  const [typeKey, setTypeKey] = useState(initialType ?? '')
  const [file, setFile] = useState<File | null>(null)
  const [step, setStep] = useState(0)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [headers, setHeaders] = useState<string[]>([])
  const [mapping, setMapping] = useState<Record<string, string | null>>({})
  const [validation, setValidation] = useState<Validation | null>(null)
  const [mode, setMode] = useState<'valid-only' | 'all-or-nothing'>('valid-only')
  const [summary, setSummary] = useState<Summary | null>(null)
  const [onlyErrors, setOnlyErrors] = useState(false)
  const [view, setView] = useState<'single' | 'migration'>('single')

  const load = useCallback(async () => {
    const { ok, data } = await api<{ types: TypeInfo[]; history: History[] }>('/api/imports')
    if (ok) { setTypes(data.types); setHistory(data.history) } else setError(data.error ?? 'Could not load imports.')
    setLoaded(true)
  }, [])
  useEffect(() => { void load() }, [load])

  const type = types.find((t) => t.key === typeKey)
  const reset = () => { setFile(null); setStep(typeKey ? 1 : 0); setError(''); setHeaders([]); setMapping({}); setValidation(null); setSummary(null) }

  const validate = async (withMapping?: Record<string, string | null>) => {
    if (!file || !type) return
    setBusy(true); setError('')
    const form = new FormData()
    form.set('type', type.key); form.set('file', file)
    if (withMapping) form.set('mapping', JSON.stringify(withMapping))
    const { ok, data } = await api<Validation & { stage?: string }>('/api/imports/validate', { method: 'POST', body: form })
    setBusy(false)
    if (data.headers) { setHeaders(data.headers); setMapping(data.mapping) }
    if (!ok) { setError(data.error ?? 'Validation failed.'); if (data.stage === 'mapping') setStep(2); return }
    setValidation(data); setStep(3)
  }

  const commit = async () => {
    if (!validation) return
    setBusy(true); setError('')
    const { data } = await api<Summary>(`/api/imports/${validation.batchId}`, { method: 'POST', json: { mode } })
    setBusy(false)
    if (data.error && !data.status) { setError(data.error); return }
    setSummary(data); setStep(4); void load()
  }

  if (loaded && !types.length) return <div className="mx-auto max-w-3xl px-6 py-10"><Message tone="info">You do not have the Import right on any master. Ask your administrator for Import on Employee records or Organisation records.</Message></div>

  return (
    <div className="mx-auto max-w-[1500px] space-y-5 px-4 py-7 sm:px-7 lg:px-9">
      <div>
        <div className="mb-1 text-[10px] font-bold uppercase tracking-[0.18em] text-primary">Data &amp; integrations</div>
        <h1 className="text-[26px] font-semibold tracking-[-0.03em] text-[#102d4b]">Import center</h1>
        <p className="text-[13px] text-slate-500">Import masters from Excel. Every row is validated first; nothing is saved until you confirm.</p>
      </div>

      <div role="tablist" className="inline-flex rounded-xl border border-slate-200 bg-white p-1">
        {([['single', 'One master (one file)'], ...(types.some((t) => t.key === 'companies') ? [['migration', 'Company data migration (several files)']] : [])] as Array<[typeof view, string]>).map(([key, label]) =>
          <button key={key} role="tab" aria-selected={view === key} onClick={() => setView(key)} className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${view === key ? 'bg-[#08233f] text-white' : 'text-slate-600 hover:bg-slate-50'}`}>{label}</button>)}
      </div>

      {view === 'migration' ? <DataMigration /> : <>

      <ol className="flex flex-wrap gap-2">{STEPS.map((label, i) => <li key={label} className={`rounded-full px-3 py-1 text-[11px] font-semibold ${i === step ? 'bg-[#08233f] text-white' : i < step ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-400'}`}>{i + 1}. {label}</li>)}</ol>
      {error && <Message tone="error">{error}</Message>}

      {step <= 1 && <Card title="1 · What are you importing?">
        <div className="grid gap-3 md:grid-cols-4">
          {types.map((t) => <button key={t.key} onClick={() => { setTypeKey(t.key); setStep(1); setError('') }} className={`rounded-xl border p-4 text-left ${typeKey === t.key ? 'border-primary bg-cyan-50/60' : 'border-slate-200 bg-white hover:border-cyan-300'}`}><FileSpreadsheet className="mb-2 size-5 text-primary" /><div className="text-sm font-semibold text-[#102d4b]">{t.label}</div><div className="mt-1 text-[11px] text-slate-500">{t.description}</div></button>)}
        </div>
        {type && <div className="mt-5 space-y-4 border-t border-slate-100 pt-5">
          <div className="flex flex-wrap items-end gap-3">
            <a href={`/api/imports/template?type=${type.key}`} className="inline-flex h-9 items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 shadow-sm hover:bg-slate-50"><Download className="size-3.5" />Download {type.label} template</a>
            <Field label="Excel file (.xlsx, .xls, .csv · up to 5,000 rows)"><input aria-label="Excel file" type="file" accept=".xlsx,.xls,.csv" onChange={(e) => { setFile(e.target.files?.[0] ?? null); setError('') }} className={`${inputClass} pt-1.5`} /></Field>
            <Button disabled={!file || busy} onClick={() => validate()}><Upload className="size-3.5" />{busy ? 'Checking…' : 'Upload & validate'}</Button>
          </div>
          <details className="text-xs text-slate-600"><summary className="cursor-pointer font-semibold">Columns ({type.columns.length})</summary>
            <div className="mt-2 grid gap-1 md:grid-cols-3">{type.columns.map((c) => <div key={c.key}><span className="font-semibold">{c.label}{c.required ? ' *' : ''}</span>{c.sensitive ? ' 🔒' : ''}{c.help ? <span className="text-slate-400"> — {c.help}</span> : null}</div>)}</div>
          </details>
        </div>}
      </Card>}

      {step === 2 && type && <Card title="3 · Match your columns" actions={<Button variant="secondary" onClick={reset}><RotateCcw className="size-3.5" />Start again</Button>}>
        <p className="mb-3 text-xs text-slate-500">We could not match every required column automatically. Choose which column of your file holds each field.</p>
        <div className="grid gap-3 md:grid-cols-3">{type.columns.map((c) => <Field key={c.key} label={`${c.label}${c.required ? ' *' : ''}`}><select value={mapping[c.key] ?? ''} onChange={(e) => setMapping({ ...mapping, [c.key]: e.target.value || null })} className={inputClass}><option value="">— not in file —</option>{headers.map((h) => <option key={h} value={h}>{h}</option>)}</select></Field>)}</div>
        <div className="mt-4"><Button disabled={busy} onClick={() => validate(mapping)}>{busy ? 'Checking…' : 'Validate with this mapping'}</Button></div>
      </Card>}

      {step === 3 && validation && <Card title={`4 · Preview — ${validation.type.label} from ${file?.name}`} actions={<>
        <Button variant="secondary" onClick={() => { setStep(2); setHeaders(validation.headers); setMapping(validation.mapping) }}>Change column mapping</Button>
        {validation.errors > 0 && <a href={`/api/imports/${validation.batchId}/errors`} className="inline-flex h-9 items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 shadow-sm"><Download className="size-3.5" />Error rows (Excel)</a>}
        <Button variant="secondary" onClick={async () => { await api(`/api/imports/${validation.batchId}`, { method: 'DELETE' }); reset(); void load() }}>Cancel</Button>
      </>}>
        <div className="mb-4 grid gap-3 sm:grid-cols-3">
          <Stat label="Rows in file" value={validation.total} />
          <Stat label="Ready to import" value={validation.valid} tone="ok" />
          <Stat label="Rows with errors" value={validation.errors} tone={validation.errors ? 'error' : undefined} />
        </div>
        <label className="mb-2 flex items-center gap-2 text-xs text-slate-600"><input type="checkbox" checked={onlyErrors} onChange={(e) => setOnlyErrors(e.target.checked)} />Show only rows with errors</label>
        <div className="max-h-[420px] overflow-auto rounded-lg border border-slate-100">
          <Table head={['Row', 'Result', ...validation.type.columns.filter((c) => validation.mapping[c.key]).map((c) => c.label)]} empty={!validation.preview.length}>
            {validation.preview.filter((r) => !onlyErrors || r.errors.length).map((r) => <tr key={r.row} className={r.errors.length ? 'bg-red-50/50' : ''}>
              <Td className="font-mono">{r.row}</Td>
              <Td className="min-w-[220px]">{r.errors.length ? <ul className="space-y-0.5 text-red-700">{r.errors.map((e) => <li key={e}>• {e}</li>)}</ul> : <span className="inline-flex items-center gap-1 text-emerald-700"><CheckCircle2 className="size-3.5" />OK</span>}</Td>
              {validation.type.columns.filter((c) => validation.mapping[c.key]).map((c) => <Td key={c.key} className="whitespace-nowrap">{r.values[c.key]}</Td>)}
            </tr>)}
          </Table>
        </div>
        {validation.preview.length < validation.total && <p className="mt-2 text-[11px] text-slate-400">Showing the first {validation.preview.length} rows; all {validation.total} were validated.</p>}
        <div className="mt-5 flex flex-wrap items-end gap-4 border-t border-slate-100 pt-4">
          <fieldset className="space-y-1 text-xs text-slate-700">
            <legend className="mb-1 font-semibold">5 · Confirm</legend>
            <label className="flex items-center gap-2"><input type="radio" checked={mode === 'valid-only'} onChange={() => setMode('valid-only')} />Import the {validation.valid} valid rows, skip rows with errors</label>
            <label className="flex items-center gap-2"><input type="radio" checked={mode === 'all-or-nothing'} onChange={() => setMode('all-or-nothing')} />All or nothing — import only if every row is valid; otherwise roll back</label>
          </fieldset>
          <Button disabled={busy || (mode === 'valid-only' && validation.valid === 0)} onClick={commit}>{busy ? 'Importing…' : 'Confirm import'}</Button>
        </div>
      </Card>}

      {step === 4 && summary && <Card title="Summary" actions={<Button onClick={reset}>Import another file</Button>}>
        <div className={`mb-4 flex items-center gap-2 text-sm font-semibold ${summary.status === 'completed' ? 'text-emerald-700' : 'text-red-700'}`}>{summary.status === 'completed' ? <CheckCircle2 className="size-5" /> : <XCircle className="size-5" />}{summary.status === 'completed' ? `${summary.imported} of ${summary.total} rows imported.` : 'Nothing was imported (rolled back).'}</div>
        <div className="mb-4 grid gap-3 sm:grid-cols-3"><Stat label="Rows" value={summary.total} /><Stat label="Imported" value={summary.imported} tone="ok" /><Stat label="Not imported" value={summary.failed} tone={summary.failed ? 'error' : undefined} /></div>
        {summary.warnings.map((w) => <Message key={w} tone="info">{w}</Message>)}
        {summary.errorRows.length > 0 && validation && <div className="mt-3"><a href={`/api/imports/${validation.batchId}/errors`} className="inline-flex h-9 items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 shadow-sm"><Download className="size-3.5" />Download rows not imported (Excel)</a></div>}
      </Card>}

      <Card title="Import history">
        <Table head={['When', 'Type', 'File', 'Status', 'Mode', 'Rows', 'Imported', 'Errors', 'By', '']} empty={!history.length}>
          {history.map((h) => <tr key={h.id}>
            <Td>{fmtDate(h.createdAt)}</Td><Td>{types.find((t) => t.key === h.type)?.label ?? h.type}</Td><Td className="max-w-[220px] truncate">{h.fileName}</Td>
            <Td><Badge value={h.status === 'completed' ? 'Confirmed' : h.status === 'validated' ? 'Pending' : h.status === 'cancelled' ? 'Cancelled' : 'Failed'} />{h.failure && <div className="mt-1 max-w-[260px] text-[11px] text-slate-500">{h.failure}</div>}</Td>
            <Td>{h.mode ?? '—'}</Td><Td>{h.total}</Td><Td>{h.imported}</Td><Td>{h.errors}</Td><Td>{h.createdBy}</Td>
            <Td>{h.errors > 0 && <a className="text-primary hover:underline" href={`/api/imports/${h.id}/errors`}>Error file</a>}</Td>
          </tr>)}
        </Table>
      </Card>
      </>}
    </div>
  )
}

function Stat({ label, value, tone }: { label: string; value: number; tone?: 'ok' | 'error' }) {
  return <div className={`rounded-xl border p-4 ${tone === 'error' ? 'border-red-200 bg-red-50' : tone === 'ok' ? 'border-emerald-200 bg-emerald-50' : 'border-slate-200 bg-white'}`}><div className="text-[11px] font-semibold text-slate-500">{label}</div><div className="mt-1 text-2xl font-semibold text-[#102d4b]">{value}</div></div>
}
