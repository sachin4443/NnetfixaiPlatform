'use client'
import { Can } from '@/components/permissions-provider'

import { useEffect, useRef, useState } from 'react'
import { ArrowDownToLine, BadgeCheck, Check, ChevronDown, CircleAlert, FileText, LoaderCircle, Plus, RefreshCw, Upload, X } from 'lucide-react'
import type { MasterField } from '@/lib/organization-master-definitions'
import { downloadTemplate, exportRecords, parseImportFile, validateImportRows, type ImportRecord, type ImportRelationship, type RowValidation } from '@/lib/organization-master-import'

type ImportSummary = { total: number; inserted: number; updated: number; skipped: number; errors?: { row: number; fieldErrors: Record<string, string[]> }[] }

type SectionDataToolbarProps = {
  sectionKey: string
  label: string
  fields: readonly MasterField[]
  records: ImportRecord[]
  organizationId?: string
  organizationName?: string
  resource?: 'records' | 'companies'
  enableImport?: boolean
  enableTemplate?: boolean
  relationship?: ImportRelationship
  buildGroupStamp?: (sectionKey: string, fy?: string) => Record<string, string>
  onImported?: () => unknown
  onAction?: (message: string) => void
}

const controlClass = 'inline-flex h-10 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-600 shadow-sm transition hover:border-cyan-300 hover:text-primary disabled:cursor-not-allowed disabled:opacity-50'

function ToolbarMenu({ label, icon: Icon, items, disabled }: { label: string; icon: typeof FileText; items: { key: string; label: string; hint?: string; onClick: () => void }[]; disabled?: boolean }) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    function onPointerDown(event: MouseEvent) {
      if (ref.current && !ref.current.contains(event.target as Node)) setOpen(false)
    }
    function onEscape(event: KeyboardEvent) {
      if (event.key === 'Escape') setOpen(false)
    }
    document.addEventListener('mousedown', onPointerDown)
    document.addEventListener('keydown', onEscape)
    return () => { document.removeEventListener('mousedown', onPointerDown); document.removeEventListener('keydown', onEscape) }
  }, [open])
  return (
    <div className="relative" ref={ref}>
      <button type="button" onClick={() => setOpen((value) => !value)} disabled={disabled} aria-expanded={open} aria-haspopup="menu" className={controlClass}>
        <Icon className="size-4" />{label}<ChevronDown className={`size-3.5 transition ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <div role="menu" className="absolute right-0 z-40 mt-2 w-52 overflow-hidden rounded-xl border border-slate-200 bg-white p-1 shadow-xl">
          {items.map((item) => (
            <button key={item.key} type="button" role="menuitem" onClick={() => { setOpen(false); item.onClick() }} className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-xs font-medium text-slate-700 transition hover:bg-cyan-50 hover:text-primary">
              <span className="size-1.5 rounded-full bg-cyan-400" />{item.label}{item.hint && <span className="ml-auto text-[10px] font-semibold uppercase tracking-wide text-slate-400">{item.hint}</span>}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

function ActionBadge({ action }: { action: RowValidation['action'] }) {
  if (action === 'insert') return <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 ring-1 ring-emerald-200"><Plus className="size-3" />New</span>
  if (action === 'update') return <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-700 ring-1 ring-amber-200"><RefreshCw className="size-3" />Update</span>
  return <span className="inline-flex items-center gap-1 rounded-full bg-rose-50 px-2 py-0.5 text-[10px] font-semibold text-rose-700 ring-1 ring-rose-200"><CircleAlert className="size-3" />Skip</span>
}

export function SectionDataToolbar({ sectionKey, label, fields, records, organizationId, organizationName, resource = 'records', enableImport = true, enableTemplate = true, relationship, buildGroupStamp, onImported, onAction }: SectionDataToolbarProps) {
  const fileInputRef = useRef<HTMLInputElement>(null)
  const [stage, setStage] = useState<'idle' | 'preview' | 'importing' | 'done'>('idle')
  const [validations, setValidations] = useState<RowValidation[]>([])
  const [fileName, setFileName] = useState('')
  const [formError, setFormError] = useState('')
  const [summary, setSummary] = useState<ImportSummary | null>(null)

  const newCount = validations.filter((row) => row.action === 'insert').length
  const updateCount = validations.filter((row) => row.action === 'update').length
  const errorCount = validations.filter((row) => row.status === 'invalid').length
  const validCount = validations.length - errorCount

  function reset() {
    setStage('idle')
    setValidations([])
    setFileName('')
    setFormError('')
    setSummary(null)
    if (fileInputRef.current) fileInputRef.current.value = ''
  }

  function runExport(format: 'csv' | 'excel' | 'pdf') {
    const exported = exportRecords({ format, sectionKey, label, fields, records, organizationName, relationship, resource })
    onAction?.(exported ? `${label} exported as ${format.toUpperCase()}.` : `There are no ${label} records to export yet.`)
  }

  async function handleFile(file: File) {
    setFileName(file.name)
    setFormError('')
    setSummary(null)
    const result = await parseImportFile(fields, file, resource)
    if (result.error) {
      setValidations([])
      setFormError(result.error)
      setStage('preview')
      return
    }
    const rows = validateImportRows({ sectionKey, rows: result.rows, existingRecords: records, resource, buildGroupStamp })
    setValidations(rows)
    setStage('preview')
  }

  async function confirmImport() {
    const payloads = validations.filter((row) => row.status === 'valid' && row.payload).map((row) => row.payload as Record<string, unknown>)
    if (!payloads.length || !organizationId) return
    setStage('importing')
    setFormError('')
    try {
      const response = await fetch('/api/organization-master/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ organizationId, section: sectionKey, resource, fileName, rows: payloads }),
      })
      const body = await response.json().catch(() => null)
      if (!response.ok) {
        setFormError(body?.error ?? 'Import failed. Please retry.')
        setStage('preview')
        return
      }
      setSummary(body.summary as ImportSummary)
      setStage('done')
      await onImported?.()
      onAction?.(`Import complete · ${body.summary.inserted} added, ${body.summary.updated} updated, ${body.summary.skipped} skipped.`)
    } catch {
      setFormError('Import failed. Check your connection and retry.')
      setStage('preview')
    }
  }

  function errorText(fieldErrors?: Record<string, string[]>) {
    if (!fieldErrors) return ''
    return Object.entries(fieldErrors).map(([key, messages]) => {
      const fieldLabel = key === '_row' ? 'Row' : fields.find((field) => field.key === key)?.label ?? key
      return `${fieldLabel}: ${messages.join(', ')}`
    }).join(' · ')
  }

  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        {enableTemplate && (
          <ToolbarMenu
            label="Template"
            icon={FileText}
            items={[
              { key: 'excel', label: 'Excel workbook', hint: '.xlsx', onClick: () => { downloadTemplate({ format: 'excel', sectionKey, fields, relationship, resource }); onAction?.(`${label} import template downloaded (Excel).`) } },
              { key: 'csv', label: 'CSV file', hint: '.csv', onClick: () => { downloadTemplate({ format: 'csv', sectionKey, fields, relationship, resource }); onAction?.(`${label} import template downloaded (CSV).`) } },
            ]}
          />
        )}
        {enableImport && (
          <>
            <input ref={fileInputRef} type="file" accept=".xlsx,.xls,.csv" className="hidden" aria-label={`Import ${label} from spreadsheet`} onChange={(event) => { const file = event.target.files?.[0]; if (file) void handleFile(file) }} />
            <Can surface="Organisation records" action="import"><button type="button" onClick={() => fileInputRef.current?.click()} disabled={!organizationId} className="inline-flex h-10 items-center gap-2 rounded-xl border border-cyan-200 bg-cyan-50 px-3 text-xs font-semibold text-primary shadow-sm transition hover:bg-cyan-100 disabled:cursor-not-allowed disabled:opacity-50">
              <Upload className="size-4" />Import
            </button></Can>
          </>
        )}
        <Can surface="Organisation records" action="export"><ToolbarMenu
          label="Export"
          icon={ArrowDownToLine}
          disabled={!records.length}
          items={[
            { key: 'excel', label: 'Excel workbook', hint: '.xlsx', onClick: () => runExport('excel') },
            { key: 'csv', label: 'CSV file', hint: '.csv', onClick: () => runExport('csv') },
            { key: 'pdf', label: 'PDF document', hint: '.pdf', onClick: () => runExport('pdf') },
          ]}
        /></Can>
      </div>

      {stage !== 'idle' && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-3 sm:p-6" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && stage !== 'importing') reset() }}>
          <section role="dialog" aria-modal="true" aria-labelledby="import-dialog-title" className="flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
            <header className="flex items-start justify-between gap-3 border-b border-slate-200 px-5 py-4">
              <div className="min-w-0">
                <h2 id="import-dialog-title" className="text-sm font-semibold text-[#102d4b]">Import {label}</h2>
                <p className="mt-0.5 truncate text-xs text-slate-500">{fileName || 'Spreadsheet bulk import'} · validated against the same rules as manual entry</p>
              </div>
              <button type="button" onClick={reset} disabled={stage === 'importing'} aria-label="Close import dialog" className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 disabled:opacity-50"><X className="size-4" /></button>
            </header>

            {stage === 'done' && summary ? (
              <div className="flex flex-col items-center gap-4 px-6 py-12 text-center">
                <span className="flex size-14 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-600"><BadgeCheck className="size-7" /></span>
                <div>
                  <h3 className="text-base font-semibold text-[#102d4b]">Import finished</h3>
                  <p className="mt-1 text-sm text-slate-500">{summary.inserted} new · {summary.updated} updated · {summary.skipped} skipped of {summary.total} rows.</p>
                </div>
                <div className="flex gap-2">
                  <button type="button" onClick={reset} className="h-10 rounded-xl bg-primary px-5 text-xs font-semibold text-white hover:bg-cyan-700">Done</button>
                </div>
              </div>
            ) : (
              <>
                <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 bg-slate-50/70 px-5 py-3 text-[11px] font-semibold">
                  <span className="rounded-full bg-white px-2.5 py-1 text-slate-600 ring-1 ring-slate-200">{validations.length} row{validations.length === 1 ? '' : 's'} parsed</span>
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 text-emerald-700 ring-1 ring-emerald-200"><Plus className="size-3" />{newCount} new</span>
                  <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2.5 py-1 text-amber-700 ring-1 ring-amber-200"><RefreshCw className="size-3" />{updateCount} update</span>
                  <span className="inline-flex items-center gap-1 rounded-full bg-rose-50 px-2.5 py-1 text-rose-700 ring-1 ring-rose-200"><CircleAlert className="size-3" />{errorCount} skip</span>
                  <span className="ml-auto text-slate-500">Existing records are matched and updated — no duplicates are created.</span>
                </div>

                <div className="flex-1 overflow-y-auto px-5 py-4">
                  {formError && <p role="alert" className="mb-3 flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800"><CircleAlert className="size-4 shrink-0" />{formError}</p>}
                  {validations.length ? (
                    <div className="overflow-x-auto rounded-xl border border-slate-200">
                      <table className="w-full min-w-[640px] text-left">
                        <thead className="bg-slate-50 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                          <tr><th className="px-3 py-2.5">Row</th><th className="px-3 py-2.5">Record</th><th className="px-3 py-2.5">Action</th><th className="px-3 py-2.5">Validation</th></tr>
                        </thead>
                        <tbody>
                          {validations.map((row) => (
                            <tr key={row.rowNumber} className="border-t border-slate-100 align-top">
                              <td className="px-3 py-2.5 text-xs font-semibold text-slate-500">{row.rowNumber}</td>
                              <td className="max-w-[220px] px-3 py-2.5"><p className="truncate text-xs font-medium text-[#102d4b]" title={row.title ?? ''}>{row.title || '—'}</p></td>
                              <td className="px-3 py-2.5"><ActionBadge action={row.action} /></td>
                              <td className="max-w-[360px] px-3 py-2.5">{row.status === 'valid' ? <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700"><Check className="size-3.5" />All fields valid</span> : <span className="text-[11px] leading-5 text-rose-700">{errorText(row.fieldErrors)}</span>}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  ) : !formError ? <p className="rounded-xl border border-dashed border-slate-200 bg-slate-50/50 px-4 py-8 text-center text-xs text-slate-500">No rows to preview.</p> : null}
                </div>

                <footer className="flex flex-col-reverse gap-2 border-t border-slate-100 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
                  <p className="text-[11px] text-slate-500">{errorCount ? `${errorCount} invalid row${errorCount === 1 ? '' : 's'} will be skipped. ` : ''}Valid rows are linked to their company by code and stamped with its group company and financial year from the database.</p>
                  <div className="flex gap-2">
                    <button type="button" onClick={reset} disabled={stage === 'importing'} className="h-10 rounded-xl border border-slate-200 px-4 text-xs font-semibold text-slate-600 hover:bg-slate-50 disabled:opacity-50">Cancel</button>
                    <button type="button" onClick={confirmImport} disabled={stage === 'importing' || !validCount || !organizationId} className="inline-flex h-10 items-center justify-center gap-2 rounded-xl bg-primary px-5 text-xs font-semibold text-white disabled:cursor-not-allowed disabled:opacity-60">
                      {stage === 'importing' ? <LoaderCircle className="size-4 animate-spin" /> : <Upload className="size-4" />}
                      {stage === 'importing' ? 'Importing…' : `Import ${validCount} record${validCount === 1 ? '' : 's'}`}
                    </button>
                  </div>
                </footer>
              </>
            )}
          </section>
        </div>
      )}
    </>
  )
}
