'use client'
import { Can } from '@/components/permissions-provider'

import { useMemo, useRef, useState, type FormEvent } from 'react'
import useSWR, { mutate } from 'swr'
import { Activity, ArrowDownToLine, BadgeCheck, Building2, CalendarClock, Check, ChevronDown, CircleAlert, Eye, FileCheck2, FileText, Gavel, Layers, LoaderCircle, Pencil, Plus, ReceiptIndianRupee, RefreshCw, Search, ShieldCheck, Trash2, Upload, UsersRound, X } from 'lucide-react'
import { organizationCompanyFields, organizationMasterModules, organizationSections, organizationTabs, type MasterField, type OrganizationSection } from '@/lib/organization-master-definitions'
import { OrganisationOfficeRecords } from '@/components/organisation-office-records'
import { IncomeTaxInlineDocuments } from '@/components/income-tax-inline-documents'
import { SectionDataToolbar } from '@/components/organisation-master-data-toolbar'
import { GroupCompanyImportDialog } from '@/components/group-company-import'
import { setActiveGroup } from '@/components/groups/group-switcher'
import type { ImportRecord } from '@/lib/organization-master-import'

type Company = Record<string, string | null> & { id: string; groupCompanyId: string | null; ownershipPercentage?: number | string | null; createdAt: string; updatedAt: string }
type MasterRecord = { id: string; organizationId: string; sectionKey: string; title: string; status: string; data: Record<string, unknown>; createdAt: string; updatedAt: string }
type AuditEvent = { id: string; sectionKey: string; recordId: string | null; action: string; summary: string; actorEmail: string; createdAt: string }
type CompanyResponse = { companies: Company[] }
type GroupCompany = { id: string; companyId: string; groupCode: string | null; companyName: string; groupName: string | null; parentCompanyName: string | null; entityType: string | null; pan: string | null; gstin: string | null; registeredAddress: string | null; city: string | null; state: string | null; pinCode: string | null; country: string | null; contactPerson: string | null; contactNumber: string | null; email: string | null; website: string | null; groupStructureType: string | null; incorporationDetails: string | null; remarks: string | null; status: string; linkedOrganizations?: number; createdAt: string; updatedAt: string }
type GroupCompaniesResponse = { companies: GroupCompany[] }
type BusinessGroupsResponse = { groups: Array<{ id: string; code: string; name: string; description: string | null; companies: number }>; ungrouped: number; total: number; active: string | null }
type RecordsResponse = { records: MasterRecord[] }
type AuditResponse = { events: AuditEvent[] }
type EditorState = 'company' | 'record' | null
type BankingAttachment = { id: string; title: string; category: string; fileName: string; filePath: string; companyId: string; financialYear: string; manualFinancialYear: string; financialYearManual: boolean; statementDate: string; uploadedAt: string; isSaved?: boolean }
type DirectorAttachmentCategory = 'Director PAN' | 'Aadhaar card' | 'CIBIL report' | 'Passport photo' | 'Full-length photo' | 'Passport copy' | 'Other KYC document'
type DirectorAttachment = { id: string; title: string; category: DirectorAttachmentCategory; fileName: string; filePath: string; companyId: string; uploadedAt: string; viewToken?: string; isSaved?: boolean }
type DocumentPreview = { pathname: string; fileName: string; viewToken?: string } | null

const bankingAttachmentCategories = ['Bank statement', 'Loan sanction letter', 'Repayment schedule', 'Facility / account letter', 'Security / collateral document', 'Other']
const directorAttachmentCategories: DirectorAttachmentCategory[] = ['Director PAN', 'Aadhaar card', 'CIBIL report', 'Passport photo', 'Full-length photo', 'Passport copy', 'Other KYC document']
const financialYearOptions = Array.from({ length: 21 }, (_, index) => {
  const startYear = 2035 - index
  return `${startYear}-${String((startYear + 1) % 100).padStart(2, '0')}`
})
const bankingFieldGroups = [
  { title: 'Record and bank details', keys: ['recordCategory', 'bankName', 'accountType', 'accountNumberLast4', 'ifscCode', 'branchName', 'openingDate', 'facilityAmount', 'currency', 'status', 'feedStatus'] },
  { title: 'Loan facility details', keys: ['loanReference', 'sanctionDate', 'disbursementDate', 'disbursedAmount', 'outstandingAmount', 'interestRate', 'repaymentFrequency', 'emiAmount', 'tenureMonths', 'maturityDate', 'nextPaymentDate', 'loanPurpose', 'collateral', 'guarantors'] },
  { title: 'Notes', keys: ['notes'] },
]

const fetcher = async <T,>(url: string): Promise<T> => {
  const response = await fetch(url)
  const body = await response.json().catch(() => null)
  if (!response.ok) throw new Error(body?.error ?? 'Unable to load organization records.')
  return body as T
}

type DocumentApproval = { status: 'approved'; approvedBy: string; approvedAt: string } | null

function DocumentApprovalControl({ pathname, compact = false, saved = true }: { pathname: string; compact?: boolean; saved?: boolean }) {
  const approvalKey = pathname && saved ? `/api/organization-master/files?approval=1&pathname=${encodeURIComponent(pathname)}` : null
  const { data, error, isLoading, mutate: refreshApproval } = useSWR<{ approval: DocumentApproval }>(approvalKey, fetcher)
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState('')

  async function approveDocument() {
    setSaving(true)
    setSaveError('')
    try {
      const response = await fetch('/api/organization-master/files', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'approve', pathname }),
      })
      const body = await response.json().catch(() => null)
      if (!response.ok) throw new Error(body?.error ?? 'Unable to approve this document.')
      await refreshApproval({ approval: body.approval }, { revalidate: false })
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : 'Unable to approve this document. Please retry.')
    } finally {
      setSaving(false)
    }
  }

  if (!pathname) return null
  if (!saved) return <p className="text-[11px] text-slate-500">Save this record before approving its document.</p>
  if (data?.approval?.status === 'approved') {
    const approvedDate = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(data.approval.approvedAt))
    return <div className={compact ? 'flex flex-wrap items-center gap-2' : 'rounded-xl border border-emerald-200 bg-emerald-50 p-3'}>
      <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-100 px-2.5 py-1 text-[11px] font-semibold text-emerald-800"><BadgeCheck className="size-3.5" />Approved</span>
      <span className="text-[11px] text-emerald-800">By {data.approval.approvedBy} · {approvedDate}</span>
    </div>
  }

  return <div className={compact ? 'flex flex-col items-start gap-1' : 'rounded-xl border border-slate-200 bg-slate-50 p-3'}>
    <button type="button" onClick={approveDocument} disabled={saving || isLoading} className="inline-flex min-h-9 items-center gap-2 rounded-lg bg-[#102d4b] px-3 text-xs font-semibold text-white transition hover:bg-[#173f66] disabled:cursor-not-allowed disabled:opacity-60" aria-label="Approve this uploaded document">
      {saving ? <LoaderCircle className="size-3.5 animate-spin" /> : <BadgeCheck className="size-3.5" />}
      {saving ? 'Saving approval…' : isLoading ? 'Checking status…' : 'Approve document'}
    </button>
    {(saveError || error) && <p role="alert" className="text-[11px] text-rose-700">{saveError || error?.message}</p>}
  </div>
}

function blankValues(fields: readonly MasterField[]) {
  return Object.fromEntries(fields.map((field) => [field.key, ''])) as Record<string, string>
}

function valuesFor(fields: readonly MasterField[], value?: Record<string, unknown> | Company | null) {
  const result = blankValues(fields)
  for (const field of fields) {
    const current = value?.[field.key]
    if (current !== undefined && current !== null) result[field.key] = String(current)
  }
  return result
}

function PrivateFileControl({ id, value, fileName, savedPath, uploading, required, onUpload }: { id: string; value: string; fileName: string; savedPath: string; uploading: boolean; required: boolean; onUpload: (file: File) => void }) {
  const [previewOpen, setPreviewOpen] = useState(false)
  const isSaved = Boolean(value && value === savedPath)
  return <div className="md:col-span-2">
    <label htmlFor={id} className="mb-2 block text-xs font-semibold text-slate-700">Private file attachment{required && <span className="ml-1 text-rose-600" aria-hidden="true">*</span>}</label>
    <div className="rounded-2xl border border-dashed border-slate-300 bg-gradient-to-br from-slate-50 to-cyan-50/60 p-4 transition hover:border-cyan-400 sm:p-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"><div className="flex items-center gap-3"><span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-white text-primary shadow-sm ring-1 ring-slate-200"><Upload className="size-5" /></span><div><p className="text-sm font-semibold text-slate-800">{fileName || 'Add a secure document'}</p><p id={`${id}-help`} className="mt-1 text-xs leading-5 text-slate-500">PDF, Office document, CSV or image · up to 15 MB · private to this workspace</p></div></div><label htmlFor={id} className={`inline-flex min-h-10 cursor-pointer items-center justify-center rounded-lg bg-[#102d4b] px-4 text-xs font-semibold text-white transition hover:bg-[#173f66] ${uploading ? 'pointer-events-none opacity-60' : ''}`}>{uploading ? 'Uploading securely…' : fileName ? 'Replace file' : 'Choose file'}</label></div>
      <input id={id} type="file" accept=".pdf,.doc,.docx,.xls,.xlsx,.csv,.png,.jpg,.jpeg" disabled={uploading} onChange={(event) => { const file = event.target.files?.[0]; if (file) onUpload(file); event.currentTarget.value = '' }} className="sr-only" aria-describedby={`${id}-help`} />
      {isSaved && <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-slate-200 pt-3"><button type="button" onClick={() => setPreviewOpen(true)} className="inline-flex min-h-9 items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:border-cyan-300"><Eye className="size-3.5" />View document</button><a className="inline-flex min-h-9 items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:border-cyan-300" href={`/api/organization-master/files?pathname=${encodeURIComponent(value)}`}><ArrowDownToLine className="size-3.5" />Download</a><DocumentApprovalControl pathname={value} compact /></div>}
      {previewOpen && <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-3 sm:p-6" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setPreviewOpen(false) }}><section role="dialog" aria-modal="true" aria-labelledby={`${id}-preview-title`} className="flex max-h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl"><header className="flex items-center justify-between gap-3 border-b border-slate-200 px-4 py-3"><h2 id={`${id}-preview-title`} className="truncate text-sm font-semibold text-slate-900">{fileName || 'Private document'}</h2><div className="flex items-center gap-2"><a href={`/api/organization-master/files?pathname=${encodeURIComponent(value)}`} className="inline-flex min-h-9 items-center gap-2 rounded-lg border border-slate-200 px-3 text-xs font-semibold text-slate-700"><ArrowDownToLine className="size-4" />Download</a><button type="button" onClick={() => setPreviewOpen(false)} aria-label="Close document preview" className="rounded-lg p-2 text-slate-500 hover:bg-slate-100"><X className="size-4" /></button></div></header>{/\.(pdf|png|jpe?g)$/i.test(fileName) ? <iframe title={`Preview of ${fileName}`} src={`/api/organization-master/files?pathname=${encodeURIComponent(value)}&view=1`} className="min-h-[55vh] flex-1 bg-slate-100 sm:min-h-[68vh]" /> : <p className="p-8 text-center text-sm text-slate-600">This file type cannot be previewed in the browser. Download it to view the document.</p>}</section></div>}
      {!isSaved && value && <p className="mt-3 text-xs font-medium text-emerald-700">Upload complete. Save the record to attach this document.</p>}
    </div>
  </div>
}

function FieldControl({ field, value, onChange, error, id, pattern, patternMessage }: { field: MasterField; value: string; onChange: (value: string) => void; error?: string; id: string; pattern?: string; patternMessage?: string }) {
  const controlClass = `mt-1.5 min-h-10 w-full rounded-xl border bg-white px-3 py-2 text-sm font-normal text-slate-800 outline-none transition focus:border-cyan-500 focus:ring-4 focus:ring-cyan-500/10 ${error ? 'border-rose-400' : 'border-slate-200'}`
  const common = {
    id,
    value,
    required: field.required,
    maxLength: field.maxLength,
    'aria-invalid': Boolean(error),
    'aria-describedby': error ? `${id}-error` : undefined,
    onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => onChange(event.target.value),
  }

  return <div className={field.type === 'textarea' ? 'md:col-span-2' : ''}>
    <label htmlFor={id} className="block text-xs font-semibold text-slate-700">{field.label}{field.required && <span className="ml-1 text-rose-600" aria-hidden="true">*</span>}</label>
    {field.type === 'textarea' ? <textarea {...common} className={`${controlClass} min-h-24 resize-y`} placeholder={field.placeholder ?? `Enter ${field.label.toLowerCase()}`} /> : field.type === 'select' ? <select {...common} className={controlClass}><option value="">Select {field.label.toLowerCase()}</option>{field.options?.map((option) => <option key={option} value={option}>{option}</option>)}</select> : <input {...common} type={field.type === 'percent' ? 'number' : field.type} pattern={pattern ?? (field.key === 'pan' ? '[A-Za-z]{5}[0-9]{4}[A-Za-z]' : field.key === 'tan' ? '[A-Za-z]{4}[0-9]{5}[A-Za-z]' : field.key === 'gstin' ? '[0-9]{2}[A-Za-z]{5}[0-9]{4}[A-Za-z][1-9A-Za-z]Z[0-9A-Za-z]' : field.key === 'financialYear' ? '[0-9]{4}-[0-9]{2}' : undefined)} title={patternMessage ?? (field.key === 'pan' ? 'PAN format: 5 letters, 4 digits, 1 letter.' : field.key === 'tan' ? 'TAN format: 4 letters, 5 digits, 1 letter.' : field.key === 'gstin' ? 'Enter a valid 15-character GSTIN.' : field.key === 'financialYear' ? 'Use financial year format YYYY-YY, such as 2025-26.' : undefined)} min={field.type === 'number' || field.type === 'percent' ? 0 : undefined} max={field.type === 'percent' ? 100 : undefined} step={field.type === 'number' || field.type === 'percent' ? 'any' : undefined} placeholder={field.placeholder ?? `Enter ${field.label.toLowerCase()}`} className={controlClass} />}
    {error && <p id={`${id}-error`} className="mt-1 text-xs text-rose-700">{error}</p>}
  </div>
}

const companyGroups = [
  { title: 'Identity & legal standing', keys: ['companyCode', 'legalName', 'tradeName', 'entityType', 'previousNames', 'incorporationDate', 'commencementDate', 'cin'] },
  { title: 'Tax & statutory registrations', keys: ['pan', 'tan', 'gstin', 'pfNumber', 'esiNumber'] },
  { title: 'Business & governance', keys: ['industry', 'mainBusinessActivity', 'nicCodes', 'fiscalYear', 'accountingCurrency', 'groupRelationship', 'ownershipPercentage', 'relationshipManager', 'status', 'recordStatus'] },
  { title: 'Contact & registered office', keys: ['website', 'email', 'phone', 'registeredAddressLine1', 'registeredAddressLine2', 'city', 'state', 'postalCode', 'country'] },
]

// Rendered inside the "Group company link" fieldset of the company form; the generic
// fieldset loop skips them so they are not rendered twice.
const groupLinkFieldKeys = new Set(['groupRelationship', 'ownershipPercentage'])

const blankGroupForm = { companyName: '', groupName: '', parentCompanyName: '', entityType: '', pan: '', gstin: '', registeredAddress: '', city: '', state: '', pinCode: '', country: 'India', contactPerson: '', contactNumber: '', email: '', website: '', groupStructureType: '', incorporationDetails: '', remarks: '', status: 'Active' }
const groupInputClass = 'h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm outline-none focus:border-cyan-500 focus:ring-4 focus:ring-cyan-500/10'
const groupAreaClass = 'min-h-20 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-cyan-500 focus:ring-4 focus:ring-cyan-500/10'
const groupLabelClass = 'mb-1 block text-[11px] font-semibold text-slate-700'

const sectionIcons: Record<string, typeof Building2> = {
  profile: Building2,
  addresses: Building2,
  registrations: ReceiptIndianRupee,
  'income-tax': FileCheck2,
  'roc-verification': ShieldCheck,
  incorporation: FileCheck2,
  msme: BadgeCheck,
  governance: Gavel,
  people: UsersRound,
  banking: ReceiptIndianRupee,
  licenses: BadgeCheck,
  documents: FileText,
  'additional-documents': FileText,
  compliance: CalendarClock,
  'ai-intelligence': BadgeCheck,
  'audit-trail': Activity,
}

function statusStyle(status: string) {
  if (/active|verified|approved|completed|filed|connected/i.test(status)) return 'bg-emerald-50 text-emerald-700 ring-emerald-200'
  if (/expired|overdue|rejected|strike off|inactive/i.test(status)) return 'bg-rose-50 text-rose-700 ring-rose-200'
  return 'bg-amber-50 text-amber-800 ring-amber-200'
}

function organizationFileUrl(pathname: string, options: { token?: string; view?: boolean } = {}) {
  const params = new URLSearchParams({ pathname })
  if (options.token) params.set('token', options.token)
  if (options.view) params.set('view', '1')
  return `/api/organization-master/files?${params.toString()}`
}

function dateLabel(value: string | Date) {
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? '—' : new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeStyle: 'short' }).format(date)
}

function formErrorMessage(body: { error?: string; details?: { fieldErrors?: Record<string, string[]> } } | null) {
  const fieldMessages = Object.values(body?.details?.fieldErrors ?? {}).flat().filter(Boolean)
  return fieldMessages.length ? fieldMessages.slice(0, 4).join(' ') : body?.error ?? 'Unable to save this record.'
}

function IncomeTaxDocumentWorkspace({ organizationId, records, loading, onSaved, onShowTaxRegister }: { organizationId: string; records: MasterRecord[]; loading: boolean; onSaved: () => Promise<unknown>; onShowTaxRegister: () => void }) {
  const currentYear = new Date().getFullYear()
  const [financialYear, setFinancialYear] = useState(() => `${new Date().getMonth() >= 3 ? currentYear : currentYear - 1}-${String(((new Date().getMonth() >= 3 ? currentYear : currentYear - 1) + 1) % 100).padStart(2, '0')}`)
  const [assessmentYear, setAssessmentYear] = useState('')
  const [taxpayerType, setTaxpayerType] = useState('Company · domestic')
  const [documentType, setDocumentType] = useState('Income tax return')
  const [file, setFile] = useState<File | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [yearFilter, setYearFilter] = useState('All financial years')
  const start = Number(financialYear.slice(0, 4))
  const suggestedAssessmentYear = `${start + 1}–${String((start + 2) % 100).padStart(2, '0')}`
  const yearOptions = Array.from({ length: 16 }, (_, index) => {
    const year = currentYear - index
    return `${year}-${String((year + 1) % 100).padStart(2, '0')}`
  })
  const visibleRecords = records.filter((record) => typeof record.data.filePath === 'string' && (yearFilter === 'All financial years' || record.data.financialYear === yearFilter))
  const groupedYears = [...new Set(visibleRecords.map((record) => String(record.data.financialYear ?? 'Financial year not set')))]

  async function submitDocument(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!file) {
      setError('Choose a document to upload.')
      return
    }
    setBusy(true)
    setError('')
    let uploadedPath = ''
    try {
      const uploadData = new FormData()
      uploadData.set('file', file)
      uploadData.set('organizationId', organizationId)
      uploadData.set('section', 'income-tax')
      const uploadResponse = await fetch('/api/organization-master/files', { method: 'POST', body: uploadData })
      const uploaded = await uploadResponse.json().catch(() => null)
      if (!uploadResponse.ok) throw new Error(uploaded?.error ?? 'Secure upload failed.')
      uploadedPath = uploaded.pathname
      const saveResponse = await fetch('/api/organization-master', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          resource: 'records', organizationId, section: 'income-tax',
          data: { assessmentYear: assessmentYear.trim() || suggestedAssessmentYear, taxpayerType, financialYear, documentType, fileName: uploaded.fileName, filePath: uploaded.pathname, status: 'Draft', notes: '' },
        }),
      })
      const saved = await saveResponse.json().catch(() => null)
      if (!saveResponse.ok) throw new Error(formErrorMessage(saved))
      uploadedPath = ''
      setFile(null)
      const input = event.currentTarget.querySelector<HTMLInputElement>('input[type="file"]')
      if (input) input.value = ''
      await onSaved()
    } catch (caught) {
      if (uploadedPath) void fetch(`/api/organization-master/files?pathname=${encodeURIComponent(uploadedPath)}`, { method: 'DELETE' })
      setError(caught instanceof Error ? caught.message : 'Unable to save this document.')
    } finally {
      setBusy(false)
    }
  }

  return <div className="space-y-6">
    <div className="flex flex-col justify-between gap-3 border-b border-slate-100 pb-5 sm:flex-row sm:items-start"><div><p className="text-[10px] font-bold uppercase tracking-[0.16em] text-primary">Financial-year document register</p><h2 className="mt-1 text-lg font-semibold text-[#102d4b]">Income tax filings &amp; audited accounts</h2><p className="mt-1 max-w-2xl text-xs leading-5 text-slate-500">Upload tax returns, audited balance sheets and supporting workings. Files are stored privately, linked to this organisation in Neon, and available for review and approval.</p></div><div className="flex flex-wrap items-center gap-2"><button type="button" onClick={onShowTaxRegister} className="inline-flex min-h-9 items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:border-cyan-300">Tax profile &amp; filings</button><span className="inline-flex h-fit items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1.5 text-[10px] font-semibold text-emerald-700"><ShieldCheck className="size-3.5" />Private &amp; audited</span></div></div>
    <form onSubmit={submitDocument} className="rounded-2xl border border-slate-200 bg-gradient-to-br from-white to-sky-50/50 p-4 shadow-sm sm:p-5"><div className="mb-4"><h3 className="text-sm font-bold text-[#102d4b]">Add a financial-year document</h3><p className="mt-1 text-[11px] text-slate-500">One document per upload keeps the review trail clear.</p></div><div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
      <label className="flex flex-col gap-1.5 text-[11px] font-semibold text-slate-700">Financial year<select value={financialYear} onChange={(event) => setFinancialYear(event.target.value)} className="h-10 rounded-xl border border-slate-200 bg-white px-3 text-xs">{yearOptions.map((year) => <option key={year} value={year}>{year}</option>)}</select></label>
      <label className="flex flex-col gap-1.5 text-[11px] font-semibold text-slate-700">Assessment year<input value={assessmentYear} onChange={(event) => setAssessmentYear(event.target.value)} placeholder={suggestedAssessmentYear} className="h-10 rounded-xl border border-slate-200 bg-white px-3 text-xs" /></label>
      <label className="flex flex-col gap-1.5 text-[11px] font-semibold text-slate-700">Taxpayer type<select value={taxpayerType} onChange={(event) => setTaxpayerType(event.target.value)} className="h-10 rounded-xl border border-slate-200 bg-white px-3 text-xs"><option>Company · domestic</option><option>Company · foreign</option><option>LLP / firm</option><option>Trust / Section 8</option><option>Other</option></select></label>
      <label className="flex flex-col gap-1.5 text-[11px] font-semibold text-slate-700">Document type<select value={documentType} onChange={(event) => setDocumentType(event.target.value)} className="h-10 rounded-xl border border-slate-200 bg-white px-3 text-xs">{['Income tax return', 'Audited balance sheet', 'Tax audit report', 'Tax computation / workings', 'Other supporting document'].map((type) => <option key={type}>{type}</option>)}</select></label>
      <label className="flex flex-col gap-1.5 text-[11px] font-semibold text-slate-700 md:col-span-2 xl:col-span-3">Document file<input required type="file" accept=".pdf,.doc,.docx,.xls,.xlsx,.csv,.png,.jpg,.jpeg" onChange={(event) => setFile(event.target.files?.[0] ?? null)} className="h-10 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs file:mr-3 file:rounded-lg file:border-0 file:bg-sky-50 file:px-3 file:py-1 file:text-xs file:font-semibold file:text-primary" /><span className="text-[10px] font-normal text-slate-500">PDF, Office, CSV or image · maximum 15 MB · uploaded to private storage.</span></label>
      <div className="flex items-end"><button type="submit" disabled={busy} className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-xl bg-[#102d4b] px-4 text-xs font-semibold text-white shadow-sm transition hover:bg-[#173f66] disabled:opacity-60">{busy ? <LoaderCircle className="size-4 animate-spin" /> : <Upload className="size-4" />}{busy ? 'Uploading & saving…' : 'Upload document'}</button></div>
    </div>{error && <p role="alert" className="mt-4 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">{error}</p>}</form>
    <div className="flex flex-wrap items-center justify-between gap-3"><div><h3 className="text-sm font-bold text-[#102d4b]">Saved documents</h3><p className="mt-1 text-[11px] text-slate-500">Organized by financial year · {visibleRecords.length} document{visibleRecords.length === 1 ? '' : 's'}</p></div><label className="flex items-center gap-2 text-[11px] font-semibold text-slate-600">Filter year<select value={yearFilter} onChange={(event) => setYearFilter(event.target.value)} className="h-9 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium"><option>All financial years</option>{[...new Set(records.map((record) => String(record.data.financialYear ?? '')).filter(Boolean))].sort().reverse().map((year) => <option key={year}>{year}</option>)}</select></label></div>
    {loading ? <LoadingRows /> : visibleRecords.length ? <div className="space-y-5">{groupedYears.map((year) => <section key={year} className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm"><header className="flex items-center justify-between border-b border-slate-100 bg-slate-50/80 px-4 py-3"><div className="flex items-center gap-2"><CalendarClock className="size-4 text-primary" /><h4 className="text-xs font-bold text-[#102d4b]">FY {year}</h4></div><span className="text-[10px] text-slate-400">{visibleRecords.filter((record) => String(record.data.financialYear ?? 'Financial year not set') === year).length} file(s)</span></header><div className="divide-y divide-slate-100">{visibleRecords.filter((record) => String(record.data.financialYear ?? 'Financial year not set') === year).map((record) => { const pathname = String(record.data.filePath ?? ''); const fileName = String(record.data.fileName ?? record.title); return <article key={record.id} className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between"><div className="flex min-w-0 items-start gap-3"><span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-sky-50 text-primary"><FileText className="size-5" /></span><div className="min-w-0"><p className="text-xs font-semibold text-[#173a5b]">{String(record.data.documentType ?? record.title)}</p><p className="mt-1 truncate text-[11px] text-slate-500" title={fileName}>{fileName}</p><p className="mt-1 text-[10px] text-slate-400">Assessment year {String(record.data.assessmentYear ?? '—')} · Added {dateLabel(record.createdAt)}</p></div></div><div className="flex flex-wrap items-center gap-2"><span className={`rounded-full px-2.5 py-1 text-[10px] font-semibold ${record.data.documentApprovals && typeof record.data.documentApprovals === 'object' && (record.data.documentApprovals as Record<string, unknown>)[pathname] ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-800'}`}>{record.data.documentApprovals && typeof record.data.documentApprovals === 'object' && (record.data.documentApprovals as Record<string, unknown>)[pathname] ? 'Approved' : 'Awaiting review'}</span><a target="_blank" rel="noreferrer" href={organizationFileUrl(pathname, { view: true })} className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 px-3 text-[11px] font-semibold text-slate-700 hover:border-cyan-300"><Eye className="size-3.5" />View</a><a href={organizationFileUrl(pathname)} className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 px-3 text-[11px] font-semibold text-slate-700 hover:border-cyan-300"><ArrowDownToLine className="size-3.5" />Download</a><DocumentApprovalControl pathname={pathname} compact /></div></article>})}</div></section>)}</div> : <EmptyRecords title="No tax documents saved" message="Upload the income tax return, audited balance sheet or workings for a financial year. Each file will be linked to this organisation and shown here for review." />}
  </div>
}

export function OrganisationMaster({ onAction }: { onAction: (message: string) => void }) {
  const [tab, setTab] = useState('profile')
  const [organizationSearch, setOrganizationSearch] = useState('')
  const [recordSearch, setRecordSearch] = useState('')
  const [selectedId, setSelectedId] = useState('')
  const [editor, setEditor] = useState<EditorState>(null)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [companyValues, setCompanyValues] = useState<Record<string, string>>(() => blankValues(organizationCompanyFields))
  const [recordValues, setRecordValues] = useState<Record<string, string>>({})
  const [bankingAttachments, setBankingAttachments] = useState<BankingAttachment[]>([])
  const [directorAttachments, setDirectorAttachments] = useState<DirectorAttachment[]>([])
  const [documentPreview, setDocumentPreview] = useState<DocumentPreview>(null)
  const [saveError, setSaveError] = useState('')
  const [saving, setSaving] = useState(false)
  const [deletingId, setDeletingId] = useState('')
  const [uploadingFile, setUploadingFile] = useState(false)
  const [profileUploadTarget, setProfileUploadTarget] = useState<'pan' | 'tan' | null>(null)
  const [persistedFilePath, setPersistedFilePath] = useState('')
  const pendingUploadPath = useRef<string | null>(null)
  const pendingBankUploadPaths = useRef<string[]>([])

  const { data: groupResponse, mutate: refreshGroups } = useSWR<GroupCompaniesResponse>('/api/group-companies', fetcher)
  const groupCompanies = groupResponse?.companies ?? []
  const [groupFy, setGroupFy] = useState(() => {
    const now = new Date()
    const start = now.getMonth() >= 3 ? now.getFullYear() : now.getFullYear() - 1
    return `${start}-${String((start + 1) % 100).padStart(2, '0')}`
  })
  const [groupManageOpen, setGroupManageOpen] = useState(false)
  const [groupEditingId, setGroupEditingId] = useState<string | null>(null)
  const [groupForm, setGroupForm] = useState(blankGroupForm)
  const [groupSaving, setGroupSaving] = useState(false)
  const [groupError, setGroupError] = useState('')
  const [activeGroupId, setActiveGroupId] = useState('')
  const [importDialog, setImportDialog] = useState<'groups' | 'companies' | null>(null)

  // Business groups (Company groups): Step 1 shows them; Step 2 picks the group first, then its company.
  const { data: businessGroups, mutate: refreshBusinessGroups } = useSWR<BusinessGroupsResponse>('/api/business-groups', fetcher)
  const [pickedGroup, setPickedGroup] = useState<string | null>(null)
  const businessGroupId = pickedGroup ?? businessGroups?.active ?? ''
  const [showGroupCompanyRecords, setShowGroupCompanyRecords] = useState(false)
  function chooseBusinessGroup(id: string) {
    setPickedGroup(id)
    setSelectedId('')
    // The whole portal follows the group chosen here (header selector, add and import).
    setActiveGroup(id || null, { announce: true })
  }
  const companyKey = `/api/organization-master?resource=companies&q=${encodeURIComponent(organizationSearch)}&g=${encodeURIComponent(businessGroupId)}`
  const { data: companyResponse, error: companyError, isLoading: companiesLoading, mutate: refreshCompanies } = useSWR<CompanyResponse>(companyKey, fetcher)
  const allCompanies = companyResponse?.companies ?? []
  const companies = businessGroupId ? allCompanies.filter((company) => company.businessGroupId === businessGroupId) : allCompanies
  const businessGroup = businessGroups?.groups.find((group) => group.id === businessGroupId) ?? null
  const activeCompany = companies.find((company) => company.id === selectedId) ?? companies[0]
  // One selector picks the company; its group company is derived from the database link
  // (group_company_master → child company) instead of a second, independent selector.
  const activeGroupCompany = useMemo(() => groupCompanies.find((group) => group.id === activeCompany?.groupCompanyId) ?? null, [groupCompanies, activeCompany?.groupCompanyId])
  const toolbarRelationship = useMemo(() => ({ groupCompanyCode: activeGroupCompany?.groupCode ?? activeGroupCompany?.companyId ?? '', companyCode: String(activeCompany?.companyCode ?? ''), companyName: String(activeCompany?.legalName ?? '') }), [activeGroupCompany?.groupCode, activeGroupCompany?.companyId, activeCompany?.companyCode, activeCompany?.legalName])
  const isAuditTab = tab === 'audit-trail'
  const section = organizationSections.find((item) => item.key === tab)
  const recordsKey = useMemo(() => {
    if (!activeCompany) return null
    const resource = isAuditTab ? 'audit' : 'records'
    const sectionKey = tab === 'profile' ? 'additional-documents' : tab
    return `/api/organization-master?resource=${resource}&organizationId=${encodeURIComponent(activeCompany.id)}&section=${encodeURIComponent(isAuditTab ? 'all' : sectionKey)}&q=${encodeURIComponent(tab === 'profile' ? '' : recordSearch)}`
  }, [activeCompany?.id, isAuditTab, recordSearch, tab])
  const { data: recordResponse, error: recordError, isLoading: recordsLoading, mutate: refreshRecords } = useSWR<RecordsResponse | AuditResponse>(recordsKey, fetcher)
  const records = !isAuditTab && recordResponse && 'records' in recordResponse ? recordResponse.records : []
  const auditEvents = isAuditTab && recordResponse && 'events' in recordResponse ? recordResponse.events : []

  const profileFields = useMemo(() => new Map(organizationCompanyFields.map((field) => [field.key, field])), [])

  function startCompanyEdit(company?: Company, presetGroup?: GroupCompany | null) {
    if (uploadingFile) return
    // Group-first flow: a group company must exist before any organisation can be created.
    if (!company && !groupCompanies.length) {
      onAction('Register the group company first — every organisation is created under a group company.')
      setGroupEditingId(null)
      setGroupForm(blankGroupForm)
      setGroupError('')
      setGroupManageOpen(true)
      return
    }
    closeEditor()
    if (!company) setTab('profile')
    setEditingId(company?.id ?? null)
    if (company) {
      setCompanyValues({ ...valuesFor(organizationCompanyFields, company), groupCompanyId: company.groupCompanyId ?? '' })
    } else {
      const preset = presetGroup ?? groupCompanies.find((group) => group.id === activeGroupId) ?? null
      setCompanyValues({ ...blankValues(organizationCompanyFields), country: 'India', accountingCurrency: 'INR', status: 'Active', recordStatus: 'Draft', groupCompanyId: preset?.id ?? '' })
    }
    setEditor('company')
    setSaveError('')
  }

  function startRecordEdit(record?: MasterRecord) {
    if (!section || uploadingFile) return
    closeEditor()
    setEditingId(record?.id ?? null)
    setRecordValues(valuesFor(section.fields, record?.data))
    setPersistedFilePath(typeof record?.data.filePath === 'string' ? record.data.filePath : '')
    const isBanking = section.key === 'banking'
    const inferredCategory = record?.data.recordCategory ?? (['Term loan', 'Cash credit (CC)', 'Overdraft (OD)', 'Working capital loan', 'Vehicle loan', 'Equipment finance'].includes(String(record?.data.accountType ?? '')) ? 'Loan facility' : 'Bank account')
    setRecordValues((current) => ({ ...current, ...(isBanking ? { recordCategory: String(inferredCategory) } : {}) }))
    setBankingAttachments(Array.isArray(record?.data.attachments) ? record.data.attachments.map((item, index) => { const attachment = item as Record<string, unknown>; return { id: `${record.id}-attachment-${index}`, title: String(attachment.title ?? ''), category: String(attachment.category ?? 'Other'), fileName: String(attachment.fileName ?? ''), filePath: String(attachment.filePath ?? ''), companyId: String(attachment.companyId ?? activeCompany?.id ?? ''), financialYear: String(attachment.financialYear ?? ''), manualFinancialYear: String(attachment.financialYear ?? ''), financialYearManual: Boolean(attachment.financialYear && !financialYearOptions.includes(String(attachment.financialYear))), statementDate: String(attachment.statementDate ?? ''), uploadedAt: String(attachment.uploadedAt ?? ''), isSaved: true } }) : [])
    setDirectorAttachments(section.key === 'people' && Array.isArray(record?.data.attachments) ? record.data.attachments.map((item, index) => { const attachment = item as Record<string, unknown>; return { id: `${record.id}-evidence-${index}`, title: String(attachment.title ?? ''), category: attachment.category as DirectorAttachment['category'], fileName: String(attachment.fileName ?? ''), filePath: String(attachment.filePath ?? ''), companyId: String(attachment.companyId ?? activeCompany?.id ?? ''), uploadedAt: String(attachment.uploadedAt ?? ''), isSaved: true } }) : [])
    setEditor('record')
    setSaveError('')
  }

  function closeEditor(preserveUpload = false) {
    const pendingPath = pendingUploadPath.current
    pendingUploadPath.current = null
    if (pendingPath && !preserveUpload) {
      void fetch(`/api/organization-master/files?pathname=${encodeURIComponent(pendingPath)}`, { method: 'DELETE' })
    }
    const pendingBankPaths = pendingBankUploadPaths.current
    pendingBankUploadPaths.current = []
    if (!preserveUpload) pendingBankPaths.forEach((path) => void fetch(`/api/organization-master/files?pathname=${encodeURIComponent(path)}`, { method: 'DELETE' }))
    setEditor(null)
    setEditingId(null)
    setBankingAttachments([])
    setDirectorAttachments([])
    setPersistedFilePath('')
    setSaveError('')
  }

  function selectOrganizationTab(nextTab: string) {
    closeEditor()
    setTab(nextTab)
    setRecordSearch('')
    setSaveError('')
    if (nextTab === 'income-tax') {
      const taxSection = organizationSections.find((item) => item.key === 'income-tax')
      if (taxSection) {
        setEditingId(null)
        setRecordValues(valuesFor(taxSection.fields))
        setEditor('record')
      }
    }
  }

  async function refreshAll() {
    await Promise.all([refreshCompanies(), refreshBusinessGroups(), ...(recordsKey ? [refreshRecords()] : [])])
    onAction('Organization master refreshed from the database.')
  }

  async function saveCompany(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!companyValues.groupCompanyId) {
      setSaveError('Select the group company this organisation belongs to. Register the group company first if it is not listed.')
      return
    }
    setSaving(true)
    setSaveError('')
    const response = await fetch('/api/organization-master', {
      method: editingId ? 'PATCH' : 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ resource: 'companies', ...(editingId ? { id: editingId } : { businessGroupId: businessGroupId || null }), data: companyValues }),
    })
    const body = await response.json().catch(() => null)
    setSaving(false)
    if (!response.ok) {
      setSaveError(formErrorMessage(body))
      return
    }
    const savedCompany = body.company as Company
    setSelectedId(savedCompany.id)
    closeEditor()
    await Promise.all([refreshCompanies(), refreshBusinessGroups()])
    onAction(`${savedCompany.legalName} ${editingId ? 'updated' : 'created'} successfully.`)
  }

  async function saveRecord(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!section || !activeCompany) return
    if (section.fields.some((field) => field.key === 'filePath' && field.required) && (!recordValues.filePath || !recordValues.fileName)) {
      setSaveError('Upload the required private attachment before saving this document record.')
      return
    }
    if (section.key === 'banking' && bankingAttachments.some((attachment) => {
      const year = attachment.financialYearManual ? attachment.manualFinancialYear.trim() : attachment.financialYear
      return attachment.filePath && (!attachment.title.trim() || attachment.category === 'Bank statement' && !/^\d{4}-\d{2}$/.test(year))
    })) {
      setSaveError('Add a title and a valid financial year (YYYY-YY) for each uploaded bank statement before saving.')
      return
    }
    setSaving(true)
    setSaveError('')
    const response = await fetch('/api/organization-master', {
      method: editingId ? 'PATCH' : 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ resource: 'records', organizationId: activeCompany.id, section: section.key, ...(editingId ? { id: editingId } : {}), data: { ...recordValues, ...buildGroupStamp(section.key, recordValues.financialYear), ...(section.key === 'banking' ? { attachments: bankingAttachments.filter((attachment) => attachment.filePath).map(({ title, category, fileName, filePath, companyId, financialYear, manualFinancialYear, financialYearManual, statementDate, uploadedAt }) => ({ title, category, fileName, filePath, companyId: companyId || activeCompany?.id, financialYear: (financialYearManual ? manualFinancialYear.trim() : financialYear) || undefined, statementDate: statementDate || undefined, uploadedAt: uploadedAt || undefined })) } : {}), ...(section.key === 'people' ? { attachments: directorAttachments.filter((attachment) => attachment.filePath).map(({ title, category, fileName, filePath, companyId, uploadedAt }) => ({ title, category, fileName, filePath, companyId: companyId || activeCompany?.id, uploadedAt: uploadedAt || undefined })) } : {}) } }),
    })
    const body = await response.json().catch(() => null)
    setSaving(false)
    if (!response.ok) {
      setSaveError(formErrorMessage(body))
      return
    }
    const wasEditing = Boolean(editingId)
    if (section.key === 'income-tax') {
      setEditingId(null)
      setRecordValues(valuesFor(section.fields))
      setPersistedFilePath('')
      setSaveError('')
    } else {
      closeEditor(true)
    }
    await refreshRecords()
    onAction(`${section.label} record ${wasEditing ? 'updated' : 'saved'} successfully.`)
  }

  async function uploadPrivateFile(file: File) {
    if (!section || !activeCompany) return
    setUploadingFile(true)
    setSaveError('')
    const formData = new FormData()
    formData.set('file', file)
    formData.set('organizationId', activeCompany.id)
    formData.set('section', section.key)
    try {
      const response = await fetch('/api/organization-master/files', { method: 'POST', body: formData })
      const body = await response.json().catch(() => null)
      if (!response.ok) {
        setSaveError(body?.error ?? 'Document upload failed. Please retry.')
        return
      }
      const previousPendingPath = pendingUploadPath.current
      pendingUploadPath.current = body.pathname
      setRecordValues((current) => ({ ...current, filePath: body.pathname, fileName: body.fileName }))
      if (previousPendingPath && previousPendingPath !== body.pathname) {
        void fetch(`/api/organization-master/files?pathname=${encodeURIComponent(previousPendingPath)}`, { method: 'DELETE' })
      }
      onAction(`${body.fileName} uploaded to private storage. Save the record to link it.`)
    } catch {
      setSaveError('Document upload failed. Check your connection and retry.')
    } finally {
      setUploadingFile(false)
    }
  }

  async function uploadBankingAttachment(id: string, file: File) {
    if (!activeCompany) return
    setUploadingFile(true)
    setSaveError('')
    const formData = new FormData()
    formData.set('file', file)
    formData.set('organizationId', activeCompany.id)
    formData.set('section', 'banking')
    try {
      const response = await fetch('/api/organization-master/files', { method: 'POST', body: formData })
      const body = await response.json().catch(() => null)
      if (!response.ok) throw new Error(body?.error ?? 'Document upload failed. Please retry.')
      pendingBankUploadPaths.current.push(body.pathname)
      setBankingAttachments((current) => current.map((attachment) => attachment.id === id ? { ...attachment, title: attachment.title || body.fileName.replace(/\.[^.]+$/, ''), fileName: body.fileName, filePath: body.pathname, companyId: body.organizationId, uploadedAt: body.uploadedAt, isSaved: false } : attachment))
      onAction(`${body.fileName} uploaded privately. Save the bank or loan record to attach it.`)
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : 'Document upload failed. Check your connection and retry.')
    } finally {
      setUploadingFile(false)
    }
  }

  function removeBankingAttachment(id: string) {
    const attachment = bankingAttachments.find((item) => item.id === id)
    if (attachment && pendingBankUploadPaths.current.includes(attachment.filePath)) {
      pendingBankUploadPaths.current = pendingBankUploadPaths.current.filter((path) => path !== attachment.filePath)
      void fetch(`/api/organization-master/files?pathname=${encodeURIComponent(attachment.filePath)}`, { method: 'DELETE' })
    }
    setBankingAttachments((current) => current.filter((item) => item.id !== id))
  }

  async function uploadDirectorEvidence(category: DirectorAttachmentCategory, file: File) {
    if (!activeCompany) return
    setUploadingFile(true)
    setSaveError('')
    const formData = new FormData()
    formData.set('file', file)
    formData.set('organizationId', activeCompany.id)
    formData.set('section', 'people')
    try {
      const response = await fetch('/api/organization-master/files', { method: 'POST', body: formData })
      const body = await response.json().catch(() => null)
      if (!response.ok) throw new Error(body?.error ?? 'Document upload failed. Please retry.')
      pendingBankUploadPaths.current.push(body.pathname)
      setDirectorAttachments((current) => [...current.filter((item) => item.category !== category), { id: crypto.randomUUID(), title: category, category, fileName: body.fileName, filePath: body.pathname, companyId: body.organizationId, uploadedAt: body.uploadedAt, viewToken: body.viewToken, isSaved: false }])
      onAction(`${body.fileName} uploaded privately. Save the director record to attach it.`)
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : 'Document upload failed. Check your connection and retry.')
    } finally {
      setUploadingFile(false)
    }
  }

  async function uploadProfileDocument(kind: 'pan' | 'tan', file: File) {
    if (!activeCompany) return
    setProfileUploadTarget(kind)
    setSaveError('')
    const formData = new FormData()
    formData.set('file', file)
    formData.set('organizationId', activeCompany.id)
    formData.set('section', 'additional-documents')
    let uploadedPath = ''
    try {
      const uploadResponse = await fetch('/api/organization-master/files', { method: 'POST', body: formData })
      const uploaded = await uploadResponse.json().catch(() => null)
      if (!uploadResponse.ok) throw new Error(uploaded?.error ?? 'Document upload failed. Please retry.')
      uploadedPath = uploaded.pathname
      const documentTitle = kind === 'pan' ? 'PAN Card' : 'TAN Copy'
      const existingDocument = records.find((record) => record.title === documentTitle)
      const saveResponse = await fetch('/api/organization-master', {
        method: existingDocument ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          resource: 'records',
          organizationId: activeCompany.id,
          section: 'additional-documents',
          ...(existingDocument ? { id: existingDocument.id } : {}),
          data: { ...buildGroupStamp(), documentTitle, relatedTo: 'Company profile', fileName: uploaded.fileName, filePath: uploaded.pathname, notes: `Company profile · ${kind.toUpperCase()} document` },
        }),
      })
      const saved = await saveResponse.json().catch(() => null)
      if (!saveResponse.ok) throw new Error(formErrorMessage(saved))
      uploadedPath = ''
      await refreshRecords()
      onAction(`${documentTitle} uploaded and saved to the company profile.`)
    } catch (error) {
      if (uploadedPath) void fetch(`/api/organization-master/files?pathname=${encodeURIComponent(uploadedPath)}`, { method: 'DELETE' })
      setSaveError(error instanceof Error ? error.message : 'Unable to save this document.')
    } finally {
      setProfileUploadTarget(null)
    }
  }

  async function deleteRecord(record: MasterRecord) {
    if (!activeCompany || !section || !window.confirm(`Remove “${record.title}” from ${section.label}? This action will be recorded in the audit trail.`)) return
    setDeletingId(record.id)
    const params = new URLSearchParams({ resource: 'records', id: record.id, organizationId: activeCompany.id, section: section.key })
    const response = await fetch(`/api/organization-master?${params}`, { method: 'DELETE' })
    const body = await response.json().catch(() => null)
    setDeletingId('')
    if (!response.ok) {
      onAction(body?.error ?? 'Unable to remove this record.')
      return
    }
    await refreshRecords()
    onAction(`${record.title} removed. The change was recorded in the audit trail.`)
  }

  function buildGroupStamp(sectionKey?: string, existingFinancialYear?: string) {
    const ownFy = existingFinancialYear && existingFinancialYear.trim() ? existingFinancialYear.trim() : ''
    // income-tax ties financialYear to its uploaded document, so never force the global FY there.
    const fy = ownFy || (sectionKey === 'income-tax' ? '' : groupFy)
    const stamp: Record<string, string> = {}
    if (activeGroupCompany) {
      stamp.groupCompanyId = activeGroupCompany.id
      stamp.groupCompanyCode = activeGroupCompany.groupCode ?? activeGroupCompany.companyId
      stamp.groupCompanyName = activeGroupCompany.companyName
    }
    if (activeCompany) {
      stamp.companyCode = String(activeCompany.companyCode ?? '')
      stamp.companyName = String(activeCompany.legalName ?? '')
    }
    if (fy) stamp.financialYear = fy
    return stamp
  }

  async function saveGroupCompany(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const wasEditing = Boolean(groupEditingId)
    setGroupSaving(true)
    setGroupError('')
    try {
      const response = await fetch('/api/group-companies', {
        method: wasEditing ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(wasEditing ? { id: groupEditingId, ...groupForm } : groupForm),
      })
      const body = await response.json().catch(() => null)
      if (!response.ok) throw new Error(formErrorMessage(body))
      await refreshGroups()
      const saved = body.company as GroupCompany
      setGroupEditingId(null)
      setGroupForm(blankGroupForm)
      if (!wasEditing) setActiveGroupId(saved.id)
      onAction(`${saved.companyName} saved to the group master · Group Code ${saved.groupCode ?? saved.companyId}.`)
    } catch (error) {
      setGroupError(error instanceof Error ? error.message : 'Unable to save this group company.')
    } finally {
      setGroupSaving(false)
    }
  }

  async function deleteGroupCompany(company: GroupCompany) {
    if (!window.confirm(`Remove ${company.companyName} (${company.companyId}) from the group master?`)) return
    const response = await fetch(`/api/group-companies?id=${encodeURIComponent(company.id)}`, { method: 'DELETE' })
    const body = await response.json().catch(() => null)
    if (!response.ok) {
      onAction(body?.error ?? 'Unable to remove this group company.')
      return
    }
    setActiveGroupId((current) => (current === company.id ? '' : current))
    await Promise.all([refreshGroups(), refreshCompanies()])
    onAction(`${company.companyName} removed from the group master. Linked organisations were unlinked.`)
  }

  const activeTab = organizationTabs.find((item) => item.key === tab) ?? organizationTabs[0]
  const formGroupCompany = useMemo(() => groupCompanies.find((group) => group.id === companyValues.groupCompanyId) ?? null, [groupCompanies, companyValues.groupCompanyId])
  const activeModule = organizationMasterModules.find((module) => module.sections.some((key) => key === tab)) ?? organizationMasterModules[0]
  const moduleSections = activeModule.sections
  const ActiveIcon = sectionIcons[tab] ?? Building2
  const profileRecords: ImportRecord[] = activeCompany ? [{ id: activeCompany.id, title: String(activeCompany.legalName ?? ''), status: String(activeCompany.status ?? 'Active'), data: Object.fromEntries(organizationCompanyFields.map((field) => [field.key, activeCompany[field.key] ?? ''])), createdAt: activeCompany.createdAt, updatedAt: activeCompany.updatedAt }] : []
  const auditFields: MasterField[] = [
    { key: 'action', label: 'Action', type: 'text' },
    { key: 'section', label: 'Section', type: 'text' },
    { key: 'summary', label: 'Summary', type: 'text' },
    { key: 'actorEmail', label: 'Actor', type: 'text' },
    { key: 'createdAt', label: 'When', type: 'text' },
  ]
  const auditRecords: ImportRecord[] = auditEvents.map((event) => ({ id: event.id, title: event.action, status: event.action, data: { action: event.action, section: organizationTabs.find((item) => item.key === event.sectionKey)?.label ?? event.sectionKey, summary: event.summary, actorEmail: event.actorEmail, createdAt: event.createdAt }, createdAt: event.createdAt, updatedAt: event.createdAt }))

  return <main className="mx-auto w-full max-w-[1500px] px-4 py-6 sm:px-7 lg:px-9">
    <header className="mb-6 flex flex-col justify-between gap-4 border-b border-slate-200 pb-5 xl:flex-row xl:items-end">
      <div>
        <div className="mb-2 flex items-center gap-2 text-[10px] font-semibold uppercase tracking-[0.16em] text-muted-foreground"><span className="size-1.5 rounded-full bg-emerald-500" />Entity management <span className="text-slate-300">/</span> governed records</div>
        <h1 className="text-2xl font-semibold tracking-tight text-foreground sm:text-[28px]">Organisation master</h1>
        <p className="mt-1 max-w-3xl text-[13px] leading-5 text-muted-foreground">The governed source of truth for legal identity, registrations, people, finance, compliance and documents.</p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={refreshAll} className="inline-flex h-10 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-600 shadow-sm transition hover:border-cyan-200 hover:text-primary" aria-label="Refresh organization master data"><RefreshCw className="size-4" />Refresh</button>
        <button type="button" onClick={() => startCompanyEdit()} disabled={uploadingFile} className="inline-flex h-10 items-center gap-2 rounded-xl bg-primary px-4 text-xs font-semibold text-white shadow-sm transition hover:bg-cyan-700"><Plus className="size-4" />Add organisation</button>
      </div>
    </header>

    <section className="mb-5 grid gap-3 sm:grid-cols-3" aria-label="Organization master overview">
      <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm"><div className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-wider text-slate-400"><Building2 className="size-3.5 text-primary" />Organisations</div><p className="mt-2 text-2xl font-semibold tracking-tight text-[#102d4b]">{companiesLoading ? '—' : companies.length}</p><p className="mt-1 text-[11px] text-slate-500">In your secured workspace</p></div>
      <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm"><div className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-wider text-slate-400"><ActiveIcon className="size-3.5 text-primary" />Current tab records</div><p className="mt-2 text-2xl font-semibold tracking-tight text-[#102d4b]">{tab === 'profile' ? (activeCompany ? '1' : '0') : recordsLoading ? '—' : isAuditTab ? auditEvents.length : records.length}</p><p className="mt-1 text-[11px] text-slate-500">{activeModule.label} · refreshed from Neon</p></div>
      <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm"><div className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-wider text-slate-400"><ShieldCheck className="size-3.5 text-emerald-600" />Record integrity</div><p className="mt-2 text-sm font-semibold text-[#102d4b]">{activeCompany?.recordStatus ?? 'No organisation selected'}</p><p className="mt-1 text-[11px] text-slate-500">Changes are scoped to your account and audited.</p></div>
    </section>

    <section className="mb-4 rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm sm:p-5" aria-label="Group company master">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
        <div className="min-w-0">
          <p className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-[0.14em] text-primary"><Layers className="size-3.5" />Step 1 · Groups</p>
          <h2 className="mt-1 text-sm font-semibold text-[#102d4b]">Choose the group</h2>
          <p className="mt-1 max-w-3xl text-[11px] leading-5 text-slate-500">Pick a group: Step 2 then lists only its companies, and new or imported companies join it. Create, rename and fill groups (Excel upload, move companies) in <a href="/?view=Company%20groups" className="font-semibold text-primary underline">Company groups</a>.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Can surface="Organisation records" action="import"><button type="button" onClick={() => setImportDialog('groups')} className="inline-flex h-10 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-600 shadow-sm transition hover:border-cyan-200 hover:text-primary"><Upload className="size-4" />Import group companies</button></Can>
          <button type="button" onClick={() => { setGroupEditingId(null); setGroupForm(blankGroupForm); setGroupError(''); setGroupManageOpen(true) }} className="inline-flex h-10 items-center gap-2 rounded-xl bg-primary px-4 text-xs font-semibold text-white shadow-sm transition hover:bg-cyan-700"><Plus className="size-4" />Register group company</button>
        </div>
      </div>
      {businessGroups?.groups.length ? <div className="mt-4 grid gap-3 md:grid-cols-2 xl:grid-cols-4" role="list" aria-label="Groups">
        {[{ id: '', code: 'ALL', name: 'All groups', description: 'Every company of the organisation', companies: businessGroups.total }, ...businessGroups.groups].map((group) => {
          const selected = businessGroupId === group.id
          return <button key={group.id || 'all'} type="button" role="listitem" data-business-group={group.name} onClick={() => chooseBusinessGroup(group.id)} aria-pressed={selected} className={`flex flex-col rounded-xl border p-4 text-left transition ${selected ? 'border-cyan-400 bg-cyan-50/50 ring-2 ring-cyan-500/20' : 'border-slate-200 bg-white hover:border-cyan-200'}`}>
            <span className="inline-flex w-fit items-center gap-1.5 rounded-md bg-[#102d4b] px-2 py-1 font-mono text-[10px] font-bold tracking-wide text-white">{group.code}</span>
            <span className="mt-2 truncate text-sm font-semibold text-[#102d4b]" title={group.name}>{group.name}</span>
            {group.description && <span className="mt-0.5 truncate text-[11px] text-slate-500">{group.description}</span>}
            <span className="mt-2 text-[11px] font-semibold text-primary">{group.companies} compan{group.companies === 1 ? 'y' : 'ies'}{selected ? ' · selected' : ''}</span>
          </button>
        })}
      </div> : <p className="mt-4 rounded-xl border border-dashed border-slate-300 bg-slate-50/60 p-4 text-[11px] text-slate-500">No group yet. Create one in <a href="/?view=Company%20groups" className="font-semibold text-primary underline">Company groups</a>.</p>}
      <button type="button" onClick={() => setShowGroupCompanyRecords((open) => !open)} aria-expanded={showGroupCompanyRecords} className="mt-4 inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-500 hover:text-primary"><ChevronDown className={`size-3.5 transition ${showGroupCompanyRecords ? 'rotate-180' : ''}`} />{showGroupCompanyRecords ? 'Hide' : 'Show'} group company records ({groupCompanies.length}) · GC-codes used when adding a company</button>
      {showGroupCompanyRecords && <>
      {groupCompanies.length ? <div className="mt-4 grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {groupCompanies.map((group) => {
          const selected = activeGroupId === group.id
          return <article key={group.id} className={`flex flex-col rounded-xl border p-4 transition ${selected ? 'border-cyan-400 bg-cyan-50/50 ring-2 ring-cyan-500/20' : 'border-slate-200 bg-white hover:border-cyan-200'}`}>
            <button type="button" onClick={() => setActiveGroupId(selected ? '' : group.id)} aria-pressed={selected} className="w-full text-left">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 rounded-md bg-[#102d4b] px-2 py-1 font-mono text-[10px] font-bold tracking-wide text-white">{group.groupCode ?? 'Code pending'}</span>
                <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ring-1 ${statusStyle(group.status)}`}>{group.status}</span>
              </div>
              <p className="mt-2 truncate text-sm font-semibold text-[#102d4b]" title={group.companyName}>{group.companyName}</p>
              <p className="mt-0.5 truncate text-[11px] text-slate-500" title={[group.groupName, group.parentCompanyName].filter(Boolean).join(' · ')}>{[group.groupName && `Group: ${group.groupName}`, group.parentCompanyName && `Parent: ${group.parentCompanyName}`].filter(Boolean).join(' · ') || 'Group company'}</p>
              <p className="mt-1 text-[10px] text-slate-400">ID {group.companyId}{group.pan ? ` · PAN ${group.pan}` : ''}{group.city ? ` · ${group.city}` : ''}</p>
              <p className="mt-2 text-[11px] font-semibold text-primary">{group.linkedOrganizations ? `${group.linkedOrganizations} linked compan${group.linkedOrganizations === 1 ? 'y' : 'ies'}` : 'No companies linked yet'}</p>
            </button>
            <div className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-slate-100 pt-3">
              <button type="button" onClick={() => startCompanyEdit(undefined, group)} className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-primary px-2.5 text-[11px] font-semibold text-white transition hover:bg-cyan-700"><Plus className="size-3.5" />Add company</button>
              <Can surface="Organisation records" action="import"><button type="button" onClick={() => { setActiveGroupId(group.id); setImportDialog('companies') }} className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 text-[11px] font-semibold text-slate-600 transition hover:border-cyan-200 hover:text-primary"><Upload className="size-3.5" />Import</button></Can>
              <button type="button" onClick={() => { setGroupEditingId(group.id); setGroupForm({ companyName: group.companyName, groupName: group.groupName ?? '', parentCompanyName: group.parentCompanyName ?? '', entityType: group.entityType ?? '', pan: group.pan ?? '', gstin: group.gstin ?? '', registeredAddress: group.registeredAddress ?? '', city: group.city ?? '', state: group.state ?? '', pinCode: group.pinCode ?? '', country: group.country ?? 'India', contactPerson: group.contactPerson ?? '', contactNumber: group.contactNumber ?? '', email: group.email ?? '', website: group.website ?? '', groupStructureType: group.groupStructureType ?? '', incorporationDetails: group.incorporationDetails ?? '', remarks: group.remarks ?? '', status: group.status }); setGroupError(''); setGroupManageOpen(true) }} aria-label={`Edit ${group.companyName}`} className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 text-[11px] font-semibold text-slate-600 transition hover:border-cyan-200 hover:text-primary"><Pencil className="size-3.5" />Edit</button>
              <Can surface="Organisation records" action="delete"><button type="button" onClick={() => deleteGroupCompany(group)} aria-label={`Delete ${group.companyName}`} className="ml-auto inline-flex h-8 items-center rounded-lg px-2 text-rose-600 transition hover:bg-rose-50"><Trash2 className="size-3.5" /></button></Can>
            </div>
          </article>
        })}
      </div> : <div className="mt-4 flex flex-col items-start gap-3 rounded-xl border border-dashed border-slate-300 bg-slate-50/60 p-5 sm:flex-row sm:items-center sm:justify-between">
        <div><p className="text-xs font-semibold text-[#102d4b]">No group company registered yet</p><p className="mt-1 max-w-xl text-[11px] leading-5 text-slate-500">Create the group company to receive its auto-generated Group Code, then add client organisations under it.</p></div>
        <button type="button" onClick={() => { setGroupEditingId(null); setGroupForm(blankGroupForm); setGroupError(''); setGroupManageOpen(true) }} className="inline-flex h-10 items-center gap-2 rounded-xl bg-primary px-4 text-xs font-semibold text-white shadow-sm transition hover:bg-cyan-700"><Plus className="size-4" />Register group company</button>
      </div>}
      </>}
    </section>

    <section className="mb-4 rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm sm:p-5">
      <div className="flex flex-col gap-3">
        <div className="min-w-0 flex-1">
          <label htmlFor="organization-select" className="mb-1.5 block text-[10px] font-bold uppercase tracking-[0.14em] text-slate-500">Step 2 · Group, then company — every tab record saves against the selected company</label>
          <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-[minmax(200px,1fr)_minmax(280px,1.6fr)_minmax(180px,1fr)_150px]">
            <label className="relative block min-w-0"><span className="sr-only">Group</span><Layers className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" /><select id="business-group-select" aria-label="Group" value={businessGroupId} onChange={(event) => { closeEditor(); chooseBusinessGroup(event.target.value) }} disabled={uploadingFile} className="h-11 w-full appearance-none rounded-xl border border-slate-200 bg-slate-50 pl-10 pr-9 text-sm font-semibold text-[#102d4b] outline-none focus:border-cyan-500 focus:ring-4 focus:ring-cyan-500/10"><option value="">All groups ({businessGroups?.total ?? allCompanies.length})</option>{businessGroups?.groups.map((group) => <option key={group.id} value={group.id}>{group.name} ({group.companies})</option>)}</select><ChevronDown className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" /></label>
            <div className="relative min-w-0 flex-1"><Building2 className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" /><select id="organization-select" value={activeCompany?.id ?? ''} onChange={(event) => { closeEditor(); setSelectedId(event.target.value); setRecordSearch('') }} disabled={!companies.length || uploadingFile} className="h-11 w-full appearance-none rounded-xl border border-slate-200 bg-slate-50 pl-10 pr-10 text-sm font-semibold text-[#102d4b] outline-none focus:border-cyan-500 focus:ring-4 focus:ring-cyan-500/10"><option value="">{companiesLoading ? 'Loading organisations…' : businessGroup ? `No company in ${businessGroup.name} yet` : 'No organisation yet'}</option>{companies.map((company) => <option key={company.id} value={company.id}>{company.legalName} · {company.companyCode}</option>)}</select><ChevronDown className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" /></div>
            <label className="relative block min-w-0"><span className="sr-only">Search organisations</span><Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" /><input value={organizationSearch} onChange={(event) => setOrganizationSearch(event.target.value)} placeholder="Search organisations…" className="h-11 w-full rounded-xl border border-slate-200 bg-white pl-10 pr-3 text-sm outline-none focus:border-cyan-500 focus:ring-4 focus:ring-cyan-500/10" /></label>
            <label className="block min-w-0"><span className="sr-only">Financial year stamped on records</span><select id="group-fy-select" value={groupFy} onChange={(event) => setGroupFy(event.target.value)} className="h-11 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm font-semibold text-[#102d4b] outline-none focus:border-cyan-500 focus:ring-4 focus:ring-cyan-500/10">{financialYearOptions.map((year) => <option key={year} value={year}>FY {year}</option>)}</select></label>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {activeCompany && <><span className="rounded-lg bg-slate-50 px-3 py-2 text-[11px] font-semibold text-slate-600">{activeCompany.companyCode}</span><span className={`rounded-full px-2.5 py-1 text-[10px] font-semibold ring-1 ${statusStyle(activeCompany.status ?? 'Active')}`}>{activeCompany.status ?? 'Active'}</span></>}
          <Can surface="Organisation records" action="import"><button type="button" onClick={() => setImportDialog('companies')} className="inline-flex h-11 items-center gap-2 rounded-xl border border-cyan-200 bg-cyan-50 px-4 text-xs font-semibold text-primary shadow-sm transition hover:bg-cyan-100"><Upload className="size-4" />Import companies</button></Can>
        </div>
      </div>
      {activeCompany ? <p className="mt-3 text-[11px] text-slate-500">Every record you save on any tab stores <span className="font-semibold text-[#102d4b]">{activeCompany.legalName} ({activeCompany.companyCode})</span>{businessGroup ? <> in group <span className="font-semibold text-[#102d4b]">{businessGroup.name} ({businessGroup.code})</span></> : null}{activeGroupCompany ? <> · group company <span className="font-semibold text-[#102d4b]">{activeGroupCompany.groupCode ?? activeGroupCompany.companyId}</span></> : <> · <span className="font-semibold text-amber-700">no group company linked yet</span> — link one from Edit profile</>} and <span className="font-semibold text-[#102d4b]">FY {groupFy}</span>.</p> : <p className="mt-3 text-[11px] text-slate-500">Select an organisation to save its tab records. Group companies are linked to each organisation from its profile.</p>}
    </section>

    <div className="overflow-hidden rounded-t-xl border border-slate-200 bg-white shadow-sm">
      <div className="overflow-x-auto" role="tablist" aria-label="Company master modules">
        <div className="flex min-w-max gap-1 p-2">{organizationMasterModules.map((module) => {
          const Icon = sectionIcons[module.sections[0]] ?? Building2
          const selected = module.key === activeModule.key
          return <button key={module.key} type="button" role="tab" disabled={uploadingFile} aria-selected={selected} aria-controls="organization-master-panel" onClick={() => selectOrganizationTab(module.sections[0])} className={`inline-flex min-h-10 items-center gap-2 rounded-lg px-3 text-xs font-semibold transition ${selected ? 'bg-primary text-primary-foreground shadow-sm' : 'text-muted-foreground hover:bg-muted hover:text-foreground'}`}><Icon className="size-3.5" />{module.label}</button>
        })}</div>
      </div>
      {moduleSections.length > 1 && <div className="flex flex-wrap gap-1 border-t border-slate-100 bg-slate-50/70 px-3 py-2" role="tablist" aria-label={`${activeModule.label} sections`}>{moduleSections.map((key) => {
        const label = organizationTabs.find((item) => item.key === key)?.label ?? organizationSections.find((item) => item.key === key)?.label ?? 'Audit trail'
        const selected = tab === key
        return <button key={key} type="button" role="tab" aria-selected={selected} aria-controls="organization-master-panel" disabled={uploadingFile} onClick={() => selectOrganizationTab(key)} className={`rounded-md px-2.5 py-1.5 text-[11px] font-medium transition ${selected ? 'bg-white text-foreground shadow-sm ring-1 ring-slate-200' : 'text-muted-foreground hover:bg-white hover:text-foreground'}`}>{label}</button>
      })}</div>}
    </div>

    <section id="organization-master-panel" role="tabpanel" aria-label={activeModule.label} className="min-h-[460px] rounded-b-2xl border-x border-b border-slate-200 bg-white p-4 shadow-sm sm:p-6">
      {companyError && <div role="alert" className="mb-4 flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800"><CircleAlert className="size-4 shrink-0" />{companyError.message}</div>}
      {!activeCompany && !companiesLoading && editor !== 'company' ? <div className="mx-auto flex max-w-xl flex-col items-center py-14 text-center"><span className="flex size-14 items-center justify-center rounded-2xl bg-cyan-50 text-primary"><Building2 className="size-7" /></span><h2 className="mt-4 text-lg font-semibold text-[#102d4b]">Start your organisation register</h2><p className="mt-2 text-sm leading-6 text-slate-500">Create an organisation once, then maintain its profile, offices, jurisdiction registrations, directors, finance and compliance records.</p><button type="button" onClick={() => startCompanyEdit()} className="mt-5 inline-flex h-10 items-center gap-2 rounded-xl bg-primary px-4 text-xs font-semibold text-white"><Plus className="size-4" />Create first organisation</button></div> : tab === 'profile' ? <>
        {editor === 'company' ? <form onSubmit={saveCompany} className="flex flex-col gap-6" noValidate={false}>
          <div className="flex flex-col justify-between gap-3 border-b border-slate-100 pb-4 sm:flex-row sm:items-start"><div><p className="text-[10px] font-bold uppercase tracking-[0.16em] text-primary">Organisation record</p><h2 className="mt-1 text-lg font-semibold text-[#102d4b]">{editingId ? 'Edit organisation profile' : 'Add an organisation'}</h2><p className="mt-1 text-xs text-slate-500">Fields marked <span className="font-bold text-rose-600">*</span> are mandatory. PAN, TAN, GSTIN, phone, URL and dates are validated before saving.</p></div><button type="button" onClick={() => closeEditor()} className="inline-flex h-9 items-center gap-2 self-start rounded-lg border border-slate-200 px-3 text-xs font-semibold text-slate-600 hover:bg-slate-50"><X className="size-3.5" />Cancel</button></div>
          <fieldset className="rounded-2xl border border-cyan-200 bg-cyan-50/40 p-4 sm:p-5"><legend className="px-2 text-xs font-bold text-[#102d4b]">Group company link · required</legend><div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            <div><label htmlFor="company-groupCompanyId" className="block text-xs font-semibold text-slate-700">Group company <span className="text-rose-600" aria-hidden="true">*</span></label><select id="company-groupCompanyId" required value={companyValues.groupCompanyId ?? ''} onChange={(event) => setCompanyValues((current) => ({ ...current, groupCompanyId: event.target.value }))} className="mt-1.5 min-h-10 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-normal text-slate-800 outline-none transition focus:border-cyan-500 focus:ring-4 focus:ring-cyan-500/10"><option value="">Select group company</option>{groupCompanies.map((group) => <option key={group.id} value={group.id}>{group.companyName} · {group.groupCode ?? group.companyId}</option>)}</select><p className="mt-1.5 text-[11px] leading-4 text-slate-500">Every organisation belongs to a group company. The Group Code is stamped automatically from the group master.</p></div>
            {formGroupCompany && <div className="md:col-span-2"><p className="mb-1.5 text-xs font-semibold text-slate-700">Group stamp · read-only</p><div className="flex flex-wrap gap-2"><span className="rounded-lg bg-white px-3 py-2 text-[11px] font-semibold text-slate-700 ring-1 ring-slate-200">Group ID · {formGroupCompany.companyId}</span><span className="rounded-lg bg-white px-3 py-2 text-[11px] font-semibold text-slate-700 ring-1 ring-slate-200">Group Code · {formGroupCompany.groupCode ?? '—'}</span><span className="rounded-lg bg-white px-3 py-2 text-[11px] font-semibold text-slate-700 ring-1 ring-slate-200">Group Name · {formGroupCompany.companyName}</span></div></div>}
            {profileFields.get('groupRelationship') && <FieldControl field={profileFields.get('groupRelationship')!} id="company-groupRelationship" value={companyValues.groupRelationship ?? ''} onChange={(value) => setCompanyValues((current) => ({ ...current, groupRelationship: value }))} />}
            {profileFields.get('ownershipPercentage') && <FieldControl field={profileFields.get('ownershipPercentage')!} id="company-ownershipPercentage" value={companyValues.ownershipPercentage ?? ''} onChange={(value) => setCompanyValues((current) => ({ ...current, ownershipPercentage: value }))} />}
          </div></fieldset>
          {companyGroups.map((group) => <fieldset key={group.title} className="rounded-2xl border border-slate-200 bg-slate-50/60 p-4 sm:p-5"><legend className="px-2 text-xs font-bold text-[#102d4b]">{group.title}</legend><div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{group.keys.map((key) => { if (groupLinkFieldKeys.has(key)) return null; const item = profileFields.get(key); return item ? <FieldControl key={item.key} field={item} id={`company-${item.key}`} value={companyValues[item.key] ?? ''} onChange={(value) => setCompanyValues((current) => ({ ...current, [item.key]: ['pan', 'tan', 'gstin', 'cin', 'accountingCurrency'].includes(item.key) ? value.toUpperCase() : value }))} /> : null })}</div></fieldset>)}
          {saveError && <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">{saveError}</p>}
          <div className="flex flex-col-reverse gap-2 border-t border-slate-100 pt-4 sm:flex-row sm:justify-end"><button type="button" onClick={() => closeEditor()} className="h-10 rounded-xl border border-slate-200 px-4 text-xs font-semibold text-slate-600">Cancel</button><button type="submit" disabled={saving} className="inline-flex h-10 items-center justify-center gap-2 rounded-xl bg-primary px-5 text-xs font-semibold text-white disabled:cursor-not-allowed disabled:opacity-60">{saving ? <LoaderCircle className="size-4 animate-spin" /> : <Check className="size-4" />}{saving ? 'Saving…' : editingId ? 'Save changes' : 'Save organisation'}</button></div>
        </form> : <>
          <div className="mb-5 flex flex-col justify-between gap-3 border-b border-slate-100 pb-5 sm:flex-row sm:items-start"><div><p className="text-[10px] font-bold uppercase tracking-[0.16em] text-primary">Core legal profile</p><h2 className="mt-1 text-xl font-semibold tracking-tight text-[#102d4b]">{activeCompany?.legalName}</h2><p className="mt-1 text-xs text-slate-500">{activeCompany?.tradeName || activeCompany?.entityType} · Code {activeCompany?.companyCode}</p><p className="mt-1.5">{activeGroupCompany ? <span className="inline-flex items-center gap-1 rounded-full bg-cyan-50 px-2.5 py-1 text-[10px] font-semibold text-primary ring-1 ring-cyan-200"><Building2 className="size-3" />Group {activeGroupCompany.companyName} · {activeGroupCompany.groupCode ?? activeGroupCompany.companyId}</span> : <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2.5 py-1 text-[10px] font-semibold text-amber-800 ring-1 ring-amber-200">No group company linked</span>}</p></div><div className="flex flex-wrap items-center gap-2 self-start"><SectionDataToolbar sectionKey="profile" label="Company profile" fields={organizationCompanyFields} records={profileRecords} organizationId={activeCompany?.id} organizationName={activeCompany?.legalName ?? undefined} resource="companies" relationship={toolbarRelationship} buildGroupStamp={buildGroupStamp} onImported={refreshCompanies} onAction={onAction} /><button type="button" onClick={() => startCompanyEdit(activeCompany)} className="inline-flex h-9 items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:border-cyan-200 hover:text-primary"><Pencil className="size-3.5" />Edit profile</button></div></div>
          <div className="grid gap-4 xl:grid-cols-2">{companyGroups.map((group) => <section key={group.title} className="rounded-2xl border border-slate-200 p-4 sm:p-5"><h3 className="mb-4 text-xs font-bold text-[#102d4b]">{group.title}</h3><dl className="grid gap-x-5 gap-y-3 sm:grid-cols-2">{group.keys.map((key) => { const item = profileFields.get(key); if (!item) return null; const value = activeCompany?.[key]; return <div key={key} className="min-w-0"><dt className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">{item.label}</dt><dd className="mt-1 break-words text-xs font-medium text-slate-700">{value || '—'}</dd></div> })}</dl></section>)}</div>
          <section className="mt-5 rounded-2xl border border-slate-200 bg-gradient-to-br from-white to-slate-50 p-4 sm:p-5" aria-labelledby="profile-documents-heading"><div className="mb-4 flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between"><div><p className="text-[10px] font-bold uppercase tracking-[0.15em] text-primary">Identity evidence</p><h3 id="profile-documents-heading" className="mt-1 text-sm font-bold text-[#102d4b]">PAN card &amp; TAN copy</h3><p className="mt-1 text-xs leading-5 text-slate-500">Upload private proof documents and open them securely whenever needed.</p></div><span className="inline-flex w-fit items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-1 text-[10px] font-semibold text-emerald-700"><ShieldCheck className="size-3.5" />Private storage</span></div>
            <div className="grid gap-3 md:grid-cols-2">{([{ key: 'pan', title: 'PAN Card', help: 'Company PAN card or allotment letter' }, { key: 'tan', title: 'TAN Copy', help: 'Tax deduction account number proof' }] as const).map((doc) => { const saved = records.find((record) => record.title.toLowerCase() === doc.title.toLowerCase()); const filePath = typeof saved?.data.filePath === 'string' ? saved.data.filePath : ''; const fileName = typeof saved?.data.fileName === 'string' ? saved.data.fileName : ''; return <article key={doc.key} className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm"><div className="flex items-start justify-between gap-3"><div className="min-w-0"><h4 className="text-xs font-bold text-[#102d4b]">{doc.title}</h4><p className="mt-1 truncate text-[11px] text-slate-500">{fileName || doc.help}</p></div><span className={`rounded-full px-2 py-1 text-[10px] font-semibold ${filePath ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-800'}`}>{filePath ? 'Saved' : 'Not uploaded'}</span></div><div className="mt-3 flex flex-wrap items-center gap-2">{filePath && <><button type="button" onClick={() => setDocumentPreview({ pathname: filePath, fileName })} className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-slate-200 px-3 text-[11px] font-semibold text-slate-700 hover:border-cyan-300"><Eye className="size-3.5" />Verify</button><a href={`/api/organization-master/files?pathname=${encodeURIComponent(filePath)}`} className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-slate-200 px-3 text-[11px] font-semibold text-slate-700 hover:border-cyan-300"><ArrowDownToLine className="size-3.5" />Download</a><DocumentApprovalControl pathname={filePath} compact /></>}<label htmlFor={`profile-${doc.key}-upload`} className={`inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-lg bg-[#102d4b] px-3 text-[11px] font-semibold text-white hover:bg-[#173f66] ${profileUploadTarget ? 'pointer-events-none opacity-60' : ''}`}><Upload className="size-3.5" />{profileUploadTarget === doc.key ? 'Saving securely…' : filePath ? 'Replace' : 'Upload'}</label><input id={`profile-${doc.key}-upload`} type="file" accept=".pdf,.doc,.docx,.xls,.xlsx,.csv,.png,.jpg,.jpeg" className="sr-only" disabled={Boolean(profileUploadTarget)} onChange={(event) => { const file = event.currentTarget.files?.[0]; if (file) void uploadProfileDocument(doc.key, file); event.currentTarget.value = '' }} /></div></article> })}</div>
            {saveError && <p role="alert" className="mt-3 rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">{saveError}</p>}
          </section>
          <div className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-xl bg-slate-50 px-4 py-3 text-[11px] text-slate-500"><span>Created {activeCompany?.createdAt ? dateLabel(activeCompany.createdAt) : '—'} · Updated {activeCompany?.updatedAt ? dateLabel(activeCompany.updatedAt) : '—'}</span><span>Document approvals show the reviewer and timestamp in the audit trail.</span></div>
          {activeCompany && <OrganisationOfficeRecords organizationId={activeCompany.id} onAction={onAction} />}
        </>}
      </> : isAuditTab ? <>
        <div className="mb-5 flex flex-col justify-between gap-3 sm:flex-row sm:items-end"><div><p className="text-[10px] font-bold uppercase tracking-[0.16em] text-primary">Immutable activity history</p><h2 className="mt-1 text-lg font-semibold text-[#102d4b]">Audit trail</h2><p className="mt-1 text-xs text-slate-500">Create, update and delete events are recorded automatically with actor and timestamp.</p></div><div className="flex gap-2"><SearchBox value={recordSearch} onChange={setRecordSearch} label="Search audit history" /><SectionDataToolbar sectionKey="audit-trail" label="Audit trail" fields={auditFields} records={auditRecords} enableImport={false} enableTemplate={false} onAction={onAction} /></div></div>
        {recordError && <p role="alert" className="mb-4 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">{recordError.message}</p>}
        {recordsLoading ? <LoadingRows /> : auditEvents.length ? <div className="overflow-x-auto rounded-xl border border-slate-200"><table className="w-full min-w-[760px] text-left"><thead className="bg-slate-50 text-[10px] font-bold uppercase tracking-wider text-slate-500"><tr><th className="px-4 py-3">Event</th><th className="px-4 py-3">Section</th><th className="px-4 py-3">Actor</th><th className="px-4 py-3">When</th></tr></thead><tbody>{auditEvents.map((event) => <tr key={event.id} className="border-t border-slate-100"><td className="px-4 py-3"><span className={`rounded-full px-2 py-1 text-[10px] font-semibold ring-1 ${statusStyle(event.action)}`}>{event.action}</span><p className="mt-2 text-xs font-medium text-[#102d4b]">{event.summary}</p></td><td className="px-4 py-3 text-xs text-slate-600">{organizationTabs.find((item) => item.key === event.sectionKey)?.label ?? event.sectionKey}</td><td className="px-4 py-3 text-xs text-slate-600">{event.actorEmail}</td><td className="px-4 py-3 text-xs text-slate-500">{dateLabel(event.createdAt)}</td></tr>)}</tbody></table></div> : <EmptyRecords title="No audit events yet" message="Changes to this organisation will appear here with the acting user and timestamp." />}
      </> : section ? <>
        <div className="mb-5 flex flex-col justify-between gap-3 sm:flex-row sm:items-end"><div><p className="text-[10px] font-bold uppercase tracking-[0.16em] text-primary">Organisation records</p><h2 className="mt-1 text-lg font-semibold text-[#102d4b]">{section.label}</h2><p className="mt-1 max-w-2xl text-xs leading-5 text-slate-500">{section.description}{section.key === 'banking' ? ' Add one record per bank account or loan facility to keep each set of documents linked to the right account.' : ''}</p></div><div className="flex flex-wrap gap-2"><SearchBox value={recordSearch} onChange={setRecordSearch} label={`Search ${section.label}`} /><SectionDataToolbar sectionKey={section.key} label={section.label} fields={section.fields} records={records} organizationId={activeCompany?.id} organizationName={activeCompany?.legalName ?? undefined} resource="records" relationship={toolbarRelationship} buildGroupStamp={buildGroupStamp} onImported={refreshRecords} onAction={onAction} />{section.key !== 'income-tax' && <button type="button" onClick={() => startRecordEdit()} disabled={uploadingFile} className="inline-flex h-10 items-center gap-2 rounded-xl bg-primary px-3 text-xs font-semibold text-white hover:bg-cyan-700"><Plus className="size-4" />{section.key === 'banking' ? 'Add bank / loan' : 'Add record'}</button>}</div></div>
        {editor === 'record' && <form onSubmit={saveRecord} className="mb-6 rounded-2xl border border-cyan-200 bg-cyan-50/40 p-4 sm:p-5"><div className="mb-4 flex items-start justify-between gap-3"><div><h3 className="text-sm font-bold text-[#102d4b]">{section.key === 'income-tax' ? `Section 1 · ${editingId ? 'Edit' : 'New'} income tax filing details` : `${editingId ? 'Edit' : 'New'} ${section.label} record`}</h3><p className="mt-1 text-xs text-slate-500">Complete all required fields. Validation runs in the browser and again on the server before saving.</p></div>{section.key !== 'income-tax' && <button type="button" onClick={() => closeEditor()} disabled={uploadingFile} className="rounded-lg p-2 text-slate-500 hover:bg-white" aria-label="Close record form"><X className="size-4" /></button>}</div>{section.key === 'banking' ? <div className="flex flex-col gap-4">{bankingFieldGroups.map((group) => { const isLoan = recordValues.recordCategory === 'Loan facility'; const loanKeys = new Set(['loanReference', 'sanctionDate', 'disbursementDate', 'disbursedAmount', 'outstandingAmount', 'interestRate', 'repaymentFrequency', 'emiAmount', 'tenureMonths', 'maturityDate', 'nextPaymentDate', 'loanPurpose', 'collateral', 'guarantors']); const fields = section.fields.filter((item) => group.keys.includes(item.key) && (isLoan || !loanKeys.has(item.key))); if (!fields.length) return null; return <fieldset key={group.title} className="rounded-xl border border-slate-200 bg-white p-4"><legend className="px-2 text-xs font-bold text-[#102d4b]">{group.title}</legend><div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{fields.map((item) => <FieldControl key={item.key} field={item} id={`${section.key}-${item.key}`} value={recordValues[item.key] ?? ''} onChange={(value) => setRecordValues((current) => ({ ...current, [item.key]: ['ifscCode', 'currency'].includes(item.key) ? value.toUpperCase() : value }))} />)}</div></fieldset>})}<section className="rounded-xl border border-slate-200 bg-white p-4" aria-labelledby="banking-documents-title"><div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-start"><div><h4 id="banking-documents-title" className="text-sm font-bold text-[#102d4b]">Statements &amp; facility documents</h4><p className="mt-1 max-w-2xl text-xs leading-5 text-slate-500">Attach multiple bank statements, loan sanction letters, repayment schedules and related files. Each file is stored privately with this account or facility.</p></div><button type="button" onClick={() => setBankingAttachments((current) => [...current, { id: crypto.randomUUID(), title: '', category: 'Bank statement', fileName: '', filePath: '', companyId: activeCompany?.id ?? '', financialYear: '', manualFinancialYear: '', financialYearManual: false, statementDate: '', uploadedAt: '', isSaved: false }])} className="inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-lg border border-slate-200 px-3 text-xs font-semibold text-slate-700 hover:border-cyan-300 hover:text-primary"><Plus className="size-4" />Add document</button></div><div className="mt-4 flex flex-col gap-3">{bankingAttachments.length ? bankingAttachments.map((attachment) => <article key={attachment.id} className="grid gap-3 rounded-lg border border-slate-200 bg-slate-50/60 p-3 sm:grid-cols-2 xl:grid-cols-3 xl:items-end"><div><label htmlFor={`${attachment.id}-title`} className="text-[11px] font-semibold text-slate-700">Document title</label><input id={`${attachment.id}-title`} value={attachment.title} onChange={(event) => setBankingAttachments((current) => current.map((item) => item.id === attachment.id ? { ...item, title: event.target.value } : item))} maxLength={180} placeholder="e.g. Q2 bank statement" className="mt-1.5 h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-xs outline-none focus:border-cyan-500 focus:ring-4 focus:ring-cyan-500/10" /></div><div><label htmlFor={`${attachment.id}-category`} className="text-[11px] font-semibold text-slate-700">Document type</label><select id={`${attachment.id}-category`} value={attachment.category} onChange={(event) => setBankingAttachments((current) => current.map((item) => item.id === attachment.id ? { ...item, category: event.target.value } : item))} className="mt-1.5 h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-xs outline-none focus:border-cyan-500"><option value="">Choose type</option>{bankingAttachmentCategories.map((category) => <option key={category}>{category}</option>)}</select></div>{attachment.category === 'Bank statement' && <><div><label htmlFor={`${attachment.id}-financial-year`} className="text-[11px] font-semibold text-slate-700">Financial year <span className="text-rose-600">*</span></label><select id={`${attachment.id}-financial-year`} required value={attachment.financialYearManual ? 'manual' : attachment.financialYear} onChange={(event) => setBankingAttachments((current) => current.map((item) => item.id === attachment.id ? { ...item, financialYearManual: event.target.value === 'manual', financialYear: event.target.value === 'manual' ? item.financialYear : event.target.value } : item))} className="mt-1.5 h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-xs outline-none focus:border-cyan-500"><option value="">Select financial year</option>{financialYearOptions.map((year) => <option key={year}>{year}</option>)}<option value="manual">Enter manually…</option></select>{attachment.financialYearManual && <div className="mt-2"><label htmlFor={`${attachment.id}-manual-financial-year`} className="text-[11px] font-semibold text-slate-700">Enter financial year</label><input id={`${attachment.id}-manual-financial-year`} type="text" required maxLength={7} pattern="[0-9]{4}-[0-9]{2}" inputMode="numeric" placeholder="YYYY-YY (e.g. 2024-25)" value={attachment.manualFinancialYear} onChange={(event) => setBankingAttachments((current) => current.map((item) => item.id === attachment.id ? { ...item, manualFinancialYear: event.target.value } : item))} className="mt-1.5 h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-xs outline-none focus:border-cyan-500" /></div>}</div><div><label htmlFor={`${attachment.id}-statement-date`} className="text-[11px] font-semibold text-slate-700">Statement date (optional)</label><input id={`${attachment.id}-statement-date`} type="date" value={attachment.statementDate} onChange={(event) => setBankingAttachments((current) => current.map((item) => item.id === attachment.id ? { ...item, statementDate: event.target.value } : item))} className="mt-1.5 h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-xs outline-none focus:border-cyan-500" /></div></>}<div><label htmlFor={`${attachment.id}-file`} className="text-[11px] font-semibold text-slate-700">File</label><input id={`${attachment.id}-file`} type="file" accept=".pdf,.doc,.docx,.xls,.xlsx,.csv,.png,.jpg,.jpeg" disabled={uploadingFile} onChange={(event) => { const file = event.target.files?.[0]; if (file) uploadBankingAttachment(attachment.id, file); event.currentTarget.value = '' }} className="mt-1.5 block w-full text-xs text-slate-600 file:mr-2 file:rounded-md file:border-0 file:bg-[#102d4b] file:px-3 file:py-2 file:text-[11px] file:font-semibold file:text-white" />{attachment.fileName && <div className="mt-1 space-y-0.5 text-[10px] text-emerald-700"><p className="truncate">Uploaded: {attachment.fileName}</p>{attachment.uploadedAt && <p>Uploaded on {new Date(attachment.uploadedAt).toLocaleString()}</p>}<p className="break-all text-slate-500">Company ID: {attachment.companyId || activeCompany?.id}</p></div>}</div><div className="flex flex-wrap items-center gap-2">{attachment.filePath && <><a target="_blank" rel="noreferrer" href={`/api/organization-master/files?pathname=${encodeURIComponent(attachment.filePath)}&view=1`} aria-label={`View ${attachment.title || attachment.fileName}`} className="rounded-md border border-slate-200 bg-white p-2 text-slate-600 hover:text-primary"><Eye className="size-4" /></a><a href={`/api/organization-master/files?pathname=${encodeURIComponent(attachment.filePath)}`} aria-label={`Download ${attachment.title || attachment.fileName}`} className="rounded-md border border-slate-200 bg-white p-2 text-slate-600 hover:text-primary"><ArrowDownToLine className="size-4" /></a><DocumentApprovalControl pathname={attachment.filePath} compact saved={attachment.isSaved === true} /></>}<button type="button" onClick={() => removeBankingAttachment(attachment.id)} aria-label={`Remove ${attachment.title || attachment.fileName || 'document'}`} disabled={uploadingFile} className="rounded-md border border-slate-200 bg-white p-2 text-slate-500 hover:text-rose-600"><Trash2 className="size-4" /></button></div></article>) : <p className="rounded-lg border border-dashed border-slate-200 px-4 py-5 text-center text-xs text-slate-500">No documents attached. Use “Add document” to include statements or facility paperwork.</p>}</div></section></div> : <><div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{section.fields.filter((item) => item.key !== 'fileName').map((item) => item.key === 'filePath' ? <PrivateFileControl key={item.key} id={`${section.key}-${item.key}`} value={recordValues.filePath ?? ''} fileName={recordValues.fileName ?? ''} savedPath={persistedFilePath} uploading={uploadingFile} required={item.required ?? false} onUpload={uploadPrivateFile} /> : <FieldControl key={item.key} field={item} id={`${section.key}-${item.key}`} pattern={item.key === 'registrationNumber' ? recordValues.registrationType === 'PAN' ? '[A-Za-z]{5}[0-9]{4}[A-Za-z]' : recordValues.registrationType === 'TAN' ? '[A-Za-z]{4}[0-9]{5}[A-Za-z]' : recordValues.registrationType === 'GST' ? '[0-9]{2}[A-Za-z]{5}[0-9]{4}[A-Za-z][1-9A-Za-z]Z[0-9A-Za-z]' : undefined : undefined} patternMessage={item.key === 'registrationNumber' ? `Enter a valid ${recordValues.registrationType ?? 'registration'} number.` : undefined} value={recordValues[item.key] ?? ''} onChange={(value) => setRecordValues((current) => ({ ...current, [item.key]: ['ifscCode', 'gstin', 'registrationNumber'].includes(item.key) ? value.toUpperCase() : value }))} />)}</div>{section.key === 'people' && <section className="mt-5 rounded-xl border border-slate-200 bg-white p-4" aria-labelledby="director-evidence-heading"><h4 id="director-evidence-heading" className="text-sm font-bold text-[#102d4b]">Director due-diligence evidence</h4><p className="mt-1 text-xs leading-5 text-slate-500">Create one record per director or key person. Add personal and official contact channels, then attach identity, credit and photo evidence. A new upload can be previewed or downloaded immediately; save the person record to permanently link it and enable approval. Pending previews are time-limited. Store only Aadhaar’s last four digits, never the full number.</p><div className="mt-4 grid gap-3 md:grid-cols-3">{directorAttachmentCategories.map((category) => { const attachment = directorAttachments.find((item) => item.category === category); const inputId = `director-evidence-${category.toLowerCase().replaceAll(' ', '-')}`; return <article key={category} className="rounded-lg border border-slate-200 p-3"><label htmlFor={inputId} className="block text-xs font-semibold text-slate-700">{category}</label><p className="mt-1 truncate text-[11px] text-slate-500">{attachment?.fileName ?? 'No file attached'}</p>{attachment && <div className="mt-2 flex flex-wrap items-center gap-3 text-[11px]">{/\.(pdf|png|jpe?g|webp)$/i.test(attachment.fileName) && <button type="button" onClick={() => setDocumentPreview({ pathname: attachment.filePath, fileName: attachment.fileName, viewToken: attachment.viewToken })} className="font-semibold text-primary hover:underline">View</button>}<a href={organizationFileUrl(attachment.filePath, { token: attachment.viewToken })} className="font-semibold text-slate-600 hover:underline">Download</a><DocumentApprovalControl pathname={attachment.filePath} compact saved={attachment.isSaved === true} /></div>}<input id={inputId} type="file" accept=".pdf,.doc,.docx,.xls,.xlsx,.csv,.png,.jpg,.jpeg,.webp,.heic,.heif" disabled={uploadingFile} onChange={(event) => { const file = event.currentTarget.files?.[0]; if (file) void uploadDirectorEvidence(category, file); event.currentTarget.value = '' }} className="mt-3 block w-full text-[11px] text-slate-600 file:mr-2 file:rounded-md file:border-0 file:bg-primary file:px-3 file:py-2 file:text-[11px] file:font-semibold file:text-primary-foreground" /></article>})}</div></section>}</>}{section.key === 'income-tax' && activeCompany && <IncomeTaxInlineDocuments organizationId={activeCompany.id} records={records} onSaved={refreshRecords} />}{saveError && <p role="alert" className="mt-4 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">{saveError}</p>}<div className="mt-5 flex flex-col-reverse gap-2 border-t border-cyan-100 pt-4 sm:flex-row sm:justify-end">{section.key !== 'income-tax' && <button type="button" onClick={() => closeEditor()} disabled={uploadingFile} className="h-10 rounded-xl border border-slate-200 bg-white px-4 text-xs font-semibold text-slate-600">Cancel</button>}<button type="submit" disabled={saving} className="inline-flex h-10 items-center justify-center gap-2 rounded-xl bg-[#08233f] px-5 text-xs font-semibold text-white disabled:opacity-60">{saving ? <LoaderCircle className="size-4 animate-spin" /> : <Check className="size-4" />}{saving ? 'Saving…' : editingId ? 'Save changes' : 'Save record'}</button></div></form>}
        {recordError && <p role="alert" className="mb-4 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">{recordError.message}</p>}
        {recordsLoading ? <LoadingRows /> : records.length ? <div className="overflow-x-auto rounded-xl border border-slate-200"><table className="w-full min-w-[760px] text-left"><thead className="bg-slate-50 text-[10px] font-bold uppercase tracking-wider text-slate-500"><tr><th className="px-4 py-3">Record</th><th className="px-4 py-3">Key details</th><th className="px-4 py-3">Status</th><th className="px-4 py-3">Updated</th><th className="px-4 py-3 text-right">Actions</th></tr></thead><tbody>{records.map((record) => <tr key={record.id} className="border-t border-slate-100 align-top hover:bg-slate-50/70"><td className="px-4 py-4"><p className="max-w-[240px] truncate text-xs font-semibold text-[#102d4b]" title={record.title}>{record.title}</p><p className="mt-1 text-[10px] text-slate-400">Created {dateLabel(record.createdAt)}</p></td><td className="max-w-[480px] px-4 py-4"><div className="flex flex-wrap gap-1.5">{Object.entries(record.data).filter(([key, value]) => !['filePath', 'attachments', 'groupCompanyId', 'groupCompanyCode', 'groupCompanyName', 'companyCode', 'companyName'].includes(key) && value !== '' && value !== null && value !== undefined).slice(0, 5).map(([key, value]) => <span key={key} className="max-w-[190px] truncate rounded-md bg-slate-100 px-2 py-1 text-[10px] text-slate-600" title={`${key}: ${String(value)}`}>{formatKey(key)}: {String(value)}</span>)}</div>{typeof record.data.filePath === 'string' && <div className="mt-2 flex gap-2"><button type="button" onClick={() => setDocumentPreview({ pathname: record.data.filePath as string, fileName: String(record.data.fileName ?? record.title) })} className="inline-flex items-center gap-1 text-[10px] font-semibold text-primary hover:underline"><Eye className="size-3" />View file</button><a href={`/api/organization-master/files?pathname=${encodeURIComponent(record.data.filePath)}`} className="inline-flex items-center gap-1 text-[10px] font-semibold text-slate-600 hover:underline"><ArrowDownToLine className="size-3" />Download</a><DocumentApprovalControl pathname={record.data.filePath} compact /></div>}{Array.isArray(record.data.attachments) && record.data.attachments.length > 0 && <div className="mt-2 flex flex-col gap-1.5">{record.data.attachments.map((item, index) => { const attachment = item as BankingAttachment; const canPreview = /\.(pdf|png|jpe?g|webp)$/i.test(attachment.fileName); const fileUrl = `/api/organization-master/files?pathname=${encodeURIComponent(attachment.filePath)}`; return <div key={`${record.id}-attachment-${index}`} className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px]"><span className="min-w-0 truncate font-semibold text-slate-700">{attachment.title || attachment.fileName}<span className="ml-1 font-normal text-slate-400">· {attachment.category}{attachment.financialYear ? ` · FY ${attachment.financialYear}` : ''}{attachment.statementDate ? ` · Statement ${attachment.statementDate}` : ''}{attachment.uploadedAt ? ` · Uploaded ${new Date(attachment.uploadedAt).toLocaleString()}` : ''}</span></span><span className="inline-flex shrink-0 items-center gap-2">{canPreview && <button type="button" onClick={() => setDocumentPreview({ pathname: attachment.filePath, fileName: attachment.fileName })} className="inline-flex items-center gap-1 font-semibold text-primary hover:underline"><Eye className="size-3" />View</button>}<a href={fileUrl} className="inline-flex items-center gap-1 font-semibold text-primary hover:underline"><ArrowDownToLine className="size-3" />Download</a><DocumentApprovalControl pathname={attachment.filePath} compact /></span></div>})}</div>}</td><td className="px-4 py-4"><span className={`rounded-full px-2 py-1 text-[10px] font-semibold ring-1 ${statusStyle(record.status)}`}>{record.status}</span></td><td className="px-4 py-4 text-[11px] text-slate-500">{dateLabel(record.updatedAt)}</td><td className="px-4 py-4"><div className="flex justify-end gap-1"><button type="button" onClick={() => startRecordEdit(record)} className="rounded-lg p-2 text-slate-500 hover:bg-cyan-50 hover:text-primary" aria-label={`Edit ${record.title}`}><Pencil className="size-3.5" /></button><button type="button" onClick={() => deleteRecord(record)} disabled={uploadingFile || deletingId === record.id} className="rounded-lg p-2 text-slate-400 hover:bg-rose-50 hover:text-rose-700 disabled:opacity-50" aria-label={`Delete ${record.title}`}>{deletingId === record.id ? <LoaderCircle className="size-3.5 animate-spin" /> : <Trash2 className="size-3.5" />}</button></div></td></tr>)}</tbody></table></div> : <EmptyRecords title="No records in this tab" message={recordSearch ? 'Try a different search, or add a new record.' : `Add the first ${section.label.toLowerCase()} record for ${activeCompany.legalName}.`} />}
        <div className="mt-4 flex items-center justify-between gap-3 border-t border-slate-100 pt-4 text-[10px] text-slate-400"><span>{records.length} record{records.length === 1 ? '' : 's'} shown{recordSearch ? ` for “${recordSearch}”` : ''} · scoped to this organisation</span><button type="button" onClick={() => recordsKey && mutate(recordsKey)} className="inline-flex items-center gap-1 font-semibold text-slate-500 hover:text-primary"><RefreshCw className="size-3" />Refresh tab</button></div>
      </> : null}
    </section>
    {documentPreview && <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-3 sm:p-6" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setDocumentPreview(null) }}><section role="dialog" aria-modal="true" aria-labelledby="document-preview-title" className="flex max-h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl"><header className="flex items-center justify-between gap-3 border-b border-slate-200 px-4 py-3"><div className="min-w-0"><h2 id="document-preview-title" className="truncate text-sm font-semibold text-slate-900">{documentPreview.fileName}</h2><p className="text-xs text-slate-500">Private organisation document preview</p></div><div className="flex shrink-0 items-center gap-2"><DocumentApprovalControl pathname={documentPreview.pathname} compact /><a href={organizationFileUrl(documentPreview.pathname, { token: documentPreview.viewToken })} className="inline-flex min-h-9 items-center gap-2 rounded-lg border border-slate-200 px-3 text-xs font-semibold text-slate-700"><ArrowDownToLine className="size-4" />Download</a><button type="button" onClick={() => setDocumentPreview(null)} aria-label="Close document preview" className="rounded-lg p-2 text-slate-500 hover:bg-slate-100"><X className="size-4" /></button></div></header>{/\.(pdf|png|jpe?g|webp)$/i.test(documentPreview.fileName) ? <iframe title={`Preview of ${documentPreview.fileName}`} src={organizationFileUrl(documentPreview.pathname, { token: documentPreview.viewToken, view: true })} className="min-h-[55vh] flex-1 bg-slate-100 sm:min-h-[68vh]" /> : <div className="flex min-h-64 flex-col items-center justify-center gap-3 p-8 text-center"><FileText className="size-10 text-slate-400" /><p className="max-w-md text-sm text-slate-600">This file type cannot be previewed in the browser. Download it to view the document.</p></div>}</section></div>}
    {groupManageOpen && <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-3 sm:p-6" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setGroupManageOpen(false) }}>
      <section role="dialog" aria-modal="true" aria-labelledby="group-manage-title" className="flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
        <header className="flex items-center justify-between gap-3 border-b border-slate-200 px-5 py-4">
          <div><h2 id="group-manage-title" className="text-sm font-semibold text-slate-900">Group of companies master</h2><p className="mt-0.5 text-xs text-slate-500">Company ID (GC-0001) and Group Code (GRP000001) are auto-generated. Client organisations are then added under each group.</p></div>
          <button type="button" onClick={() => setGroupManageOpen(false)} aria-label="Close group companies" className="rounded-lg p-2 text-slate-500 hover:bg-slate-100"><X className="size-4" /></button>
        </header>
        <div className="flex-1 overflow-y-auto px-5 py-4">
          <form onSubmit={saveGroupCompany} className="rounded-2xl border border-slate-200 bg-slate-50/60 p-4">
            <div className="mb-3 flex items-center justify-between gap-3">
              <h3 className="text-xs font-bold text-[#102d4b]">{groupEditingId ? 'Edit group company' : 'Add group company'}</h3>
              <span className="rounded-md bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-500 ring-1 ring-slate-200">{groupEditingId ? `Company ID: ${groupCompanies.find((company) => company.id === groupEditingId)?.companyId ?? '—'} · Group Code: ${groupCompanies.find((company) => company.id === groupEditingId)?.groupCode ?? '—'}` : 'Company ID + Group Code: auto-generated'}</span>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="sm:col-span-2"><span className={groupLabelClass}>Company name <span className="text-rose-600">*</span></span><input value={groupForm.companyName} onChange={(event) => setGroupForm((form) => ({ ...form, companyName: event.target.value }))} required maxLength={200} placeholder="Enter company name" className={groupInputClass} /></label>
              <label><span className={groupLabelClass}>Group name</span><input value={groupForm.groupName} onChange={(event) => setGroupForm((form) => ({ ...form, groupName: event.target.value }))} maxLength={160} placeholder="Optional" className={groupInputClass} /></label>
              <label><span className={groupLabelClass}>Parent / holding company name</span><input value={groupForm.parentCompanyName} onChange={(event) => setGroupForm((form) => ({ ...form, parentCompanyName: event.target.value }))} maxLength={200} placeholder="Optional" className={groupInputClass} /></label>
              <label><span className={groupLabelClass}>Entity type</span><select value={groupForm.entityType} onChange={(event) => setGroupForm((form) => ({ ...form, entityType: event.target.value }))} className={groupInputClass}><option value="">Select</option>{['Private limited company', 'Public limited company', 'Limited liability partnership', 'Partnership firm', 'Sole proprietorship', 'Trust / Section 8', 'Other'].map((option) => <option key={option} value={option}>{option}</option>)}</select></label>
              <label><span className={groupLabelClass}>Group structure type</span><select value={groupForm.groupStructureType} onChange={(event) => setGroupForm((form) => ({ ...form, groupStructureType: event.target.value }))} className={groupInputClass}><option value="">Select</option>{['Holding company', 'Subsidiary structure', 'Associate structure', 'Joint venture', 'Family group', 'Other'].map((option) => <option key={option} value={option}>{option}</option>)}</select></label>
              <label><span className={groupLabelClass}>PAN</span><input value={groupForm.pan} onChange={(event) => setGroupForm((form) => ({ ...form, pan: event.target.value.toUpperCase() }))} maxLength={10} placeholder="ABCDE1234F" className={`${groupInputClass} uppercase`} /></label>
              <label><span className={groupLabelClass}>GSTIN</span><input value={groupForm.gstin} onChange={(event) => setGroupForm((form) => ({ ...form, gstin: event.target.value.toUpperCase() }))} maxLength={15} placeholder="22ABCDE1234F1Z5" className={`${groupInputClass} uppercase`} /></label>
              <label className="sm:col-span-2"><span className={groupLabelClass}>Registered address</span><textarea value={groupForm.registeredAddress} onChange={(event) => setGroupForm((form) => ({ ...form, registeredAddress: event.target.value }))} maxLength={500} placeholder="Registered address" className={groupAreaClass} /></label>
              <label><span className={groupLabelClass}>City</span><input value={groupForm.city} onChange={(event) => setGroupForm((form) => ({ ...form, city: event.target.value }))} maxLength={100} className={groupInputClass} /></label>
              <label><span className={groupLabelClass}>State</span><input value={groupForm.state} onChange={(event) => setGroupForm((form) => ({ ...form, state: event.target.value }))} maxLength={100} className={groupInputClass} /></label>
              <label><span className={groupLabelClass}>PIN code</span><input value={groupForm.pinCode} onChange={(event) => setGroupForm((form) => ({ ...form, pinCode: event.target.value }))} maxLength={12} className={groupInputClass} /></label>
              <label><span className={groupLabelClass}>Country</span><input value={groupForm.country} onChange={(event) => setGroupForm((form) => ({ ...form, country: event.target.value }))} maxLength={100} className={groupInputClass} /></label>
              <label><span className={groupLabelClass}>Contact person</span><input value={groupForm.contactPerson} onChange={(event) => setGroupForm((form) => ({ ...form, contactPerson: event.target.value }))} maxLength={120} className={groupInputClass} /></label>
              <label><span className={groupLabelClass}>Contact number</span><input value={groupForm.contactNumber} onChange={(event) => setGroupForm((form) => ({ ...form, contactNumber: event.target.value }))} maxLength={30} placeholder="+91 98765 43210" className={groupInputClass} /></label>
              <label><span className={groupLabelClass}>Email</span><input type="email" value={groupForm.email} onChange={(event) => setGroupForm((form) => ({ ...form, email: event.target.value }))} maxLength={254} placeholder="name@example.com" className={groupInputClass} /></label>
              <label><span className={groupLabelClass}>Website</span><input type="url" value={groupForm.website} onChange={(event) => setGroupForm((form) => ({ ...form, website: event.target.value }))} maxLength={300} placeholder="https://example.com" className={groupInputClass} /></label>
              <label className="sm:col-span-2"><span className={groupLabelClass}>Incorporation details</span><textarea value={groupForm.incorporationDetails} onChange={(event) => setGroupForm((form) => ({ ...form, incorporationDetails: event.target.value }))} maxLength={2000} placeholder="Incorporation date, certificate number, share capital…" className={groupAreaClass} /></label>
              <label><span className={groupLabelClass}>Status</span><select value={groupForm.status} onChange={(event) => setGroupForm((form) => ({ ...form, status: event.target.value }))} className={groupInputClass}>{['Active', 'Inactive', 'Under review', 'Dissolved'].map((option) => <option key={option} value={option}>{option}</option>)}</select></label>
              <label className="sm:col-span-2"><span className={groupLabelClass}>Remarks</span><textarea value={groupForm.remarks} onChange={(event) => setGroupForm((form) => ({ ...form, remarks: event.target.value }))} maxLength={2000} className={groupAreaClass} /></label>
            </div>
            {groupError && <p role="alert" className="mt-3 rounded-lg border border-rose-200 bg-rose-50 p-2.5 text-xs text-rose-800">{groupError}</p>}
            <div className="mt-4 flex items-center justify-end gap-2">
              {groupEditingId && <button type="button" onClick={() => { setGroupEditingId(null); setGroupForm(blankGroupForm); setGroupError('') }} className="h-9 rounded-lg border border-slate-200 px-3 text-xs font-semibold text-slate-600">Cancel edit</button>}
              <button type="submit" disabled={groupSaving} className="inline-flex h-9 items-center gap-2 rounded-lg bg-primary px-4 text-xs font-semibold text-white disabled:cursor-not-allowed disabled:opacity-60">{groupSaving ? <LoaderCircle className="size-4 animate-spin" /> : <Check className="size-4" />}{groupEditingId ? 'Save changes' : 'Add company'}</button>
            </div>
          </form>
          <div className="mt-5">
            <h3 className="mb-2 text-xs font-bold text-[#102d4b]">Saved group companies ({groupCompanies.length})</h3>
            {groupCompanies.length ? <div className="overflow-x-auto rounded-xl border border-slate-200"><table className="w-full min-w-[640px] text-left"><thead className="bg-slate-50 text-[10px] font-bold uppercase tracking-wider text-slate-500"><tr><th className="px-3 py-2">Company ID</th><th className="px-3 py-2">Group code</th><th className="px-3 py-2">Name</th><th className="px-3 py-2">Group</th><th className="px-3 py-2">Linked organisations</th><th className="px-3 py-2">Status</th><th className="px-3 py-2 text-right">Actions</th></tr></thead><tbody>{groupCompanies.map((company) => <tr key={company.id} className="border-t border-slate-100"><td className="px-3 py-2.5 text-xs font-semibold text-[#102d4b]">{company.companyId}</td><td className="px-3 py-2.5 font-mono text-xs font-semibold text-primary">{company.groupCode ?? '—'}</td><td className="px-3 py-2.5 text-xs text-slate-700">{company.companyName}</td><td className="px-3 py-2.5 text-xs text-slate-500">{company.groupName || '—'}</td><td className="px-3 py-2.5 text-xs text-slate-500">{company.linkedOrganizations ? `${company.linkedOrganizations} child organisation${company.linkedOrganizations === 1 ? '' : 's'}` : '—'}</td><td className="px-3 py-2.5"><span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ring-1 ${statusStyle(company.status)}`}>{company.status}</span></td><td className="px-3 py-2.5"><div className="flex justify-end gap-1"><button type="button" onClick={() => { setGroupEditingId(company.id); setGroupForm({ companyName: company.companyName, groupName: company.groupName ?? '', parentCompanyName: company.parentCompanyName ?? '', entityType: company.entityType ?? '', pan: company.pan ?? '', gstin: company.gstin ?? '', registeredAddress: company.registeredAddress ?? '', city: company.city ?? '', state: company.state ?? '', pinCode: company.pinCode ?? '', country: company.country ?? 'India', contactPerson: company.contactPerson ?? '', contactNumber: company.contactNumber ?? '', email: company.email ?? '', website: company.website ?? '', groupStructureType: company.groupStructureType ?? '', incorporationDetails: company.incorporationDetails ?? '', remarks: company.remarks ?? '', status: company.status }); setGroupError('') }} aria-label={`Edit ${company.companyName}`} className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100"><Pencil className="size-3.5" /></button><button type="button" onClick={() => deleteGroupCompany(company)} aria-label={`Delete ${company.companyName}`} className="rounded-md p-1.5 text-rose-600 hover:bg-rose-50"><Trash2 className="size-3.5" /></button></div></td></tr>)}</tbody></table></div> : <p className="rounded-xl border border-dashed border-slate-200 bg-slate-50/50 px-4 py-6 text-center text-xs text-slate-500">No group companies yet. Add your first company above — its ID is generated automatically.</p>}
          </div>
        </div>
      </section>
    </div>}
    {importDialog && <GroupCompanyImportDialog mode={importDialog} defaultGroupCode={groupCompanies.find((group) => group.id === activeGroupId)?.groupCode ?? ''} onClose={() => setImportDialog(null)} onImported={async () => { await Promise.all([refreshGroups(), refreshCompanies()]) }} onAction={onAction} />}
  </main>
}

function SearchBox({ value, onChange, label }: { value: string; onChange: (value: string) => void; label: string }) {
  return <label className="relative block min-w-[190px] flex-1 sm:max-w-[280px]"><span className="sr-only">{label}</span><Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" /><input value={value} onChange={(event) => onChange(event.target.value)} placeholder={label} className="h-10 w-full rounded-xl border border-slate-200 bg-white pl-10 pr-3 text-xs outline-none focus:border-cyan-500 focus:ring-4 focus:ring-cyan-500/10" /></label>
}

function LoadingRows() {
  return <div className="flex flex-col gap-3" aria-label="Loading records" aria-busy="true">{[1, 2, 3].map((item) => <div key={item} className="h-14 animate-pulse rounded-xl bg-slate-100" />)}</div>
}

function EmptyRecords({ title, message }: { title: string; message: string }) {
  return <div className="flex flex-col items-center rounded-2xl border border-dashed border-slate-200 bg-slate-50/50 px-5 py-12 text-center"><span className="flex size-11 items-center justify-center rounded-xl bg-white text-slate-400 shadow-sm"><FileText className="size-5" /></span><h3 className="mt-3 text-sm font-semibold text-[#102d4b]">{title}</h3><p className="mt-1 max-w-lg text-xs leading-5 text-slate-500">{message}</p></div>
}

function formatKey(key: string) {
  return key.replace(/([A-Z])/g, ' $1').replace(/^./, (character) => character.toUpperCase())
}
