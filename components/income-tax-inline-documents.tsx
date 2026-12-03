'use client'

import { useState, type ChangeEvent } from 'react'
import { ArrowDownToLine, BadgeCheck, Check, Eye, FileText, LoaderCircle, Upload, X } from 'lucide-react'

type TaxRecord = { id: string; title: string; createdAt: string; data: Record<string, unknown> }

export function IncomeTaxInlineDocuments({ organizationId, records, onSaved }: { organizationId: string; records: TaxRecord[]; onSaved: () => Promise<unknown> }) {
  const currentYear = new Date().getFullYear()
  const defaultStart = new Date().getMonth() >= 3 ? currentYear : currentYear - 1
  const [financialYear, setFinancialYear] = useState(`${defaultStart}-${String((defaultStart + 1) % 100).padStart(2, '0')}`)
  const [documentType, setDocumentType] = useState('Income tax return')
  const [file, setFile] = useState<File | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [activeDocument, setActiveDocument] = useState<TaxRecord | null>(null)
  const [approval, setApproval] = useState<{ status: 'approved'; approvedBy: string; approvedAt: string } | null>(null)
  const [approvalBusy, setApprovalBusy] = useState(false)
  const [approvalError, setApprovalError] = useState('')
  const documents = records.filter((record) => typeof record.data.filePath === 'string' && record.data.filePath && record.data.financialYear)

  async function openDocument(record: TaxRecord) {
    setActiveDocument(record)
    setApproval(null)
    setApprovalError('')
    const pathname = String(record.data.filePath)
    const response = await fetch(`/api/organization-master/files?approval=1&pathname=${encodeURIComponent(pathname)}`)
    const result = await response.json().catch(() => null)
    if (response.ok) setApproval(result?.approval ?? null)
    else setApprovalError(result?.error ?? 'Unable to check approval status.')
  }

  async function approveDocument() {
    if (!activeDocument) return
    setApprovalBusy(true)
    setApprovalError('')
    try {
      const response = await fetch('/api/organization-master/files', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'approve', pathname: activeDocument.data.filePath }) })
      const result = await response.json().catch(() => null)
      if (!response.ok) throw new Error(result?.error ?? 'Unable to approve this document.')
      setApproval(result.approval)
      await onSaved()
    } catch (caught) {
      setApprovalError(caught instanceof Error ? caught.message : 'Unable to approve this document.')
    } finally {
      setApprovalBusy(false)
    }
  }

  async function uploadDocument() {
    if (!file) {
      setError('Choose a document before uploading.')
      return
    }
    setBusy(true)
    setError('')
    let pathname = ''
    try {
      const uploadData = new FormData()
      uploadData.set('file', file)
      uploadData.set('organizationId', organizationId)
      uploadData.set('section', 'income-tax')
      const uploadResponse = await fetch('/api/organization-master/files', { method: 'POST', body: uploadData })
      const uploaded = await uploadResponse.json().catch(() => null)
      if (!uploadResponse.ok) throw new Error(uploaded?.error ?? 'Private upload failed.')
      pathname = uploaded.pathname
      const startYear = Number(financialYear.slice(0, 4))
      const assessmentYear = `${startYear + 1}–${String((startYear + 2) % 100).padStart(2, '0')}`
      const response = await fetch('/api/organization-master', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ resource: 'records', organizationId, section: 'income-tax', data: { assessmentYear, taxpayerType: 'Company · domestic', financialYear, documentType, fileName: uploaded.fileName, filePath: pathname, status: 'Draft', notes: '' } }),
      })
      const result = await response.json().catch(() => null)
      if (!response.ok) throw new Error(result?.error ?? 'Unable to save the tax document.')
      pathname = ''
      setFile(null)
      const input = document.getElementById('income-tax-inline-file') as HTMLInputElement | null
      if (input) input.value = ''
      await onSaved()
    } catch (caught) {
      if (pathname) void fetch(`/api/organization-master/files?pathname=${encodeURIComponent(pathname)}`, { method: 'DELETE' })
      setError(caught instanceof Error ? caught.message : 'Unable to upload this document.')
    } finally {
      setBusy(false)
    }
  }

  return <section className="rounded-xl border border-sky-200 bg-white p-4" aria-labelledby="income-tax-year-documents">
    <div className="mb-4 flex flex-wrap items-start justify-between gap-3"><div><p className="text-[10px] font-bold uppercase tracking-[0.14em] text-primary">Financial-year documents</p><h4 id="income-tax-year-documents" className="mt-1 text-sm font-bold text-[#102d4b]">Tax returns, audited balance sheet &amp; workings</h4><p className="mt-1 text-xs leading-5 text-slate-500">Upload and save private documents linked to this organisation before saving the income tax record.</p></div><span className="rounded-full bg-slate-100 px-2.5 py-1 text-[10px] font-semibold text-slate-600">{documents.length} saved</span></div>
    <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
      <label className="flex flex-col gap-1.5 text-[11px] font-semibold text-slate-700">Financial year<select value={financialYear} onChange={(event) => setFinancialYear(event.target.value)} className="h-10 rounded-lg border border-slate-200 bg-white px-3 text-xs">{Array.from({ length: 16 }, (_, index) => currentYear - index).map((year) => <option key={year} value={`${year}-${String((year + 1) % 100).padStart(2, '0')}`}>{year}-{String((year + 1) % 100).padStart(2, '0')}</option>)}</select></label>
      <label className="flex flex-col gap-1.5 text-[11px] font-semibold text-slate-700">Document type<select value={documentType} onChange={(event) => setDocumentType(event.target.value)} className="h-10 rounded-lg border border-slate-200 bg-white px-3 text-xs">{['Income tax return', 'Audited balance sheet', 'Tax audit report', 'Tax computation / workings', 'Other supporting document'].map((type) => <option key={type}>{type}</option>)}</select></label>
      <label className="flex flex-col gap-1.5 text-[11px] font-semibold text-slate-700 md:col-span-2">Choose file<input id="income-tax-inline-file" type="file" accept=".pdf,.doc,.docx,.xls,.xlsx,.csv,.png,.jpg,.jpeg" onChange={(event: ChangeEvent<HTMLInputElement>) => setFile(event.target.files?.[0] ?? null)} className="h-10 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs file:mr-2 file:rounded-md file:border-0 file:bg-sky-50 file:px-3 file:py-1 file:text-[11px] file:font-semibold file:text-primary" /><span className="text-[10px] font-normal text-slate-500">PDF, Office, CSV or image · maximum 15 MB</span></label>
    </div>
    <div className="mt-3 flex flex-col justify-between gap-3 border-t border-slate-100 pt-3 sm:flex-row sm:items-center"><p className="text-[11px] text-slate-500">{file?.name ?? 'No file selected'} · documents are stored privately and can be viewed or approved after upload.</p><button type="button" onClick={uploadDocument} disabled={busy || !file} className="inline-flex min-h-9 shrink-0 items-center justify-center gap-2 rounded-lg bg-[#102d4b] px-3 text-xs font-semibold text-white hover:bg-[#173f66] disabled:cursor-not-allowed disabled:opacity-50">{busy ? <LoaderCircle className="size-3.5 animate-spin" /> : <Upload className="size-3.5" />}{busy ? 'Uploading…' : 'Upload & save document'}</button></div>
    {error && <p role="alert" className="mt-3 rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">{error}</p>}
    {documents.length > 0 && <ul className="mt-3 divide-y divide-slate-100 rounded-lg border border-slate-100">{documents.map((record) => <li key={record.id} className="flex flex-wrap items-center justify-between gap-3 px-3 py-2"><div className="flex min-w-0 items-center gap-2"><FileText className="size-4 shrink-0 text-primary" /><span className="truncate text-xs font-medium text-slate-700">{String(record.data.documentType ?? record.title)}</span><span className="shrink-0 text-[10px] text-slate-500">FY {String(record.data.financialYear)}</span>{Boolean(record.data.documentApprovals) && <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-1 text-[10px] font-semibold text-emerald-700"><BadgeCheck className="size-3" />Approved</span>}</div><div className="flex items-center gap-1"><button type="button" onClick={() => void openDocument(record)} aria-label={`View or approve ${String(record.data.fileName ?? record.title)}`} className="inline-flex min-h-8 items-center gap-1 rounded-md border border-slate-200 px-2 text-[11px] font-semibold text-slate-600 hover:bg-slate-50"><Eye className="size-3.5" />View</button><a aria-label={`Download ${String(record.data.fileName ?? record.title)}`} href={`/api/organization-master/files?pathname=${encodeURIComponent(String(record.data.filePath))}`} className="rounded-md p-2 text-slate-500 hover:bg-slate-100 hover:text-primary"><ArrowDownToLine className="size-4" /></a></div></li>)}</ul>}
    {activeDocument && <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-3 sm:p-6" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setActiveDocument(null) }}><section role="dialog" aria-modal="true" aria-labelledby="tax-document-preview-title" className="flex max-h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl"><header className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-4 py-3"><div className="min-w-0"><h3 id="tax-document-preview-title" className="truncate text-sm font-semibold text-slate-900">{String(activeDocument.data.fileName ?? activeDocument.title)}</h3><p className="text-xs text-slate-500">FY {String(activeDocument.data.financialYear)} · {String(activeDocument.data.documentType ?? 'Income tax document')}</p></div><div className="flex flex-wrap items-center gap-2"><a href={`/api/organization-master/files?pathname=${encodeURIComponent(String(activeDocument.data.filePath))}`} className="inline-flex min-h-9 items-center gap-2 rounded-lg border border-slate-200 px-3 text-xs font-semibold text-slate-700"><ArrowDownToLine className="size-4" />Download</a>{approval ? <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-2 text-[11px] font-semibold text-emerald-800"><BadgeCheck className="size-4" />Approved</span> : <button type="button" onClick={approveDocument} disabled={approvalBusy} className="inline-flex min-h-9 items-center gap-2 rounded-lg bg-[#102d4b] px-3 text-xs font-semibold text-white disabled:opacity-60">{approvalBusy ? <LoaderCircle className="size-4 animate-spin" /> : <Check className="size-4" />}{approvalBusy ? 'Approving…' : 'Approve document'}</button>}<button type="button" onClick={() => setActiveDocument(null)} aria-label="Close document preview" className="rounded-lg p-2 text-slate-500 hover:bg-slate-100"><X className="size-4" /></button></div></header>{approval && <p className="border-b border-emerald-100 bg-emerald-50 px-4 py-2 text-[11px] text-emerald-800">Approved by {approval.approvedBy} · {new Date(approval.approvedAt).toLocaleString()}</p>}{approvalError && <p role="alert" className="border-b border-rose-100 bg-rose-50 px-4 py-2 text-xs text-rose-800">{approvalError}</p>}{/\.(pdf|png|jpe?g|webp)$/i.test(String(activeDocument.data.fileName ?? '')) ? <iframe title={`Preview of ${String(activeDocument.data.fileName ?? activeDocument.title)}`} src={`/api/organization-master/files?pathname=${encodeURIComponent(String(activeDocument.data.filePath))}&view=1`} className="min-h-[55vh] flex-1 bg-slate-100 sm:min-h-[68vh]" /> : <div className="flex min-h-64 flex-col items-center justify-center gap-3 p-8 text-center"><FileText className="size-10 text-slate-400" /><p className="max-w-md text-sm text-slate-600">This file type can&apos;t be previewed here. Use Download to view the document.</p></div>}</section></div>}
  </section>
}
