'use client'

import { GroupCompanySelect, type PickerCompany } from '@/components/groups/group-company-select'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Download, Eye, FileText, Pencil, Plus, Printer, Search, Trash2, Upload, UserRound, X } from 'lucide-react'
import { api, Badge, Button, Card, Field, fmtDate, fmtMoney, inputClass, Message, Table, Td } from '@/components/saas/ui'
import { usePermissions } from '@/components/permissions-provider'

/** Employee management: directory, profile (documents, team, history) and department / designation masters. */

const SURFACE = 'Employee records'
const EMPLOYMENT_TYPES = ['Full-time', 'Part-time', 'Contract', 'Intern', 'Consultant', 'Temporary']
const STATUSES = ['Active', 'On leave', 'Notice period', 'Resigned', 'Terminated', 'Inactive']
const DOC_TYPES = ['Offer letter', 'Appointment letter', 'ID proof', 'Address proof', 'PAN card', 'Education certificate', 'Experience letter', 'Bank proof', 'Contract', 'Other']

type Row = Record<string, string | number | boolean | null | undefined>
type Masters = { departments: Row[]; designations: Row[]; companies: Row[] }
const pickerCompanies = (rows: Row[]): PickerCompany[] => rows.map((c) => ({ id: String(c.id), name: String(c.legal_name), code: c.company_code ? String(c.company_code) : null, groupId: c.business_group_id ? String(c.business_group_id) : null }))
type Sensitive = { canSensitiveView: boolean; canSensitiveEdit: boolean }

const FORM_FIELDS: Array<[form: string, column: string]> = [
  ['companyId', 'company_id'], ['employeeCode', 'employee_code'], ['fullName', 'full_name'], ['email', 'email'], ['mobile', 'mobile'],
  ['departmentId', 'department_id'], ['designationId', 'designation_id'], ['joiningDate', 'joining_date'], ['leavingDate', 'leaving_date'],
  ['employmentType', 'employment_type'], ['reportingManagerId', 'reporting_manager_id'], ['status', 'status'], ['pan', 'pan'],
  ['dateOfBirth', 'date_of_birth'], ['gender', 'gender'], ['address', 'address'], ['city', 'city'], ['state', 'state'], ['pinCode', 'pin_code'],
  ['emergencyContactName', 'emergency_contact_name'], ['emergencyContactRelation', 'emergency_contact_relation'], ['emergencyContactPhone', 'emergency_contact_phone'],
  ['notes', 'notes'], ['salaryCtcAnnual', 'salary_ctc_annual'], ['salaryNotes', 'salary_notes'], ['bankAccountName', 'bank_account_name'], ['bankName', 'bank_name'], ['bankIfsc', 'bank_ifsc'],
]

function toForm(row?: Row): Record<string, string> {
  const form: Record<string, string> = { employmentType: 'Full-time', status: 'Active', bankAccountNumber: '', aadhaar: '' }
  if (row) for (const [key, column] of FORM_FIELDS) form[key] = row[column] === null || row[column] === undefined ? '' : String(row[column])
  return form
}

export function EmployeeCenter() {
  const { can } = usePermissions()
  const [tab, setTab] = useState<'directory' | 'masters'>('directory')
  const [masters, setMasters] = useState<Masters>({ departments: [], designations: [], companies: [] })
  const [openId, setOpenId] = useState<string | null>(null)
  const [editing, setEditing] = useState<Row | 'new' | null>(null)
  const [refresh, setRefresh] = useState(0)

  const loadMasters = useCallback(async () => {
    const { ok, data } = await api<Masters>('/api/employees/masters')
    if (ok) setMasters(data)
  }, [])
  useEffect(() => { void loadMasters() }, [loadMasters, refresh])

  return (
    <div className="mx-auto max-w-[1500px] space-y-5 px-4 py-7 sm:px-7 lg:px-9">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="mb-1 text-[10px] font-bold uppercase tracking-[0.18em] text-primary">People</div>
          <h1 className="text-[26px] font-semibold tracking-[-0.03em] text-[#102d4b]">Employees</h1>
          <p className="text-[13px] text-slate-500">Every employee belongs to one company of this organisation. Salary, bank and Aadhaar need the separate &ldquo;Employee salary &amp; bank&rdquo; right.</p>
        </div>
        <div className="flex gap-2">
          {(['directory', 'masters'] as const).map((t) => <button key={t} onClick={() => setTab(t)} className={`h-9 rounded-lg px-3 text-xs font-semibold ${tab === t ? 'bg-[#08233f] text-white' : 'border border-slate-200 bg-white text-slate-600'}`}>{t === 'directory' ? 'Directory' : 'Departments & designations'}</button>)}
          {tab === 'directory' && can(SURFACE, 'add') && <Button onClick={() => setEditing('new')}><Plus className="size-3.5" />New employee</Button>}
        </div>
      </div>
      {tab === 'directory'
        ? <Directory masters={masters} refresh={refresh} onOpen={setOpenId} />
        : <MastersPanel masters={masters} onChanged={() => setRefresh((n) => n + 1)} />}
      {openId && <Profile id={openId} masters={masters} onClose={() => setOpenId(null)} onEdit={(row) => setEditing(row)} onChanged={() => setRefresh((n) => n + 1)} refresh={refresh} />}
      {editing && <EmployeeForm row={editing === 'new' ? undefined : editing} masters={masters} onClose={() => setEditing(null)} onSaved={(id) => { setEditing(null); setRefresh((n) => n + 1); setOpenId(id) }} />}
    </div>
  )
}

function Directory({ masters, refresh, onOpen }: { masters: Masters; refresh: number; onOpen: (id: string) => void }) {
  const { can } = usePermissions()
  const [filters, setFilters] = useState({ q: '', companyId: '', departmentId: '', designationId: '', status: '', employmentType: '' })
  const [page, setPage] = useState(1)
  const [data, setData] = useState<{ rows: Row[]; total: number; pageSize: number; counts: Row; sensitive: Sensitive } | null>(null)
  const [error, setError] = useState('')
  const query = useMemo(() => new URLSearchParams(Object.entries({ ...filters, page: String(page) }).filter(([, v]) => v)).toString(), [filters, page])

  useEffect(() => {
    let live = true
    const timer = setTimeout(async () => {
      const { ok, data: result } = await api<NonNullable<typeof data>>(`/api/employees?${query}`)
      if (!live) return
      if (ok) { setData(result); setError('') } else setError(result.error ?? 'Could not load employees.')
    }, 250)
    return () => { live = false; clearTimeout(timer) }
  }, [query, refresh])

  const set = (key: keyof typeof filters, value: string) => { setFilters((f) => ({ ...f, [key]: value })); setPage(1) }
  const download = (format: 'xlsx' | 'pdf') => { window.location.href = `/api/employees/export?${new URLSearchParams(Object.entries({ ...filters, format }).filter(([, v]) => v))}` }
  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1

  return (
    <>
      <div className="grid gap-3 sm:grid-cols-4">
        {[['Employees', data?.counts.total], ['Active', data?.counts.active], ['On leave / notice', data?.counts.attention], ['Joined this month', data?.counts.joined_this_month]].map(([label, value]) => (
          <div key={String(label)} className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm"><div className="text-[11px] font-semibold text-slate-500">{label}</div><div className="mt-1 text-2xl font-semibold text-[#102d4b]">{value ?? '—'}</div></div>
        ))}
      </div>
      <Card title="Directory" actions={<>
        {can(SURFACE, 'export') && <Button variant="secondary" onClick={() => download('xlsx')}><Download className="size-3.5" />Excel</Button>}
        {(can(SURFACE, 'print') || can(SURFACE, 'export')) && <Button variant="secondary" onClick={() => download('pdf')}><Printer className="size-3.5" />PDF</Button>}
      </>}>
        <div className="mb-4 grid items-end gap-2 md:grid-cols-7">
          <label className="relative md:col-span-2"><Search className="absolute left-2.5 top-2.5 size-4 text-slate-400" /><input aria-label="Search employees" value={filters.q} onChange={(e) => set('q', e.target.value)} placeholder="Search ID, name, email, mobile, PAN" className={`${inputClass} w-full pl-8`} /></label>
          <div className="md:col-span-2"><GroupCompanySelect companies={pickerCompanies(masters.companies)} value={filters.companyId} onChange={(id) => set('companyId', id)} allLabel="All companies" selectClass={`${inputClass} w-full`} labelClass="flex flex-col gap-1 text-[10px] font-semibold text-slate-500" /></div>
          <select aria-label="Department" value={filters.departmentId} onChange={(e) => set('departmentId', e.target.value)} className={inputClass}><option value="">All departments</option>{masters.departments.map((d) => <option key={String(d.id)} value={String(d.id)}>{d.name}</option>)}</select>
          <select aria-label="Status" value={filters.status} onChange={(e) => set('status', e.target.value)} className={inputClass}><option value="">All statuses</option>{STATUSES.map((s) => <option key={s}>{s}</option>)}</select>
          <select aria-label="Employment type" value={filters.employmentType} onChange={(e) => set('employmentType', e.target.value)} className={inputClass}><option value="">All types</option>{EMPLOYMENT_TYPES.map((s) => <option key={s}>{s}</option>)}</select>
        </div>
        {error && <Message tone="error">{error}</Message>}
        <Table head={['Employee ID', 'Name', 'Company', 'Department', 'Designation', 'Joining', 'Type', 'Manager', 'Status', ...(data?.sensitive.canSensitiveView ? ['Annual CTC'] : [])]} empty={data?.rows.length === 0}>
          {data?.rows.map((row) => (
            <tr key={String(row.id)} onClick={() => onOpen(String(row.id))} className="cursor-pointer hover:bg-cyan-50/40">
              <Td className="font-mono font-semibold">{row.employee_code}</Td>
              <Td><div className="font-semibold text-[#102d4b]">{row.full_name}</div><div className="text-[11px] text-slate-400">{row.email ?? row.mobile ?? ''}</div></Td>
              <Td>{row.company_name}</Td><Td>{row.department_name ?? '—'}</Td><Td>{row.designation_name ?? '—'}</Td>
              <Td>{row.joining_date ?? '—'}</Td><Td>{row.employment_type}</Td><Td>{row.manager_name ?? '—'}</Td><Td><Badge value={String(row.status)} /></Td>
              {data.sensitive.canSensitiveView && <Td>{fmtMoney(row.salary_ctc_annual as number | null)}</Td>}
            </tr>
          ))}
        </Table>
        <div className="mt-3 flex items-center justify-between text-xs text-slate-500">
          <span>{data ? `${data.total} employee(s)` : 'Loading…'}</span>
          <div className="flex items-center gap-2"><Button variant="secondary" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</Button><span>Page {page} of {pages}</span><Button variant="secondary" disabled={page >= pages} onClick={() => setPage(page + 1)}>Next</Button></div>
        </div>
      </Card>
    </>
  )
}

function Profile({ id, masters, onClose, onEdit, onChanged, refresh }: { id: string; masters: Masters; onClose: () => void; onEdit: (row: Row) => void; onChanged: () => void; refresh: number }) {
  const { can } = usePermissions()
  const [data, setData] = useState<{ employee: Row; documents: Row[]; reports: Row[]; activity: Array<Row & { detail: unknown }>; sensitive: Sensitive } | null>(null)
  const [tab, setTab] = useState<'profile' | 'documents' | 'team' | 'activity'>('profile')
  const [message, setMessage] = useState<{ tone: 'error' | 'ok'; text: string } | null>(null)
  const [revealed, setRevealed] = useState<Record<string, string>>({})
  const [photoVersion, setPhotoVersion] = useState(0)
  const [docType, setDocType] = useState('Other')
  const [docExpiry, setDocExpiry] = useState('')

  const load = useCallback(async () => {
    const { ok, data: result } = await api<NonNullable<typeof data>>(`/api/employees/${id}`)
    if (ok) setData(result); else setMessage({ tone: 'error', text: result.error ?? 'Could not load the employee.' })
  }, [id])
  useEffect(() => { void load() }, [load, refresh])

  const upload = async (file: File, kind: 'documents' | 'photo') => {
    const form = new FormData()
    form.set('file', file)
    if (kind === 'documents') { form.set('documentType', docType); if (docExpiry) form.set('expiryDate', docExpiry) }
    const { ok, data: result } = await api(`/api/employees/${id}/${kind}`, { method: 'POST', body: form })
    setMessage(ok ? { tone: 'ok', text: kind === 'photo' ? 'Photo updated.' : `${file.name} uploaded.` } : { tone: 'error', text: result.error ?? 'Upload failed.' })
    if (ok) { setPhotoVersion((n) => n + 1); await load() }
  }
  const removeDoc = async (doc: Row) => {
    if (!confirm(`Delete ${doc.fileName}?`)) return
    const { ok, data: result } = await api(`/api/employees/${id}/documents?docId=${doc.id}`, { method: 'DELETE' })
    setMessage(ok ? { tone: 'ok', text: 'Document deleted.' } : { tone: 'error', text: result.error ?? 'Delete failed.' })
    if (ok) await load()
  }
  const reveal = async (field: 'aadhaar' | 'bank') => {
    const { ok, data: result } = await api<{ value: string | null }>(`/api/employees/${id}/reveal`, { method: 'POST', json: { field } })
    if (ok) setRevealed((r) => ({ ...r, [field]: result.value ?? 'Not saved' })); else setMessage({ tone: 'error', text: result.error ?? 'Not allowed.' })
  }
  const remove = async () => {
    if (!data || !confirm(`Delete ${data.employee.full_name} (${data.employee.employee_code}) and all their documents? This cannot be undone.`)) return
    const { ok, data: result } = await api(`/api/employees/${id}`, { method: 'DELETE' })
    if (ok) { onChanged(); onClose() } else setMessage({ tone: 'error', text: result.error ?? 'Delete failed.' })
  }

  const e = data?.employee
  const item = (label: string, value: React.ReactNode) => <div><div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">{label}</div><div className="mt-0.5 text-sm text-slate-800">{value === null || value === undefined || value === '' ? '—' : value}</div></div>

  return (
    <div className="fixed inset-0 z-40 flex justify-end bg-[#08233f]/30" onClick={onClose}>
      <aside role="dialog" aria-label="Employee profile" className="h-full w-full max-w-3xl overflow-y-auto bg-slate-50 shadow-2xl" onClick={(ev) => ev.stopPropagation()}>
        <div className="sticky top-0 z-10 flex items-center justify-between border-b border-slate-200 bg-white px-6 py-4">
          <div className="flex items-center gap-4">
            <div className="relative size-14 overflow-hidden rounded-full bg-slate-100">
              {e?.photo_path ? <img src={`/api/employees/${id}/photo?v=${photoVersion}`} alt="" className="size-full object-cover" /> : <UserRound className="m-3 size-8 text-slate-300" />}
            </div>
            <div><div className="font-mono text-xs text-slate-400">{e?.employee_code}</div><div className="text-lg font-semibold text-[#102d4b]">{e?.full_name ?? 'Loading…'}</div><div className="text-xs text-slate-500">{[e?.designation_name, e?.department_name, e?.company_name].filter(Boolean).join(' · ')}</div></div>
          </div>
          <div className="flex gap-2">
            {e && can(SURFACE, 'edit') && <Button variant="secondary" onClick={() => onEdit(e)}><Pencil className="size-3.5" />Edit</Button>}
            {e && can(SURFACE, 'delete') && <Button variant="danger" onClick={remove}><Trash2 className="size-3.5" />Delete</Button>}
            <button aria-label="Close" onClick={onClose} className="rounded-lg p-2 text-slate-400 hover:bg-slate-100"><X className="size-4" /></button>
          </div>
        </div>
        <div className="space-y-4 p-6">
          {message && <Message tone={message.tone}>{message.text}</Message>}
          <div className="flex gap-1 border-b border-slate-200">
            {(['profile', 'documents', 'team', 'activity'] as const).map((t) => <button key={t} onClick={() => setTab(t)} className={`px-3 py-2 text-xs font-semibold capitalize ${tab === t ? 'border-b-2 border-primary text-primary' : 'text-slate-500'}`}>{t === 'activity' ? 'History' : t}{t === 'documents' && data ? ` (${data.documents.length})` : ''}</button>)}
          </div>
          {e && tab === 'profile' && <>
            <Card title="Employment"><div className="grid gap-4 sm:grid-cols-3">
              {item('Status', <Badge value={String(e.status)} />)}{item('Employment type', e.employment_type)}{item('Joining date', e.joining_date)}
              {item('Leaving date', e.leaving_date)}{item('Reporting manager', e.manager_name ? `${e.manager_name} (${e.manager_code})` : null)}{item('Company', e.company_name)}
            </div></Card>
            <Card title="Contact & personal"><div className="grid gap-4 sm:grid-cols-3">
              {item('Email', e.email)}{item('Mobile', e.mobile)}{item('PAN', e.pan)}{item('Date of birth', e.date_of_birth)}{item('Gender', e.gender)}
              {item('Address', [e.address, e.city, e.state, e.pin_code].filter(Boolean).join(', '))}
              {item('Emergency contact', e.emergency_contact_name ? `${e.emergency_contact_name}${e.emergency_contact_relation ? ` (${e.emergency_contact_relation})` : ''} ${e.emergency_contact_phone ?? ''}` : null)}
              {item('Notes', e.notes)}
            </div>
            {can(SURFACE, 'edit') && <label className="mt-4 inline-flex cursor-pointer items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700"><Upload className="size-3.5" />Change photo<input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={(ev) => ev.target.files?.[0] && upload(ev.target.files[0], 'photo')} /></label>}
            </Card>
            <Card title="Salary, bank & Aadhaar">
              {e.sensitiveHidden ? <Message tone="info">You do not have the &ldquo;Employee salary &amp; bank&rdquo; right, so these fields are hidden.</Message> : <div className="grid gap-4 sm:grid-cols-3">
                {item('Annual CTC', fmtMoney(e.salary_ctc_annual as number | null, String(e.salary_currency ?? 'INR')))}{item('Salary notes', e.salary_notes)}{item('Bank', e.bank_name)}
                {item('Account name', e.bank_account_name)}{item('IFSC', e.bank_ifsc)}
                {item('Account number', <span className="inline-flex items-center gap-2 font-mono">{revealed.bank ?? e.bank_account_masked ?? '—'}{e.bank_account_masked && !revealed.bank && data?.sensitive.canSensitiveEdit && <button title="Show full number (recorded in history)" onClick={() => reveal('bank')} className="text-primary"><Eye className="size-3.5" /></button>}</span>)}
                {item('Aadhaar', <span className="inline-flex items-center gap-2 font-mono">{revealed.aadhaar ?? e.aadhaar_masked ?? '—'}{e.aadhaar_masked && !revealed.aadhaar && data?.sensitive.canSensitiveEdit && <button title="Show full number (recorded in history)" onClick={() => reveal('aadhaar')} className="text-primary"><Eye className="size-3.5" /></button>}</span>)}
              </div>}
            </Card>
          </>}
          {data && tab === 'documents' && <Card title="Documents">
            {can(SURFACE, 'edit') && <div className="mb-4 flex flex-wrap items-end gap-2">
              <Field label="Document type"><select value={docType} onChange={(ev) => setDocType(ev.target.value)} className={inputClass}>{DOC_TYPES.map((t) => <option key={t}>{t}</option>)}</select></Field>
              <Field label="Expiry (optional)"><input type="date" value={docExpiry} onChange={(ev) => setDocExpiry(ev.target.value)} className={inputClass} /></Field>
              <label className="inline-flex h-9 cursor-pointer items-center gap-2 rounded-lg bg-primary px-3 text-xs font-semibold text-white"><Upload className="size-3.5" />Upload<input type="file" className="sr-only" onChange={(ev) => { const f = ev.target.files?.[0]; ev.target.value = ''; if (f) void upload(f, 'documents') }} /></label>
              <span className="text-[11px] text-slate-400">PDF, images, Word, Excel or text · up to 15 MB</span>
            </div>}
            <Table head={['Type', 'File', 'Size', 'Expiry', 'Uploaded', '']} empty={data.documents.length === 0}>
              {data.documents.map((doc) => <tr key={String(doc.id)}>
                <Td>{doc.documentType}</Td><Td><a className="inline-flex items-center gap-1 text-primary hover:underline" href={`/api/employees/${id}/documents?docId=${doc.id}`}><FileText className="size-3.5" />{doc.fileName}</a></Td>
                <Td>{Math.ceil(Number(doc.size) / 1024)} KB</Td><Td>{doc.expiryDate ?? '—'}</Td><Td>{fmtDate(String(doc.uploadedAt))}<div className="text-[11px] text-slate-400">{doc.uploadedBy}</div></Td>
                <Td>{can(SURFACE, 'delete') && <button aria-label={`Delete ${doc.fileName}`} onClick={() => removeDoc(doc)} className="text-red-600"><Trash2 className="size-3.5" /></button>}</Td>
              </tr>)}
            </Table>
          </Card>}
          {data && tab === 'team' && <Card title="Direct reports"><Table head={['Employee ID', 'Name', 'Status']} empty={data.reports.length === 0}>{data.reports.map((r) => <tr key={String(r.id)}><Td className="font-mono">{r.employee_code}</Td><Td>{r.full_name}</Td><Td><Badge value={String(r.status)} /></Td></tr>)}</Table></Card>}
          {data && tab === 'activity' && <Card title="History"><Table head={['When', 'Action', 'By', 'Detail']} empty={data.activity.length === 0}>{data.activity.map((a, i) => <tr key={i}><Td>{fmtDate(String(a.createdAt))}</Td><Td className="font-semibold">{String(a.action).replace(/_/g, ' ')}</Td><Td>{a.actor}</Td><Td className="max-w-[320px] break-words font-mono text-[11px]">{a.detail ? JSON.stringify(a.detail) : ''}</Td></tr>)}</Table></Card>}
          {!masters.companies.length && <span className="sr-only">No companies</span>}
        </div>
      </aside>
    </div>
  )
}

function EmployeeForm({ row, masters, onClose, onSaved }: { row?: Row; masters: Masters; onClose: () => void; onSaved: (id: string) => void }) {
  const [form, setForm] = useState(() => toForm(row))
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const [managers, setManagers] = useState<Row[]>([])
  const [sensitive, setSensitive] = useState<Sensitive>({ canSensitiveView: false, canSensitiveEdit: false })

  useEffect(() => {
    void api<{ rows: Row[]; sensitive: Sensitive }>('/api/employees?pageSize=500&sort=name').then(({ ok, data }) => {
      if (ok) { setManagers(data.rows.filter((m) => m.id !== row?.id)); setSensitive(data.sensitive) }
    })
  }, [row?.id])

  const set = (key: string) => (ev: { target: { value: string } }) => setForm((f) => ({ ...f, [key]: ev.target.value }))
  const input = (key: string, label: string, props: Record<string, unknown> = {}) => (
    <Field label={label}><input value={form[key] ?? ''} onChange={set(key)} className={`${inputClass} ${errors[key] ? 'border-red-400' : ''}`} {...props} />{errors[key] && <span className="text-[11px] font-normal text-red-600">{errors[key]}</span>}</Field>
  )
  const select = (key: string, label: string, options: Array<[string, string]>, blank = '—') => (
    <Field label={label}><select value={form[key] ?? ''} onChange={set(key)} className={`${inputClass} ${errors[key] ? 'border-red-400' : ''}`}>{blank && <option value="">{blank}</option>}{options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>{errors[key] && <span className="text-[11px] font-normal text-red-600">{errors[key]}</span>}</Field>
  )

  const save = async () => {
    setSaving(true); setError(''); setErrors({})
    const { ok, data } = await api<{ id?: string; fields?: Record<string, string> }>(row ? `/api/employees/${row.id}` : '/api/employees', { method: row ? 'PATCH' : 'POST', json: form })
    setSaving(false)
    if (ok) return onSaved(String(row?.id ?? data.id))
    setError(data.error ?? 'Could not save.')
    if (data.fields) setErrors(data.fields)
  }

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-[#08233f]/40 p-4" onClick={onClose}>
      <div role="dialog" aria-label={row ? 'Edit employee' : 'New employee'} className="w-full max-w-4xl rounded-2xl bg-white shadow-2xl" onClick={(ev) => ev.stopPropagation()}>
        <div className="flex items-center justify-between border-b border-slate-100 px-6 py-4"><h2 className="text-base font-bold text-[#102d4b]">{row ? `Edit ${row.full_name}` : 'New employee'}</h2><button aria-label="Close" onClick={onClose} className="rounded-lg p-2 text-slate-400 hover:bg-slate-100"><X className="size-4" /></button></div>
        <div className="max-h-[70vh] space-y-6 overflow-y-auto px-6 py-5">
          {error && <Message tone="error">{error}</Message>}
          <section><h3 className="mb-3 text-xs font-bold uppercase tracking-wider text-slate-400">Employment</h3><div className="grid gap-3 md:grid-cols-3">
            <div className="md:col-span-2">
              <GroupCompanySelect companies={pickerCompanies(masters.companies)} value={form.companyId ?? ''} onChange={(id) => setForm((f) => ({ ...f, companyId: id }))} required selectClass={`${inputClass} w-full ${errors.companyId ? 'border-red-400' : ''}`} labelClass="flex flex-col gap-1.5 text-xs font-semibold text-slate-600" />
              {errors.companyId && <span className="text-[11px] font-normal text-red-600">{errors.companyId}</span>}
            </div>
            {input('employeeCode', 'Employee ID *')}{input('fullName', 'Full name *')}
            {select('departmentId', 'Department', masters.departments.filter((d) => d.is_active || d.id === form.departmentId).map((d) => [String(d.id), String(d.name)]))}
            {select('designationId', 'Designation', masters.designations.filter((d) => d.is_active || d.id === form.designationId).map((d) => [String(d.id), String(d.name)]))}
            {select('reportingManagerId', 'Reporting manager', managers.map((m) => [String(m.id), `${m.full_name} (${m.employee_code})`]))}
            {input('joiningDate', 'Joining date', { type: 'date' })}{input('leavingDate', 'Leaving date', { type: 'date' })}
            {select('employmentType', 'Employment type', EMPLOYMENT_TYPES.map((t) => [t, t]), '')}{select('status', 'Status', STATUSES.map((t) => [t, t]), '')}
          </div></section>
          <section><h3 className="mb-3 text-xs font-bold uppercase tracking-wider text-slate-400">Contact & personal</h3><div className="grid gap-3 md:grid-cols-3">
            {input('email', 'Email', { type: 'email' })}{input('mobile', 'Mobile')}{input('pan', 'PAN', { placeholder: 'AAAAA9999A' })}
            {input('dateOfBirth', 'Date of birth', { type: 'date' })}{select('gender', 'Gender', [['Male', 'Male'], ['Female', 'Female'], ['Other', 'Other']])}{input('address', 'Address')}
            {input('city', 'City')}{input('state', 'State')}{input('pinCode', 'PIN code')}
            {input('emergencyContactName', 'Emergency contact')}{input('emergencyContactRelation', 'Relation')}{input('emergencyContactPhone', 'Emergency phone')}
          </div><div className="mt-3">{input('notes', 'Notes')}</div></section>
          <section><h3 className="mb-3 text-xs font-bold uppercase tracking-wider text-slate-400">Salary, bank & Aadhaar</h3>
            {sensitive.canSensitiveEdit ? <div className="grid gap-3 md:grid-cols-3">
              {input('salaryCtcAnnual', 'Annual CTC (INR)', { inputMode: 'decimal' })}{input('salaryNotes', 'Salary notes')}{input('bankName', 'Bank name')}
              {input('bankAccountName', 'Account holder name')}{input('bankIfsc', 'IFSC', { placeholder: 'ABCD0123456' })}
              {input('bankAccountNumber', 'Account number', { placeholder: row?.bank_account_masked ? `Saved: ${row.bank_account_masked} — leave blank to keep` : '', autoComplete: 'off' })}
              {input('aadhaar', 'Aadhaar (only if required)', { placeholder: row?.aadhaar_masked ? `Saved: ${row.aadhaar_masked} — leave blank to keep` : '12 digits', autoComplete: 'off' })}
              <p className="text-[11px] text-slate-400 md:col-span-2">Account number and Aadhaar are stored encrypted and shown masked. Showing the full number is recorded in the employee&apos;s history.</p>
            </div> : <Message tone="info">You need Edit on &ldquo;Employee salary &amp; bank&rdquo; to change these fields. Saved values are kept as they are.</Message>}
          </section>
        </div>
        <div className="flex justify-end gap-2 border-t border-slate-100 px-6 py-4"><Button variant="secondary" onClick={onClose}>Cancel</Button><Button onClick={save} disabled={saving}>{saving ? 'Saving…' : 'Save employee'}</Button></div>
      </div>
    </div>
  )
}

function MastersPanel({ masters, onChanged }: { masters: Masters; onChanged: () => void }) {
  const { can } = usePermissions()
  const [message, setMessage] = useState<{ tone: 'error' | 'ok'; text: string } | null>(null)
  const [draft, setDraft] = useState<{ kind: 'department' | 'designation'; id?: string; code: string; name: string; description?: string; level?: string; isActive: boolean } | null>(null)

  const save = async () => {
    if (!draft) return
    const { ok, data } = await api('/api/employees/masters', { method: draft.id ? 'PATCH' : 'POST', json: { ...draft, level: draft.level || null } })
    setMessage(ok ? { tone: 'ok', text: `${draft.name} saved.` } : { tone: 'error', text: data.error ?? 'Could not save.' })
    if (ok) { setDraft(null); onChanged() }
  }
  const remove = async (kind: 'department' | 'designation', row: Row) => {
    if (!confirm(`Delete ${row.name}?`)) return
    const { ok, data } = await api(`/api/employees/masters?kind=${kind}&id=${row.id}`, { method: 'DELETE' })
    setMessage(ok ? { tone: 'ok', text: `${row.name} deleted.` } : { tone: 'error', text: data.error ?? 'Could not delete.' })
    if (ok) onChanged()
  }

  const list = (kind: 'department' | 'designation', rows: Row[]) => (
    <Card title={kind === 'department' ? 'Departments' : 'Designations'} actions={can(SURFACE, 'add') && <Button onClick={() => setDraft({ kind, code: '', name: '', isActive: true })}><Plus className="size-3.5" />Add</Button>}>
      <Table head={['Code', 'Name', kind === 'department' ? 'Description' : 'Level', 'Employees', 'Status', '']} empty={rows.length === 0}>
        {rows.map((r) => <tr key={String(r.id)}>
          <Td className="font-mono">{r.code}</Td><Td className="font-semibold">{r.name}</Td><Td>{kind === 'department' ? r.description ?? '—' : r.level ?? '—'}</Td><Td>{r.employees}</Td><Td><Badge value={r.is_active ? 'Active' : 'Inactive'} /></Td>
          <Td><div className="flex gap-2">
            {can(SURFACE, 'edit') && <button aria-label={`Edit ${r.name}`} onClick={() => setDraft({ kind, id: String(r.id), code: String(r.code), name: String(r.name), description: String(r.description ?? ''), level: r.level === null || r.level === undefined ? '' : String(r.level), isActive: Boolean(r.is_active) })} className="text-primary"><Pencil className="size-3.5" /></button>}
            {can(SURFACE, 'delete') && <button aria-label={`Delete ${r.name}`} onClick={() => remove(kind, r)} className="text-red-600"><Trash2 className="size-3.5" /></button>}
          </div></Td>
        </tr>)}
      </Table>
    </Card>
  )

  return (
    <div className="space-y-4">
      {message && <Message tone={message.tone}>{message.text}</Message>}
      {draft && <Card title={`${draft.id ? 'Edit' : 'New'} ${draft.kind}`}><div className="grid items-end gap-3 md:grid-cols-5">
        <Field label="Code *"><input value={draft.code} onChange={(e) => setDraft({ ...draft, code: e.target.value })} className={inputClass} /></Field>
        <Field label="Name *"><input value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} className={inputClass} /></Field>
        {draft.kind === 'department'
          ? <Field label="Description"><input value={draft.description ?? ''} onChange={(e) => setDraft({ ...draft, description: e.target.value })} className={inputClass} /></Field>
          : <Field label="Level (0-99)"><input value={draft.level ?? ''} onChange={(e) => setDraft({ ...draft, level: e.target.value })} className={inputClass} inputMode="numeric" /></Field>}
        <label className="flex h-9 items-center gap-2 text-xs font-semibold text-slate-600"><input type="checkbox" checked={draft.isActive} onChange={(e) => setDraft({ ...draft, isActive: e.target.checked })} />Active</label>
        <div className="flex gap-2"><Button onClick={save}>Save</Button><Button variant="secondary" onClick={() => setDraft(null)}>Cancel</Button></div>
      </div></Card>}
      <div className="grid gap-4 xl:grid-cols-2">{list('department', masters.departments)}{list('designation', masters.designations)}</div>
    </div>
  )
}
