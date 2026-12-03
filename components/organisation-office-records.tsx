'use client'

import { useMemo, useState, type FormEvent } from 'react'
import useSWR from 'swr'
import { Building2, Check, CircleAlert, LoaderCircle, Pencil, Plus, ReceiptIndianRupee, Trash2, X } from 'lucide-react'
import { organizationSections, type MasterField, type OrganizationSection } from '@/lib/organization-master-definitions'

type MasterRecord = { id: string; title: string; status: string; data: Record<string, unknown>; createdAt: string; updatedAt: string }
type RecordsResponse = { records: MasterRecord[] }
type RecordKind = 'addresses' | 'registrations'

const definitions = Object.fromEntries(organizationSections.map((section) => [section.key, section])) as Record<string, OrganizationSection>
const officeSection = definitions.addresses
const registrationSection = definitions.registrations

async function fetcher<T,>(url: string): Promise<T> {
  const response = await fetch(url)
  const body = await response.json().catch(() => null)
  if (!response.ok) throw new Error(body?.error ?? 'Unable to load office records.')
  return body as T
}

function emptyValues(section: OrganizationSection) {
  return Object.fromEntries(section.fields.map((field) => [field.key, ''])) as Record<string, string>
}

function InputField({ field, id, value, onChange, offices }: { field: MasterField; id: string; value: string; onChange: (value: string) => void; offices: MasterRecord[] }) {
  const className = 'mt-1.5 min-h-10 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 outline-none focus:border-cyan-500 focus:ring-4 focus:ring-cyan-500/10'
  const common = { id, value, required: field.required, maxLength: field.maxLength, onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => onChange(event.target.value) }
  return <div className={field.type === 'textarea' ? 'md:col-span-2' : ''}>
    <label htmlFor={id} className="block text-xs font-semibold text-slate-700">{field.label}{field.required && <span className="ml-1 text-rose-600" aria-hidden="true">*</span>}</label>
    {field.key === 'officeCode' ? <select {...common} className={className}><option value="">No linked office</option>{offices.map((office) => <option key={office.id} value={String(office.data.branchCode)}>{String(office.data.officeName || office.title)} · {String(office.data.branchCode)}</option>)}</select> : field.type === 'textarea' ? <textarea {...common} className={`${className} min-h-20 resize-y`} /> : field.type === 'select' ? <select {...common} className={className}><option value="">Select {field.label.toLowerCase()}</option>{field.options?.map((option) => <option key={option} value={option}>{option}</option>)}</select> : <input {...common} type={field.type === 'number' || field.type === 'percent' ? 'number' : field.type} min={field.type === 'number' || field.type === 'percent' ? 0 : undefined} max={field.type === 'percent' ? 100 : undefined} step={field.type === 'number' || field.type === 'percent' ? 'any' : undefined} placeholder={field.placeholder} className={className} />}
  </div>
}

function formatAddress(data: Record<string, unknown>) {
  return [data.addressLine1, data.addressLine2, data.buildingUnit, data.streetLocality, data.city, data.state, data.postalCode, data.country].filter((value) => typeof value === 'string' && value.trim()).join(', ')
}

export function OrganisationOfficeRecords({ organizationId, onAction }: { organizationId: string; onAction: (message: string) => void }) {
  const officeKey = `/api/organization-master?resource=records&organizationId=${encodeURIComponent(organizationId)}&section=addresses`
  const registrationKey = `/api/organization-master?resource=records&organizationId=${encodeURIComponent(organizationId)}&section=registrations`
  const { data: officeResponse, error: officeError, isLoading: officesLoading, mutate: refreshOffices } = useSWR<RecordsResponse>(officeKey, fetcher)
  const { data: registrationResponse, error: registrationError, isLoading: registrationsLoading, mutate: refreshRegistrations } = useSWR<RecordsResponse>(registrationKey, fetcher)
  const offices = officeResponse?.records ?? []
  const registrations = registrationResponse?.records ?? []
  const [kind, setKind] = useState<RecordKind | null>(null)
  const [editing, setEditing] = useState<MasterRecord | null>(null)
  const [values, setValues] = useState<Record<string, string>>({})
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const [deleting, setDeleting] = useState('')
  const section = kind ? definitions[kind] : null

  const officeChoices = useMemo(() => offices.filter((office) => Boolean(office.data.branchCode)), [offices])

  function openForm(nextKind: RecordKind, record?: MasterRecord) {
    setKind(nextKind)
    setEditing(record ?? null)
    const next = emptyValues(definitions[nextKind])
    for (const field of definitions[nextKind].fields) {
      const current = record?.data[field.key]
      if (current !== undefined && current !== null) next[field.key] = String(current)
    }
    if (!record && nextKind === 'addresses') Object.assign(next, { addressType: 'Branch office', country: 'India', verificationStatus: 'Pending' })
    if (!record && nextKind === 'registrations') Object.assign(next, { verificationStatus: 'Pending' })
    setValues(next)
    setError('')
  }

  function closeForm() {
    setKind(null)
    setEditing(null)
    setValues({})
    setError('')
  }

  async function saveRecord(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!section) return
    setSaving(true)
    setError('')
    try {
      const response = await fetch('/api/organization-master', {
        method: editing ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ resource: 'records', organizationId, section: section.key, ...(editing ? { id: editing.id } : {}), data: values }),
      })
      const body = await response.json().catch(() => null)
      if (!response.ok) {
        const fieldErrors = Object.values(body?.details?.fieldErrors ?? {}).flat().filter(Boolean)
        setError(fieldErrors.slice(0, 3).join(' ') || body?.error || 'Unable to save this record.')
        return
      }
      closeForm()
      await Promise.all([refreshOffices(), refreshRegistrations()])
      onAction(`${section.label} record ${editing ? 'updated' : 'saved'} successfully.`)
    } catch {
      setError('Could not reach the server. Please retry.')
    } finally {
      setSaving(false)
    }
  }

  async function deleteRecord(record: MasterRecord, recordKind: RecordKind) {
    const recordSection = definitions[recordKind]
    if (!window.confirm(`Delete “${record.title}”? This change will be recorded in the audit trail.`)) return
    setDeleting(record.id)
    try {
      const params = new URLSearchParams({ resource: 'records', id: record.id, organizationId, section: recordKind })
      const response = await fetch(`/api/organization-master?${params}`, { method: 'DELETE' })
      const body = await response.json().catch(() => null)
      if (!response.ok) {
        onAction(body?.error ?? `Unable to remove ${recordSection.label.toLowerCase()} record.`)
        return
      }
      await Promise.all([refreshOffices(), refreshRegistrations()])
      onAction(`${record.title} removed. The change was recorded in the audit trail.`)
    } catch {
      onAction('Could not reach the server. Please retry.')
    } finally {
      setDeleting('')
    }
  }

  return <section className="mt-6 space-y-5 border-t border-slate-200 pt-6" aria-labelledby="office-records-title">
    <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end"><div><p className="text-[10px] font-bold uppercase tracking-[0.16em] text-primary">Addresses & statutory details</p><h3 id="office-records-title" className="mt-1 text-lg font-semibold tracking-tight text-[#102d4b]">Head office & branch register</h3><p className="mt-1 max-w-3xl text-xs leading-5 text-slate-500">Maintain each location and its jurisdiction-specific GST, PAN, TAN and other registrations in this profile. Linked statutory records follow the saved branch code.</p></div><div className="flex flex-wrap gap-2"><button type="button" onClick={() => openForm('addresses')} className="inline-flex h-9 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:border-cyan-200 hover:text-primary"><Plus className="size-3.5" />Add office</button><button type="button" onClick={() => openForm('registrations')} className="inline-flex h-9 items-center gap-2 rounded-xl bg-primary px-3 text-xs font-semibold text-white hover:bg-cyan-700"><Plus className="size-3.5" />Add statutory detail</button></div></div>

    {(officeError || registrationError) && <div role="alert" className="flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800"><CircleAlert className="size-4 shrink-0" />{officeError?.message ?? registrationError?.message}</div>}

    {section && <form onSubmit={saveRecord} className="rounded-2xl border border-cyan-200 bg-cyan-50/30 p-4 sm:p-5">
      <div className="mb-4 flex items-start justify-between gap-3"><div><p className="text-[10px] font-bold uppercase tracking-[0.14em] text-primary">{kind === 'addresses' ? 'Office details' : 'Jurisdiction registration'}</p><h4 className="mt-1 text-sm font-semibold text-[#102d4b]">{editing ? 'Edit' : 'Add'} {kind === 'addresses' ? 'office / branch' : 'statutory record'}</h4><p className="mt-1 text-[11px] text-slate-500">Required fields and Indian statutory number formats are checked before the record is saved.</p></div><button type="button" onClick={closeForm} className="rounded-lg p-2 text-slate-500 hover:bg-white" aria-label="Close office form"><X className="size-4" /></button></div>
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{section.fields.map((field) => <InputField key={field.key} field={field} id={`office-${kind}-${field.key}`} value={values[field.key] ?? ''} offices={officeChoices} onChange={(value) => setValues((current) => ({ ...current, [field.key]: ['gstin', 'pan', 'tan', 'registrationNumber', 'branchCode', 'officeCode'].includes(field.key) ? value.toUpperCase() : value }))} />)}</div>
      {error && <p role="alert" className="mt-4 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">{error}</p>}
      <div className="mt-5 flex flex-col-reverse gap-2 border-t border-cyan-100 pt-4 sm:flex-row sm:justify-end"><button type="button" onClick={closeForm} className="h-10 rounded-xl border border-slate-200 bg-white px-4 text-xs font-semibold text-slate-600">Cancel</button><button type="submit" disabled={saving} className="inline-flex h-10 items-center justify-center gap-2 rounded-xl bg-[#08233f] px-5 text-xs font-semibold text-white disabled:cursor-not-allowed disabled:opacity-60">{saving ? <LoaderCircle className="size-4 animate-spin" /> : <Check className="size-4" />}{saving ? 'Saving…' : editing ? 'Save changes' : 'Save record'}</button></div>
    </form>}

    <div className="grid gap-5 xl:grid-cols-2">
      <section className="overflow-hidden rounded-2xl border border-slate-200" aria-labelledby="offices-table-title"><div className="flex items-center justify-between border-b border-slate-100 px-4 py-3"><div className="flex items-center gap-2"><Building2 className="size-4 text-primary" /><h4 id="offices-table-title" className="text-xs font-semibold text-[#102d4b]">Offices & branches</h4></div><span className="text-[10px] text-slate-400">{offices.length} records</span></div>{officesLoading ? <div className="p-4 text-xs text-slate-500" aria-live="polite">Loading offices…</div> : offices.length ? <div className="overflow-x-auto"><table className="w-full min-w-[590px] text-left"><thead className="bg-slate-50 text-[10px] font-bold uppercase tracking-wide text-slate-500"><tr><th className="px-3 py-2.5">Office / code</th><th className="px-3 py-2.5">Address / jurisdiction</th><th className="px-3 py-2.5">Effective from</th><th className="px-3 py-2.5 text-right">Actions</th></tr></thead><tbody>{offices.map((office) => <tr key={office.id} className="border-t border-slate-100 align-top"><td className="px-3 py-3"><p className="text-xs font-semibold text-[#102d4b]">{String(office.data.officeName || office.title)}</p><p className="mt-1 text-[10px] text-slate-500">{String(office.data.addressType || 'Office')} · {String(office.data.branchCode || 'No branch code')}</p></td><td className="max-w-[260px] px-3 py-3"><p className="text-[11px] leading-5 text-slate-600">{formatAddress(office.data) || 'Address not provided'}</p><p className="mt-1 text-[10px] text-slate-400">{String(office.data.verificationStatus || office.status)}</p></td><td className="px-3 py-3 text-[10px] text-slate-500">{String(office.data.effectiveFrom || '—')}</td><td className="px-3 py-3"><div className="flex justify-end gap-1"><button type="button" onClick={() => openForm('addresses', office)} className="rounded-lg p-2 text-slate-500 hover:bg-cyan-50 hover:text-primary" aria-label={`Edit ${office.title}`}><Pencil className="size-3.5" /></button><button type="button" onClick={() => deleteRecord(office, 'addresses')} disabled={deleting === office.id} className="rounded-lg p-2 text-slate-400 hover:bg-rose-50 hover:text-rose-700" aria-label={`Delete ${office.title}`}><Trash2 className="size-3.5" /></button></div></td></tr>)}</tbody></table></div> : <div className="px-4 py-7 text-center"><p className="text-xs font-semibold text-[#102d4b]">No office records</p><p className="mt-1 text-[11px] text-slate-500">Add your head office and branches here.</p></div>}</section>

      <section className="overflow-hidden rounded-2xl border border-slate-200" aria-labelledby="registrations-table-title"><div className="flex items-center justify-between border-b border-slate-100 px-4 py-3"><div className="flex items-center gap-2"><ReceiptIndianRupee className="size-4 text-primary" /><h4 id="registrations-table-title" className="text-xs font-semibold text-[#102d4b]">Statutory registrations by jurisdiction</h4></div><span className="text-[10px] text-slate-400">{registrations.length} records</span></div>{registrationsLoading ? <div className="p-4 text-xs text-slate-500" aria-live="polite">Loading registrations…</div> : registrations.length ? <div className="overflow-x-auto"><table className="w-full min-w-[540px] text-left"><thead className="bg-slate-50 text-[10px] font-bold uppercase tracking-wide text-slate-500"><tr><th className="px-3 py-2.5">Registration</th><th className="px-3 py-2.5">State / office</th><th className="px-3 py-2.5">Verification</th><th className="px-3 py-2.5 text-right">Actions</th></tr></thead><tbody>{registrations.map((record) => { const linkedOffice = offices.find((office) => String(office.data.branchCode || '').toLowerCase() === String(record.data.officeCode || '').toLowerCase()); return <tr key={record.id} className="border-t border-slate-100 align-top"><td className="px-3 py-3"><p className="text-xs font-semibold text-[#102d4b]">{String(record.data.registrationType || record.title)}</p><p className="mt-1 break-all font-mono text-[10px] text-slate-600">{String(record.data.registrationNumber || '—')}</p></td><td className="px-3 py-3"><p className="text-[11px] text-slate-600">{String(record.data.state || 'All India / not specified')}</p><p className="mt-1 text-[10px] text-slate-400">{linkedOffice ? `${String(linkedOffice.data.officeName || linkedOffice.title)} · ${String(record.data.officeCode)}` : record.data.officeCode ? `Office ${String(record.data.officeCode)}` : 'Company-wide'}</p></td><td className="px-3 py-3 text-[10px] text-slate-500">{String(record.data.verificationStatus || record.status)}</td><td className="px-3 py-3"><div className="flex justify-end gap-1"><button type="button" onClick={() => openForm('registrations', record)} className="rounded-lg p-2 text-slate-500 hover:bg-cyan-50 hover:text-primary" aria-label={`Edit ${record.title}`}><Pencil className="size-3.5" /></button><button type="button" onClick={() => deleteRecord(record, 'registrations')} disabled={deleting === record.id} className="rounded-lg p-2 text-slate-400 hover:bg-rose-50 hover:text-rose-700" aria-label={`Delete ${record.title}`}><Trash2 className="size-3.5" /></button></div></td></tr> })}</tbody></table></div> : <div className="px-4 py-7 text-center"><p className="text-xs font-semibold text-[#102d4b]">No statutory detail records</p><p className="mt-1 text-[11px] text-slate-500">Add GST, PAN, TAN or other jurisdiction-specific identifiers.</p></div>}</section>
    </div>
  </section>
}
