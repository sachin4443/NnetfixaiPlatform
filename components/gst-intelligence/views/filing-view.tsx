'use client'

import { useState } from 'react'
import useSWR from 'swr'
import { FileCheck2, ShieldAlert } from 'lucide-react'
import { Button, Card, CardHeader, Field, ViewHeader, formatAmount, formatDate, inputClass } from '../primitives'
import type { Lookups } from '../record-grid'
import { postGst } from './shared'
import { Outcome, Pill, SimpleTable, fileInputClass } from './bits'

const FORMS = ['GSTR-1', 'GSTR-1A', 'GSTR-3B', 'GSTR-4', 'CMP-08', 'GSTR-5', 'GSTR-6', 'GSTR-7', 'GSTR-8', 'GSTR-9', 'GSTR-9C', 'GSTR-10', 'ITC-04']
const TYPES: [string, string][] = [['RETURN_ACKNOWLEDGEMENT', 'Return acknowledgement (ARN)'], ['FILED_RETURN_COPY', 'Copy of the filed return'], ['PAYMENT_CHALLAN', 'Payment challan (PMT-06)'], ['OTHER', 'Other proof']]
type Evidence = { id: string; company: string; evidence_type: string; form: string | null; tax_period: string | null; arn: string | null; challan_cin: string | null; cpin: string | null; amount: string | null; filed_on: string | null; file_name: string | null; text_arn: string | null; arn_matches: boolean | null; filed_by: string | null; recorded_by: string; created_at: string; return_status: string | null }

const fetcher = (url: string) => fetch(url, { cache: 'no-store' }).then(async (response) => { const body = await response.json(); if (!response.ok) throw new Error(body?.error ?? 'Request failed'); return body })

/** Menu 08 — Filing evidence: proof of returns filed and tax paid on the GST portal. */
export function FilingEvidence({ companyId, lookups, onNotice, onRefresh }: { companyId: string | null; lookups: Lookups; onNotice: (message: string) => void; onRefresh: () => void }) {
  const companies = lookups.company ?? []
  const key = `/api/gst-intelligence/filings${companyId ? `?companyId=${companyId}` : ''}`
  const { data, mutate } = useSWR<{ rows: Evidence[] }>(key, fetcher)
  const [form, setForm] = useState({ companyId: companyId ?? '', evidenceType: 'RETURN_ACKNOWLEDGEMENT', form: 'GSTR-3B', taxPeriod: '', arn: '', filedOn: '', filedBy: '', cpin: '', challanCin: '', amount: '', notes: '' })
  const [file, setFile] = useState<File | null>(null)
  const [busy, setBusy] = useState(false)
  const [outcome, setOutcome] = useState<{ kind: 'ok' | 'error'; message: string } | null>(null)
  const challan = form.evidenceType === 'PAYMENT_CHALLAN'
  const isReturn = !challan && form.evidenceType !== 'OTHER'

  async function save() {
    setBusy(true)
    setOutcome(null)
    try {
      const body = new FormData()
      for (const [name, value] of Object.entries({ ...form, companyId: form.companyId || companyId || '' })) if (value) body.set(name, value)
      if (file) body.set('file', file)
      const result = await postGst<{ arnInDocument: string | null; arnMatches: boolean | null }>('/api/gst-intelligence/filings', body)
      const check = result.arnMatches === true ? ' The ARN in the uploaded acknowledgement matches.' : result.arnMatches === false ? ` WARNING: the acknowledgement shows ARN ${result.arnInDocument}, not the one entered — check it.` : ''
      setOutcome({ kind: result.arnMatches === false ? 'error' : 'ok', message: `Evidence recorded${isReturn ? ' and the return marked as filed' : ''}.${check}` })
      onNotice('Filing evidence recorded')
      setFile(null)
      void mutate()
      onRefresh()
    } catch (error) {
      setOutcome({ kind: 'error', message: error instanceof Error ? error.message : 'Could not record the evidence' })
    } finally {
      setBusy(false)
    }
  }
  const set = (name: keyof typeof form) => (event: { target: { value: string } }) => setForm({ ...form, [name]: event.target.value })

  return (
    <div className="space-y-5" data-filing-evidence>
      <ViewHeader eyebrow="Menu 08 · Returns & Reconciliation" title="Filing evidence" description="Returns are filed and tax is paid by you on the GST portal — this engine never files, pays or signs on your behalf. Record the proof here: the ARN, the acknowledgement or filed return, and the payment challan. Each file is kept with its SHA-256, and the ARN in an uploaded acknowledgement is checked against the one entered." />
      <Card>
        <CardHeader title="Record proof of filing or payment" subtitle="After you file on www.gst.gov.in, download the acknowledgement and upload it here." icon={FileCheck2} />
        <div className="grid gap-4 px-5 py-4 md:grid-cols-3">
          <Field label="Company">
            <select value={form.companyId || companyId || ''} onChange={set('companyId')} className={inputClass}>
              <option value="">Choose…</option>
              {companies.map((option) => <option key={option.id} value={option.id}>{option.label}</option>)}
            </select>
          </Field>
          <Field label="Evidence"><select value={form.evidenceType} onChange={set('evidenceType')} className={inputClass}>{TYPES.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></Field>
          {isReturn && <Field label="Return form"><select value={form.form} onChange={set('form')} className={inputClass}>{FORMS.map((item) => <option key={item}>{item}</option>)}</select></Field>}
          {isReturn && <Field label="Tax period"><input value={form.taxPeriod} onChange={set('taxPeriod')} className={inputClass} placeholder="2026-10 or FY 2025-26" /></Field>}
          {isReturn && <Field label="ARN"><input value={form.arn} onChange={set('arn')} className={inputClass} placeholder="AA071026123456X" maxLength={15} /></Field>}
          {challan && <Field label="CPIN (14 digits)"><input value={form.cpin} onChange={set('cpin')} className={inputClass} maxLength={14} /></Field>}
          {challan && <Field label="CIN (17 characters)"><input value={form.challanCin} onChange={set('challanCin')} className={inputClass} maxLength={17} /></Field>}
          {challan && <Field label="Amount paid (₹)"><input value={form.amount} onChange={set('amount')} className={inputClass} inputMode="decimal" /></Field>}
          <Field label={challan ? 'Paid on' : 'Filed on'}><input type="date" value={form.filedOn} onChange={set('filedOn')} className={inputClass} /></Field>
          <Field label="Filed / paid by"><input value={form.filedBy} onChange={set('filedBy')} className={inputClass} placeholder="Name of the person who filed" /></Field>
          <Field label="Acknowledgement / challan file"><input type="file" accept=".pdf,.png,.jpg,.jpeg" onChange={(event) => setFile(event.target.files?.[0] ?? null)} className={fileInputClass} /></Field>
        </div>
        <div className="flex flex-wrap items-center gap-3 border-t border-slate-100 px-5 py-3">
          <Button variant="primary" onClick={() => void save()} disabled={busy}>{busy ? 'Saving…' : 'Record evidence'}</Button>
          <span className="flex items-center gap-1 text-[10px] text-slate-400"><ShieldAlert className="size-3" />No connection to GSTN: nothing is filed or paid from here.</span>
        </div>
      </Card>
      {outcome && <Outcome kind={outcome.kind} message={outcome.message} />}
      <Card>
        <CardHeader title="Evidence register" subtitle="Newest first. Download a stored file from its row." icon={FileCheck2} />
        <SimpleTable
          empty="No filing evidence recorded yet."
          head={['Recorded', 'Company', 'Evidence', 'Reference', 'Filed / paid', 'ARN check', 'File']}
          rows={(data?.rows ?? []).map((row) => [
            formatDate(row.created_at), row.company,
            <span key="e" className="text-[11px]">{TYPES.find(([value]) => value === row.evidence_type)?.[1] ?? row.evidence_type}{row.form ? <span className="block text-[10px] text-slate-400">{row.form} · {row.tax_period} · {row.return_status?.replaceAll('_', ' ').toLowerCase()}</span> : null}</span>,
            <span key="r" className="font-mono text-[10px]">{row.arn ?? row.cpin ?? row.challan_cin ?? '—'}{row.amount ? <span className="block font-sans">{formatAmount(row.amount)}</span> : null}</span>,
            <span key="f" className="text-[10px]">{row.filed_on ? formatDate(row.filed_on) : '—'}<span className="block text-slate-400">{row.filed_by ?? row.recorded_by}</span></span>,
            row.arn_matches === null ? <span key="c" className="text-[10px] text-slate-400">{row.file_name ? 'no ARN found in file' : '—'}</span> : <Pill key="c" tone={row.arn_matches ? 'success' : 'danger'}>{row.arn_matches ? 'matches' : `file shows ${row.text_arn}`}</Pill>,
            row.file_name ? <a key="d" href={`/api/gst-intelligence/filings?file=${row.id}`} className="text-[11px] text-primary hover:underline">{row.file_name}</a> : <span key="d" className="text-[10px] text-slate-400">—</span>,
          ])}
        />
      </Card>
    </div>
  )
}
