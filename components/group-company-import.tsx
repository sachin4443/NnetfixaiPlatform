'use client'

import { useRef, useState } from 'react'
import * as XLSX from 'xlsx'
import { BadgeCheck, Check, CircleAlert, FileText, LoaderCircle, Plus, Upload, X } from 'lucide-react'
import { groupCompanyImportFields, organizationCompanyFields, type MasterField } from '@/lib/organization-master-definitions'
import { downloadTemplate, parseImportFile, validateImportRows, type ParsedRow, type RowValidation } from '@/lib/organization-master-import'

// Excel import for the group-first flow: group companies (module 1) and associated
// companies linked by group code (module 2). Parsing and preview run in the browser with
// the same field rules as manual entry; the server re-validates every row before insert.

type ImportSummary = { total: number; inserted: number; updated: number; skipped: number; errors?: { row: number; fieldErrors: Record<string, string[]> }[] }

type GroupCompanyImportDialogProps = {
  mode: 'groups' | 'companies'
  defaultGroupCode?: string
  onClose: () => void
  onImported: () => Promise<unknown> | void
  onAction: (message: string) => void
}

const PAN_PATTERN = /^[A-Z]{5}[0-9]{4}[A-Z]$/
const GSTIN_PATTERN = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

function sampleValue(field: MasterField): string {
  if (field.type === 'select') return field.options?.[0] ?? ''
  if (field.type === 'email') return 'name@example.com'
  if (field.type === 'tel') return '+91 98765 43210'
  if (field.type === 'url') return 'https://example.com'
  if (field.key === 'pan') return 'ABCDE1234F'
  if (field.key === 'gstin') return '22ABCDE1234F1Z5'
  if (field.key === 'pinCode') return '500001'
  if (field.key === 'country') return 'India'
  if (field.key === 'companyName') return 'Example Group Company Private Limited'
  return ''
}

function downloadGroupTemplate() {
  const matrix = [
    groupCompanyImportFields.map((field) => field.label),
    groupCompanyImportFields.map((field) => sampleValue(field)),
  ]
  const worksheet = XLSX.utils.aoa_to_sheet(matrix)
  worksheet['!cols'] = matrix[0].map(() => ({ wch: 26 }))
  const guide = XLSX.utils.aoa_to_sheet([
    ['Column heading', 'Field key', 'Type', 'Required', 'Allowed values / format', 'Max length'],
    ...groupCompanyImportFields.map((field) => [field.label, field.key, field.type, field.required ? 'Yes' : 'No', field.options ? field.options.join(' | ') : field.type, field.maxLength ? String(field.maxLength) : '']),
    ['Company ID (GC-0001) and Group Code (GRP000001) are generated automatically — do not add columns for them.', '', '', '', '', ''],
  ])
  guide['!cols'] = [{ wch: 34 }, { wch: 24 }, { wch: 10 }, { wch: 10 }, { wch: 58 }, { wch: 10 }]
  const workbook = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(workbook, worksheet, 'Template')
  XLSX.utils.book_append_sheet(workbook, guide, 'Field guide')
  XLSX.writeFile(workbook, 'group-company-import-template.xlsx')
}

function validateGroupRows(rows: ParsedRow[]): RowValidation[] {
  const seenNames = new Set<string>()
  const seenPans = new Set<string>()
  return rows.map((row) => {
    const fieldErrors: Record<string, string[]> = {}
    const name = String(row.values.companyName ?? '').trim()
    if (!name) fieldErrors.companyName = ['Company name is required.']
    else if (seenNames.has(name.toLowerCase())) fieldErrors.companyName = [`"${name}" appears more than once in this sheet.`]
    const pan = String(row.values.pan ?? '').trim().toUpperCase()
    if (pan && !PAN_PATTERN.test(pan)) fieldErrors.pan = ['Enter a valid PAN.']
    else if (pan && seenPans.has(pan)) fieldErrors.pan = [`PAN ${pan} appears more than once in this sheet.`]
    const gstin = String(row.values.gstin ?? '').trim().toUpperCase()
    if (gstin && !GSTIN_PATTERN.test(gstin)) fieldErrors.gstin = ['Enter a valid GSTIN.']
    const email = String(row.values.email ?? '').trim()
    if (email && !EMAIL_PATTERN.test(email)) fieldErrors.email = ['Enter a valid email address.']
    if (Object.keys(fieldErrors).length) return { rowNumber: row.rowNumber, values: row.values, status: 'invalid' as const, action: 'skip' as const, fieldErrors }
    if (name) seenNames.add(name.toLowerCase())
    if (pan) seenPans.add(pan)
    return { rowNumber: row.rowNumber, values: row.values, payload: { ...row.values }, status: 'valid' as const, action: 'insert' as const, title: name }
  })
}

function validateCompanyRows(rows: ParsedRow[], defaultGroupCode: string): RowValidation[] {
  // Rows with a blank group code inherit the group the dialog was opened from.
  const prepared = rows.map((row) => {
    const values = { ...row.values }
    if (!String(values.groupCompanyCode ?? '').trim() && defaultGroupCode) values.groupCompanyCode = defaultGroupCode
    return { ...row, values }
  })
  const results = validateImportRows({ sectionKey: 'profile', rows: prepared, existingRecords: [], resource: 'companies' })
  const seenCodes = new Set<string>()
  return results.map((result, index) => {
    const values = prepared[index]?.values ?? {}
    const fieldErrors: Record<string, string[]> = { ...(result.fieldErrors ?? {}) }
    const groupCode = String(values.groupCompanyCode ?? '').trim()
    if (!groupCode) fieldErrors.groupCompanyCode = ['Group code is required — fill the Group company code column, or open this import from a group card.']
    const companyCode = String(values.companyCode ?? '').trim().toLowerCase()
    if (result.status === 'valid' && companyCode) {
      if (seenCodes.has(companyCode)) fieldErrors.companyCode = [`Company code "${values.companyCode}" appears more than once in this sheet.`]
      else seenCodes.add(companyCode)
    }
    if (Object.keys(fieldErrors).length) return { ...result, status: 'invalid' as const, action: 'skip' as const, fieldErrors }
    return { ...result, action: 'insert' as const, title: String(values.legalName ?? '') || result.title }
  })
}

export function GroupCompanyImportDialog({ mode, defaultGroupCode = '', onClose, onImported, onAction }: GroupCompanyImportDialogProps) {
  const fileInputRef = useRef<HTMLInputElement>(null)
  const [stage, setStage] = useState<'pick' | 'preview' | 'importing' | 'done'>('pick')
  const [validations, setValidations] = useState<RowValidation[]>([])
  const [fileName, setFileName] = useState('')
  const [formError, setFormError] = useState('')
  const [summary, setSummary] = useState<ImportSummary | null>(null)
  const fields = mode === 'groups' ? groupCompanyImportFields : organizationCompanyFields
  const title = mode === 'groups' ? 'Import group companies' : 'Import associated companies'
  const validCount = validations.filter((row) => row.status === 'valid').length
  const errorCount = validations.length - validCount

  function downloadTemplateFile() {
    if (mode === 'groups') {
      downloadGroupTemplate()
      onAction('Group company import template downloaded (Excel).')
      return
    }
    downloadTemplate({ format: 'excel', sectionKey: 'associated-companies', fields: organizationCompanyFields, relationship: { groupCompanyCode: defaultGroupCode || 'GRP000001', companyCode: '', companyName: '' }, resource: 'companies' })
    onAction('Associated company import template downloaded (Excel).')
  }

  async function handleFile(file: File) {
    setFileName(file.name)
    setFormError('')
    setSummary(null)
    const result = await parseImportFile(fields, file, 'companies')
    if (result.error) {
      setValidations([])
      setFormError(result.error)
      setStage('preview')
      return
    }
    setValidations(mode === 'groups' ? validateGroupRows(result.rows) : validateCompanyRows(result.rows, defaultGroupCode))
    setStage('preview')
  }

  async function confirmImport() {
    const payloads = validations.filter((row) => row.status === 'valid' && row.payload).map((row) => row.payload as Record<string, unknown>)
    if (!payloads.length) return
    setStage('importing')
    setFormError('')
    try {
      const response = await fetch('/api/group-companies/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ resource: mode, fileName, rows: payloads }),
      })
      const body = await response.json().catch(() => null)
      if (!response.ok) {
        setFormError(body?.error ?? 'Import failed. Please retry.')
        setStage('preview')
        return
      }
      setSummary(body.summary as ImportSummary)
      setStage('done')
      await onImported()
      onAction(`Import complete · ${body.summary.inserted} added, ${body.summary.skipped} skipped.`)
    } catch {
      setFormError('Import failed. Check your connection and retry.')
      setStage('preview')
    }
  }

  function errorText(fieldErrors?: Record<string, string[]>) {
    if (!fieldErrors) return ''
    return Object.entries(fieldErrors).map(([key, messages]) => {
      const fieldLabel = key === '_row' ? 'Row' : key === 'groupCompanyCode' ? 'Group company code' : fields.find((field) => field.key === key)?.label ?? key
      return `${fieldLabel}: ${messages.join(', ')}`
    }).join(' · ')
  }

  function reset() {
    setStage('pick')
    setValidations([])
    setFileName('')
    setFormError('')
    setSummary(null)
    if (fileInputRef.current) fileInputRef.current.value = ''
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-3 sm:p-6" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && stage !== 'importing') onClose() }}>
      <section role="dialog" aria-modal="true" aria-labelledby="group-import-title" className="flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
        <header className="flex items-start justify-between gap-3 border-b border-slate-200 px-5 py-4">
          <div className="min-w-0">
            <h2 id="group-import-title" className="text-sm font-semibold text-[#102d4b]">{title}</h2>
            <p className="mt-0.5 truncate text-xs text-slate-500">{fileName || 'Excel bulk import'} · validated against the same rules as manual entry</p>
          </div>
          <button type="button" onClick={onClose} disabled={stage === 'importing'} aria-label="Close import dialog" className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 disabled:opacity-50"><X className="size-4" /></button>
        </header>

        <input ref={fileInputRef} type="file" accept=".xlsx,.xls,.csv" className="hidden" aria-label={`Choose ${title} file`} onChange={(event) => { const file = event.target.files?.[0]; if (file) void handleFile(file) }} />

        {stage === 'pick' && (
          <div className="flex flex-col items-center gap-4 px-6 py-10 text-center">
            <span className="flex size-14 items-center justify-center rounded-2xl bg-cyan-50 text-primary"><Upload className="size-7" /></span>
            <div>
              <h3 className="text-base font-semibold text-[#102d4b]">{title}</h3>
              <p className="mx-auto mt-1 max-w-md text-sm leading-6 text-slate-500">
                {mode === 'groups'
                  ? 'Upload an Excel sheet of group companies. Company ID (GC-0001) and Group Code (GRP000001) are generated automatically for every accepted row.'
                  : `Upload an Excel sheet of client organisations. Each row is linked to its group by the "Group company code" column${defaultGroupCode ? ` — blank cells inherit ${defaultGroupCode}` : ''} and duplicates are skipped.`}
              </p>
            </div>
            <div className="flex flex-wrap justify-center gap-2">
              <button type="button" onClick={downloadTemplateFile} className="inline-flex h-10 items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 text-xs font-semibold text-slate-600 shadow-sm transition hover:border-cyan-300 hover:text-primary"><FileText className="size-4" />Download template (.xlsx)</button>
              <button type="button" onClick={() => fileInputRef.current?.click()} className="inline-flex h-10 items-center gap-2 rounded-xl bg-primary px-4 text-xs font-semibold text-white shadow-sm transition hover:bg-cyan-700"><Upload className="size-4" />Choose file</button>
            </div>
            {formError && <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">{formError}</p>}
          </div>
        )}

        {stage === 'done' && summary && (
          <div className="flex flex-col items-center gap-4 px-6 py-10 text-center">
            <span className="flex size-14 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-600"><BadgeCheck className="size-7" /></span>
            <div>
              <h3 className="text-base font-semibold text-[#102d4b]">Import finished</h3>
              <p className="mt-1 text-sm text-slate-500">{summary.inserted} added · {summary.skipped} skipped of {summary.total} rows.</p>
            </div>
            {Boolean(summary.errors?.length) && (
              <div className="max-h-44 w-full overflow-y-auto rounded-xl border border-rose-200 bg-rose-50 p-3 text-left">
                <p className="text-[11px] font-bold text-rose-800">Skipped rows</p>
                {summary.errors?.map((error, index) => <p key={index} className="mt-1 text-[11px] leading-5 text-rose-700">Row {error.row} · {errorText(error.fieldErrors)}</p>)}
              </div>
            )}
            <button type="button" onClick={onClose} className="h-10 rounded-xl bg-primary px-5 text-xs font-semibold text-white hover:bg-cyan-700">Done</button>
          </div>
        )}

        {(stage === 'preview' || stage === 'importing') && (
          <>
            <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 bg-slate-50/70 px-5 py-3 text-[11px] font-semibold">
              <span className="rounded-full bg-white px-2.5 py-1 text-slate-600 ring-1 ring-slate-200">{validations.length} row{validations.length === 1 ? '' : 's'} parsed</span>
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 text-emerald-700 ring-1 ring-emerald-200"><Plus className="size-3" />{validCount} ready</span>
              <span className="inline-flex items-center gap-1 rounded-full bg-rose-50 px-2.5 py-1 text-rose-700 ring-1 ring-rose-200"><CircleAlert className="size-3" />{errorCount} skip</span>
              <button type="button" onClick={() => fileInputRef.current?.click()} disabled={stage === 'importing'} className="ml-auto inline-flex items-center gap-1 rounded-full bg-white px-2.5 py-1 text-slate-600 ring-1 ring-slate-200 hover:text-primary disabled:opacity-50"><Upload className="size-3" />Choose a different file</button>
            </div>
            <div className="flex-1 overflow-y-auto px-5 py-4">
              {formError && <p role="alert" className="mb-3 flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800"><CircleAlert className="size-4 shrink-0" />{formError}</p>}
              {validations.length ? (
                <div className="overflow-x-auto rounded-xl border border-slate-200">
                  <table className="w-full min-w-[640px] text-left">
                    <thead className="bg-slate-50 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                      <tr><th className="px-3 py-2.5">Row</th><th className="px-3 py-2.5">{mode === 'groups' ? 'Group company' : 'Company'}</th><th className="px-3 py-2.5">Action</th><th className="px-3 py-2.5">Validation</th></tr>
                    </thead>
                    <tbody>
                      {validations.map((row) => (
                        <tr key={row.rowNumber} className="border-t border-slate-100 align-top">
                          <td className="px-3 py-2.5 text-xs font-semibold text-slate-500">{row.rowNumber}</td>
                          <td className="max-w-[220px] px-3 py-2.5"><p className="truncate text-xs font-medium text-[#102d4b]" title={row.title ?? ''}>{row.title || '—'}</p>{mode === 'companies' && <p className="mt-0.5 text-[10px] text-slate-400">Group {String(row.values.groupCompanyCode ?? '') || '—'}</p>}</td>
                          <td className="px-3 py-2.5">{row.status === 'valid' ? <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 ring-1 ring-emerald-200"><Plus className="size-3" />New</span> : <span className="inline-flex items-center gap-1 rounded-full bg-rose-50 px-2 py-0.5 text-[10px] font-semibold text-rose-700 ring-1 ring-rose-200"><CircleAlert className="size-3" />Skip</span>}</td>
                          <td className="max-w-[360px] px-3 py-2.5">{row.status === 'valid' ? <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700"><Check className="size-3.5" />All fields valid</span> : <span className="text-[11px] leading-5 text-rose-700">{errorText(row.fieldErrors)}</span>}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : !formError ? <p className="rounded-xl border border-dashed border-slate-200 bg-slate-50/50 px-4 py-8 text-center text-xs text-slate-500">No rows to preview.</p> : null}
            </div>
            <footer className="flex flex-col-reverse gap-2 border-t border-slate-100 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-[11px] text-slate-500">{errorCount ? `${errorCount} invalid row${errorCount === 1 ? '' : 's'} will be skipped. ` : ''}{mode === 'groups' ? 'Company ID and Group Code are generated for each accepted row.' : 'Accepted rows are linked to their group and stamped with its Group Code.'}</p>
              <div className="flex gap-2">
                <button type="button" onClick={reset} disabled={stage === 'importing'} className="h-10 rounded-xl border border-slate-200 px-4 text-xs font-semibold text-slate-600 hover:bg-slate-50 disabled:opacity-50">Back</button>
                <button type="button" onClick={confirmImport} disabled={stage === 'importing' || !validCount} className="inline-flex h-10 items-center justify-center gap-2 rounded-xl bg-primary px-5 text-xs font-semibold text-white disabled:cursor-not-allowed disabled:opacity-60">
                  {stage === 'importing' ? <LoaderCircle className="size-4 animate-spin" /> : <Upload className="size-4" />}
                  {stage === 'importing' ? 'Importing…' : `Import ${validCount} row${validCount === 1 ? '' : 's'}`}
                </button>
              </div>
            </footer>
          </>
        )}
      </section>
    </div>
  )
}
