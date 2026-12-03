'use client'

import { useMemo, useRef, useState } from 'react'
import useSWR from 'swr'
import { CheckCircle2, Download, Eye, FileText, Search, ShieldCheck, Trash2, Upload, X, XCircle } from 'lucide-react'
import type { ViewContext } from '../workspace'
import { Badge, Button, Card, CardHeader, Empty, ErrorNotice, Field, Loading, Metric, approvalTone, inputClass, titleCase } from '../primitives'

const fetcher = (url: string) => fetch(url).then((response) => response.json().then((body) => {
  if (!response.ok) throw new Error(body?.error ?? 'Request failed')
  return body
}))

type DocumentRow = {
  id: string
  title: string | null
  document_category: string | null
  document_type: string | null
  document_number: string | null
  document_date: string | null
  issuing_authority: string | null
  file_name: string | null
  file_size: number | string | null
  mime_type: string | null
  approval_status: string | null
  approved_by: string | null
  approved_at: string | null
  rejection_reason: string | null
  uploaded_by: string | null
  created_at: string | null
}

type TaxonomyGroup = { category: string; label: string; types: string[] }

type ListResponse = { rows: DocumentRow[]; total: number; page: number; pages: number; documentTypes: string[]; taxonomy: TaxonomyGroup[] }

function formatBytes(value: unknown): string {
  const bytes = Number(value ?? 0)
  if (!Number.isFinite(bytes) || bytes <= 0) return '—'
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

/**
 * Menu 05 · Document vault and upload.
 *
 * Upload a document against a property, classify it from the governed taxonomy,
 * then view it inline, approve or reject it, and download the original. Files are
 * stored privately in local server storage and streamed back through an authenticated
 * route — the blob URL is never exposed to the browser.
 */
export function DocumentVaultView({ context, onChanged }: { context: ViewContext; onChanged: () => void }) {
  const { companyId, propertyId, onNotice, onNavigate } = context
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState('')
  const [categoryFilter, setCategoryFilter] = useState('')
  const [page, setPage] = useState(1)
  const [viewing, setViewing] = useState<DocumentRow | null>(null)
  const [rejecting, setRejecting] = useState<DocumentRow | null>(null)
  const [rejectionReason, setRejectionReason] = useState('')
  const [busy, setBusy] = useState<string | null>(null)

  const params = new URLSearchParams({ pageSize: '50', page: String(page) })
  if (companyId) params.set('companyId', companyId)
  if (propertyId) params.set('propertyId', propertyId)
  if (search.trim()) params.set('search', search.trim())
  if (statusFilter) params.set('approval_status', statusFilter)
  if (categoryFilter) params.set('document_category', categoryFilter)

  const { data, error, isLoading, mutate } = useSWR<ListResponse>(`/api/property-intelligence/documents?${params.toString()}`, fetcher, { keepPreviousData: true })
  const rows = data?.rows ?? []

  const categories = useMemo(() => (data?.taxonomy ?? []).map((group) => group.category), [data])

  async function decide(document: DocumentRow, decision: 'Approved' | 'Rejected' | 'Pending approval', reason?: string) {
    setBusy(document.id)
    const response = await fetch(`/api/property-intelligence/documents?${params.toString()}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ id: document.id, approvalStatus: decision, rejectionReason: reason }),
    })
    const body = await response.json().catch(() => null)
    setBusy(null)
    if (!response.ok) {
      onNotice(body?.error ?? 'Could not record the decision')
      return
    }
    onNotice(`${document.title ?? 'Document'} ${decision === 'Approved' ? 'approved' : decision === 'Rejected' ? 'rejected' : 'returned to pending'}.`)
    setRejecting(null)
    setRejectionReason('')
    void mutate()
    onChanged()
  }

  async function remove(document: DocumentRow) {
    setBusy(document.id)
    const response = await fetch(`/api/property-intelligence/documents/${document.id}`, { method: 'DELETE' })
    setBusy(null)
    if (!response.ok) {
      onNotice('Could not delete the document')
      return
    }
    onNotice(`${document.title ?? 'Document'} and its stored file were deleted.`)
    setViewing(null)
    void mutate()
    onChanged()
  }

  if (!propertyId) {
    return (
      <Card>
        <Empty
          title="Select a property to open its document vault"
          body="Every document is filed against one property so the title chain, compliance evaluation and due diligence report can cite it as evidence. Choose the property in the scope bar above."
          icon={FileText}
        />
        <div className="flex justify-center pb-6">
          <Button variant="secondary" onClick={() => onNavigate('Company Selection & Property Master')}>Open property master</Button>
        </div>
      </Card>
    )
  }

  const pending = rows.filter((row) => row.approval_status === 'Pending approval').length
  const approved = rows.filter((row) => row.approval_status === 'Approved').length
  const rejected = rows.filter((row) => row.approval_status === 'Rejected').length

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <Metric label="Documents in scope" value={data?.total ?? 0} detail={`${(data?.documentTypes ?? []).length} governed types`} icon={FileText} />
        <Metric label="Pending approval" value={pending} detail="Awaiting a decision" icon={ShieldCheck} tone={pending > 0 ? 'warning' : 'success'} />
        <Metric label="Approved" value={approved} detail="Citable as evidence" icon={CheckCircle2} tone="success" />
        <Metric label="Rejected" value={rejected} detail="Reason recorded on the file" icon={XCircle} tone={rejected > 0 ? 'danger' : 'success'} />
      </div>

      <UploadPanel propertyId={propertyId} taxonomy={data?.taxonomy ?? []} onUploaded={(title) => { onNotice(`${title} uploaded and queued for approval.`); void mutate(); onChanged() }} />

      <Card>
        <CardHeader
          title="Document vault"
          subtitle="View, approve, reject and download every filed document. Files stream from private blob storage through an authenticated route."
          icon={FileText}
          action={
            <>
              <div className="relative hidden sm:block">
                <Search className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-slate-400" />
                <input value={search} onChange={(event) => { setSearch(event.target.value); setPage(1) }} placeholder="Search title, number, authority" aria-label="Search documents" className="h-9 w-56 rounded-lg border border-slate-200 bg-[#f8fbfd] pl-9 pr-3 text-xs outline-none transition focus:border-cyan-400 focus:ring-4 focus:ring-cyan-500/10" />
              </div>
              <select value={statusFilter} onChange={(event) => { setStatusFilter(event.target.value); setPage(1) }} aria-label="Filter by approval status" className="h-9 rounded-lg border border-slate-200 bg-white px-2.5 text-xs text-slate-600 outline-none focus:border-cyan-400">
                <option value="">All statuses</option>
                <option value="Pending approval">Pending approval</option>
                <option value="Approved">Approved</option>
                <option value="Rejected">Rejected</option>
              </select>
              <select value={categoryFilter} onChange={(event) => { setCategoryFilter(event.target.value); setPage(1) }} aria-label="Filter by category" className="h-9 rounded-lg border border-slate-200 bg-white px-2.5 text-xs text-slate-600 outline-none focus:border-cyan-400">
                <option value="">All categories</option>
                {categories.map((category) => <option key={category} value={category}>{category}</option>)}
              </select>
            </>
          }
        />

        {error ? (
          <div className="p-5"><ErrorNotice message={error.message} onRetry={() => void mutate()} /></div>
        ) : isLoading && !data ? (
          <Loading label="Loading the document vault" />
        ) : rows.length === 0 ? (
          <Empty title="No documents filed yet" body={search || statusFilter || categoryFilter ? 'No document matches these filters.' : 'Upload the first document above. It is stored privately and queued for approval.'} icon={FileText} />
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[900px] text-left">
                <thead>
                  <tr className="border-b border-slate-100 text-[10px] uppercase tracking-[0.13em] text-slate-400">
                    <th className="px-5 py-3 font-semibold">Document</th>
                    <th className="px-3 py-3 font-semibold">Type</th>
                    <th className="px-3 py-3 font-semibold">Date</th>
                    <th className="px-3 py-3 font-semibold">File</th>
                    <th className="px-3 py-3 font-semibold">Approval</th>
                    <th className="px-5 py-3 font-semibold"><span className="sr-only">Actions</span></th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => (
                    <tr key={row.id} className="border-b border-slate-50 text-xs text-[#173a5b] last:border-0 hover:bg-slate-50/70">
                      <td className="px-5 py-3">
                        <span className="block max-w-[260px] truncate font-semibold" title={row.title ?? ''}>{row.title || row.file_name || 'Untitled'}</span>
                        <span className="mt-0.5 block text-[10px] text-slate-400">{[row.document_number, row.issuing_authority].filter(Boolean).join(' · ') || 'No number recorded'}</span>
                      </td>
                      <td className="px-3 py-3 text-slate-600">
                        <span className="block max-w-[180px] truncate">{titleCase(row.document_type)}</span>
                        <span className="mt-0.5 block text-[10px] text-slate-400">{row.document_category}</span>
                      </td>
                      <td className="px-3 py-3 tabular-nums text-slate-600">{row.document_date ? String(row.document_date).slice(0, 10) : '—'}</td>
                      <td className="px-3 py-3 text-slate-600">
                        <span className="block max-w-[160px] truncate" title={row.file_name ?? ''}>{row.file_name || '—'}</span>
                        <span className="mt-0.5 block text-[10px] tabular-nums text-slate-400">{formatBytes(row.file_size)}</span>
                      </td>
                      <td className="px-3 py-3">
                        <Badge tone={approvalTone(row.approval_status ?? '')}>{row.approval_status ?? 'Pending approval'}</Badge>
                        {row.rejection_reason && <span className="mt-1 block max-w-[180px] truncate text-[10px] text-rose-600" title={row.rejection_reason}>{row.rejection_reason}</span>}
                      </td>
                      <td className="px-5 py-3">
                        <div className="flex items-center justify-end gap-1">
                          <button onClick={() => setViewing(row)} aria-label={`View ${row.title ?? 'document'}`} className="rounded-md p-1.5 text-slate-400 transition hover:bg-cyan-50 hover:text-primary"><Eye className="size-3.5" /></button>
                          <a href={`/api/property-intelligence/documents/${row.id}?download=1`} download aria-label={`Download ${row.title ?? 'document'}`} className="rounded-md p-1.5 text-slate-400 transition hover:bg-cyan-50 hover:text-primary"><Download className="size-3.5" /></a>
                          {row.approval_status !== 'Approved' && (
                            <button onClick={() => void decide(row, 'Approved')} disabled={busy === row.id} aria-label={`Approve ${row.title ?? 'document'}`} className="rounded-md p-1.5 text-slate-400 transition hover:bg-emerald-50 hover:text-emerald-600 disabled:opacity-40"><CheckCircle2 className="size-3.5" /></button>
                          )}
                          {row.approval_status !== 'Rejected' && (
                            <button onClick={() => { setRejecting(row); setRejectionReason(row.rejection_reason ?? '') }} disabled={busy === row.id} aria-label={`Reject ${row.title ?? 'document'}`} className="rounded-md p-1.5 text-slate-400 transition hover:bg-rose-50 hover:text-rose-600 disabled:opacity-40"><XCircle className="size-3.5" /></button>
                          )}
                          <button onClick={() => void remove(row)} disabled={busy === row.id} aria-label={`Delete ${row.title ?? 'document'}`} className="rounded-md p-1.5 text-slate-400 transition hover:bg-rose-50 hover:text-rose-600 disabled:opacity-40"><Trash2 className="size-3.5" /></button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="flex flex-col items-center justify-between gap-3 border-t border-slate-100 px-5 py-3 sm:flex-row">
              <p className="text-[11px] text-slate-500">{data?.total ?? 0} document{(data?.total ?? 0) === 1 ? '' : 's'} · page {data?.page ?? 1} of {Math.max(1, data?.pages ?? 1)}</p>
              <div className="flex items-center gap-2">
                <Button variant="secondary" onClick={() => setPage((previous) => Math.max(1, previous - 1))} disabled={(data?.page ?? 1) <= 1}>Previous</Button>
                <Button variant="secondary" onClick={() => setPage((previous) => previous + 1)} disabled={(data?.page ?? 1) >= (data?.pages ?? 1)}>Next</Button>
              </div>
            </div>
          </>
        )}
      </Card>

      {viewing && (
        <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-[#08233f]/40 p-4 backdrop-blur-sm" role="dialog" aria-modal="true" aria-label={`Viewing ${viewing.title ?? 'document'}`}>
          <div className="my-6 flex w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-[0_24px_60px_rgba(8,35,63,0.24)]">
            <div className="flex items-start justify-between gap-4 border-b border-slate-100 px-5 py-4">
              <div className="min-w-0">
                <h2 className="truncate text-sm font-bold text-[#102d4b]">{viewing.title || viewing.file_name}</h2>
                <p className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
                  <Badge tone={approvalTone(viewing.approval_status ?? '')}>{viewing.approval_status ?? 'Pending approval'}</Badge>
                  <span>{titleCase(viewing.document_type)} · {viewing.document_category}</span>
                  {viewing.document_number && <span>No. {viewing.document_number}</span>}
                  {viewing.approved_by && <span>Decided by {viewing.approved_by}</span>}
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <a href={`/api/property-intelligence/documents/${viewing.id}?download=1`} download className="inline-flex h-9 items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-600 transition hover:bg-slate-50">
                  <Download className="size-3.5" />Download
                </a>
                <button onClick={() => setViewing(null)} aria-label="Close viewer" className="rounded-lg p-2 text-slate-400 transition hover:bg-slate-100 hover:text-slate-600"><X className="size-4" /></button>
              </div>
            </div>
            <div className="bg-slate-100/60 p-4">
              {String(viewing.mime_type ?? '').startsWith('image/') ? (
                // eslint-disable-next-line @next/next/no-img-element -- streamed from an authenticated route, not a remote CDN
                <img src={`/api/property-intelligence/documents/${viewing.id}`} alt={viewing.title ?? 'Uploaded property document'} className="mx-auto max-h-[62vh] w-auto rounded-lg border border-slate-200 bg-white object-contain" />
              ) : (
                <iframe src={`/api/property-intelligence/documents/${viewing.id}`} title={viewing.title ?? 'Uploaded property document'} className="h-[62vh] w-full rounded-lg border border-slate-200 bg-white" />
              )}
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 px-5 py-4">
              <p className="text-[11px] text-slate-500">
                {formatBytes(viewing.file_size)} · {viewing.mime_type ?? 'unknown type'} · uploaded by {viewing.uploaded_by ?? '—'}
                {viewing.created_at ? ` on ${String(viewing.created_at).slice(0, 10)}` : ''}
              </p>
              <div className="flex items-center gap-2">
                {viewing.approval_status !== 'Approved' && <Button variant="primary" onClick={() => void decide(viewing, 'Approved')} disabled={busy === viewing.id}><CheckCircle2 className="size-3.5" />Approve</Button>}
                {viewing.approval_status !== 'Rejected' && <Button variant="danger" onClick={() => { setRejecting(viewing); setRejectionReason(viewing.rejection_reason ?? '') }} disabled={busy === viewing.id}><XCircle className="size-3.5" />Reject</Button>}
                {viewing.approval_status !== 'Pending approval' && <Button variant="secondary" onClick={() => void decide(viewing, 'Pending approval')} disabled={busy === viewing.id}>Return to pending</Button>}
              </div>
            </div>
          </div>
        </div>
      )}

      {rejecting && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-[#08233f]/40 p-4 backdrop-blur-sm" role="dialog" aria-modal="true" aria-label="Record rejection reason">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-[0_24px_60px_rgba(8,35,63,0.24)]">
            <h2 className="text-sm font-bold text-[#102d4b]">Reject this document</h2>
            <p className="mt-1 text-[11px] text-slate-500">The reason is stored on the record, written to the audit log and surfaced in the due diligence report.</p>
            <Field label="Rejection reason *" className="mt-4">
              <textarea value={rejectionReason} onChange={(event) => setRejectionReason(event.target.value)} rows={3} placeholder="Illegible scan, missing schedule, wrong property…" className={`${inputClass} h-auto py-2 leading-5`} />
            </Field>
            <div className="mt-5 flex justify-end gap-2">
              <Button variant="ghost" onClick={() => { setRejecting(null); setRejectionReason('') }}>Cancel</Button>
              <Button variant="danger" onClick={() => void decide(rejecting, 'Rejected', rejectionReason)} disabled={!rejectionReason.trim() || busy === rejecting.id}>Reject document</Button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

function UploadPanel({ propertyId, taxonomy, onUploaded }: { propertyId: string; taxonomy: TaxonomyGroup[]; onUploaded: (title: string) => void }) {
  const inputRef = useRef<HTMLInputElement>(null)
  const [file, setFile] = useState<File | null>(null)
  const [category, setCategory] = useState(taxonomy[0]?.category ?? '')
  const [type, setType] = useState('')
  const [title, setTitle] = useState('')
  const [number, setNumber] = useState('')
  const [date, setDate] = useState('')
  const [authority, setAuthority] = useState('')
  const [uploading, setUploading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [dragging, setDragging] = useState(false)

  const types = useMemo(() => taxonomy.find((group) => group.category === category)?.types ?? [], [taxonomy, category])

  async function upload(event: React.FormEvent) {
    event.preventDefault()
    if (!file) return
    setUploading(true)
    setError(null)

    const form = new FormData()
    form.set('file', file)
    form.set('propertyId', propertyId)
    form.set('documentCategory', category)
    form.set('documentType', type)
    form.set('title', title || file.name)
    form.set('documentNumber', number)
    form.set('documentDate', date)
    form.set('issuingAuthority', authority)

    const response = await fetch('/api/property-intelligence/documents', { method: 'POST', body: form })
    const body = await response.json().catch(() => null)
    setUploading(false)

    if (!response.ok) {
      setError(body?.error ?? 'Upload failed')
      return
    }

    onUploaded(String(body?.record?.title ?? file.name))
    setFile(null)
    setType('')
    setTitle('')
    setNumber('')
    setDate('')
    setAuthority('')
    if (inputRef.current) inputRef.current.value = ''
  }

  return (
    <Card>
      <CardHeader title="Upload a document" subtitle="PDF, image, Word, Excel or text up to 25 MB. Stored privately, hashed for integrity and queued for approval." icon={Upload} />
      <form onSubmit={upload} className="grid gap-4 p-5 lg:grid-cols-[1fr_1.2fr]">
        <div
          onDragOver={(event) => { event.preventDefault(); setDragging(true) }}
          onDragLeave={() => setDragging(false)}
          onDrop={(event) => {
            event.preventDefault()
            setDragging(false)
            const dropped = event.dataTransfer.files?.[0]
            if (dropped) { setFile(dropped); setTitle(dropped.name) }
          }}
          className={`flex flex-col items-center justify-center rounded-xl border-2 border-dashed px-4 py-8 text-center transition ${dragging ? 'border-cyan-400 bg-cyan-50/60' : file ? 'border-emerald-300 bg-emerald-50/40' : 'border-slate-200 bg-[#f8fbfd]'}`}
        >
          <FileText className={`size-7 ${file ? 'text-emerald-600' : 'text-slate-300'}`} />
          <p className="mt-2 text-xs font-semibold text-[#173a5b]">{file ? file.name : 'Drag a file here, or choose one'}</p>
          <p className="mt-1 text-[10px] text-slate-400">{file ? formatBytes(file.size) : 'The SHA-256 hash is recorded so tampering is detectable'}</p>
          <input
            ref={inputRef}
            type="file"
            accept=".pdf,.png,.jpg,.jpeg,.webp,.gif,.doc,.docx,.xls,.xlsx,.csv,.txt"
            onChange={(event) => {
              const selected = event.target.files?.[0] ?? null
              setFile(selected)
              if (selected && !title) setTitle(selected.name)
            }}
            className="mt-3 block w-full max-w-[240px] text-[11px] text-slate-500 file:mr-3 file:rounded-lg file:border-0 file:bg-[#08233f] file:px-3 file:py-1.5 file:text-[11px] file:font-semibold file:text-white hover:file:bg-[#102d4b]"
            aria-label="Choose a document file"
          />
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Category *">
            <select value={category} onChange={(event) => { setCategory(event.target.value); setType('') }} className={inputClass} required>
              {taxonomy.map((group) => <option key={group.category} value={group.category}>{group.label}</option>)}
            </select>
          </Field>
          <Field label="Document type *" hint="From the governed taxonomy">
            <select value={type} onChange={(event) => setType(event.target.value)} className={inputClass} required>
              <option value="">Select a type</option>
              {types.map((item) => <option key={item} value={item}>{item}</option>)}
            </select>
          </Field>
          <Field label="Title" className="sm:col-span-2">
            <input value={title} onChange={(event) => setTitle(event.target.value)} className={inputClass} placeholder="Defaults to the file name" />
          </Field>
          <Field label="Document number">
            <input value={number} onChange={(event) => setNumber(event.target.value)} className={inputClass} placeholder="Registration or deed number" />
          </Field>
          <Field label="Document date">
            <input type="date" value={date} onChange={(event) => setDate(event.target.value)} className={inputClass} />
          </Field>
          <Field label="Issuing authority" className="sm:col-span-2">
            <input value={authority} onChange={(event) => setAuthority(event.target.value)} className={inputClass} placeholder="Sub-Registrar, DTCP, CMDA, Panchayat…" />
          </Field>

          {error && <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-2.5 text-[11px] leading-5 text-rose-800 sm:col-span-2">{error}</p>}

          <div className="flex items-center justify-end gap-2 sm:col-span-2">
            <Button type="submit" variant="primary" disabled={!file || !type || uploading}>
              <Upload className="size-3.5" />{uploading ? 'Uploading…' : 'Upload document'}
            </Button>
          </div>
        </div>
      </form>
    </Card>
  )
}
