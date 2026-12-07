'use client'

import { useState } from 'react'
import { CalendarClock, FileSpreadsheet, ShieldCheck, Upload } from 'lucide-react'
import { Button, Card, CardHeader, Field, Metric, ViewHeader, formatAmount, formatDate, inputClass, matchTone } from '../primitives'
import { postGst, useSurface, type SurfaceProps } from './shared'
import { Outcome, Pill, SimpleTable, Warnings, fileInputClass } from './bits'
import { FilingEvidence } from './filing-view'

type CalendarRow = { form: string; provision: string; description: string; period: string; dueDate: string; frequency: string; daysFromToday: number; status: string; warnings: string[] }
type ReconRow = { supplierGstin: string; supplierName: string; invoiceNumber: string; invoiceDate: string; bookValue: number; bookTax: number; gstr2bValue: number | null; gstr2bTax: number | null; status: string; difference: number; action: string; provision: string }
type Recon = {
  period: string
  rows: ReconRow[]
  summary: { status: string; count: number; bookTax: number; gstr2bTax: number; difference: number }[]
  totals: { bookTax: number; gstr2bTax: number; eligible: number; difference: number; lines: number }
  provisionsApplied: string[]
  warnings: string[]
}
type Itc = {
  conditions: { key: string; clause: string; label: string; evidence: string; satisfied: boolean | null; note: string }[]
  blocked: { key: string; clause: string; label: string; blocked: boolean; note: string }[]
  eligibleAmount: number; reversalRequired: number; timeLimitDeadline: string; withinTimeLimit: boolean
  conclusion: string; provisionsApplied: string[]; warnings: string[]
}

function lastMonth() {
  const date = new Date()
  date.setUTCDate(1)
  date.setUTCMonth(date.getUTCMonth() - 1)
  return date.toISOString().slice(0, 7)
}

function statusTone(status: string) {
  if (status === 'OVERDUE') return 'danger' as const
  if (status === 'DUE_SOON') return 'warning' as const
  return 'info' as const
}

/** Menu 08 — Returns & Reconciliation: calendar, GSTR-2B upload and ITC test. */
export function ReturnsView({ panel, scope, companyId, lookups, onNotice, onRefresh }: SurfaceProps) {
  if (panel === 'Filing evidence') return <FilingEvidence companyId={companyId} lookups={lookups} onNotice={onNotice} onRefresh={onRefresh} />
  if (panel === 'GSTR-2B reconciliation') return <Reconciliation scope={scope} companyId={companyId} onNotice={onNotice} onRefresh={onRefresh} />
  if (panel === 'ITC analysis') return <ItcPanel scope={scope} />
  return <Calendar scope={scope} />
}

function Calendar({ scope }: { scope: string }) {
  const [frequency, setFrequency] = useState<'MONTHLY' | 'QUARTERLY'>('MONTHLY')
  const { result, isLoading } = useSurface<CalendarRow[]>('return-calendar', scope, { frequency, periods: 6 })
  const rows = result ?? []
  return (
    <div className="space-y-5">
      <ViewHeader eyebrow="Menu 08 · Returns & Reconciliation" title="Return calendar" description="Due dates for GSTR-1, GSTR-3B and the annual returns, computed from the statutory day of the month. Check notified extensions before relying on a date.">
        <select value={frequency} onChange={(event) => setFrequency(event.target.value as 'MONTHLY' | 'QUARTERLY')} className={inputClass} aria-label="Filing frequency">
          <option value="MONTHLY">Monthly filer</option>
          <option value="QUARTERLY">Quarterly (QRMP)</option>
        </select>
      </ViewHeader>
      <Card>
        <CardHeader title="Upcoming returns" subtitle="Filed returns are recorded below in Returns filed." icon={CalendarClock} />
        {isLoading && !result ? <p className="px-5 py-4 text-[11px] text-slate-400">Computing due dates…</p> : (
          <SimpleTable
            head={['Form', 'Period', 'Due date', 'Days', 'Status', 'Provision']}
            rows={rows.map((row) => [
              <span key="f" className="font-semibold text-[#173a5b]">{row.form}<span className="block text-[10px] font-normal text-slate-400">{row.description}</span></span>,
              row.period, formatDate(row.dueDate), row.daysFromToday,
              <Pill key="s" tone={statusTone(row.status)}>{row.status.replaceAll('_', ' ')}</Pill>,
              row.provision,
            ])}
          />
        )}
      </Card>
    </div>
  )
}

function Reconciliation({ scope, companyId, onNotice, onRefresh }: { scope: string; companyId: string | null; onNotice: (message: string) => void; onRefresh: () => void }) {
  const [period, setPeriod] = useState(lastMonth())
  const [books, setBooks] = useState<File | null>(null)
  const [portal, setPortal] = useState<File | null>(null)
  const [tolerance, setTolerance] = useState('1')
  const [busy, setBusy] = useState(false)
  const [outcome, setOutcome] = useState<{ kind: 'ok' | 'error'; message: string } | null>(null)
  const { result, isLoading, refresh } = useSurface<Recon>('reconciliation', scope, { period })

  async function upload() {
    if (!books) { setOutcome({ kind: 'error', message: 'Choose the Excel file with the purchase register (Books sheet).' }); return }
    if (!companyId) { setOutcome({ kind: 'error', message: 'Choose a company at the top first.' }); return }
    setBusy(true)
    setOutcome(null)
    try {
      const form = new FormData()
      form.set('books', books)
      if (portal) form.set('gstr2b', portal)
      form.set('companyId', companyId)
      form.set('period', period)
      form.set('tolerance', tolerance)
      const response = await postGst<{ counts: Record<string, number>; itc: { difference: number } }>('/api/gst-intelligence/import/reconciliation', form)
      const counts = response.counts
      const message = `Reconciled ${counts.books} book lines with ${counts.gstr2b} GSTR-2B lines: ${counts.matched} matched, ${counts.missingIn2b} missing in 2B, ${counts.missingInBooks} missing in books. ITC difference ${formatAmount(response.itc.difference)}.`
      setOutcome({ kind: 'ok', message })
      onNotice('GSTR-2B reconciliation saved')
      refresh()
      onRefresh()
    } catch (error) {
      setOutcome({ kind: 'error', message: error instanceof Error ? error.message : 'The reconciliation failed' })
    } finally {
      setBusy(false)
    }
  }

  const totals = result?.totals
  return (
    <div className="space-y-5">
      <ViewHeader eyebrow="Menu 08 · Returns & Reconciliation" title="GSTR-2B reconciliation" description="Upload the purchase register and the GSTR-2B download (one workbook with Books and GSTR-2B sheets, or two files). Lines are matched on supplier GSTIN and invoice number." />
      <Card>
        <CardHeader title="Upload for reconciliation" subtitle="Columns: Supplier GSTIN, Supplier name, Invoice no, Invoice date, Taxable value, Rate, IGST, CGST, SGST, HSN." icon={Upload} />
        <div className="grid gap-4 px-5 py-4 md:grid-cols-4">
          <Field label="Period (YYYY-MM)"><input value={period} onChange={(event) => setPeriod(event.target.value)} className={inputClass} placeholder="2026-10" /></Field>
          <Field label="Purchase register / workbook"><input type="file" accept=".xlsx,.xls,.csv" onChange={(event) => setBooks(event.target.files?.[0] ?? null)} className={fileInputClass} /></Field>
          <Field label="GSTR-2B file (optional)" hint="Leave empty when the workbook has a GSTR-2B sheet"><input type="file" accept=".xlsx,.xls,.csv" onChange={(event) => setPortal(event.target.files?.[0] ?? null)} className={fileInputClass} /></Field>
          <Field label="Tolerance (₹)"><input value={tolerance} onChange={(event) => setTolerance(event.target.value)} className={inputClass} inputMode="decimal" /></Field>
        </div>
        <div className="flex flex-wrap items-center gap-3 border-t border-slate-100 px-5 py-3">
          <Button variant="primary" onClick={() => void upload()} disabled={busy}>{busy ? 'Reconciling…' : 'Upload and reconcile'}</Button>
          {outcome && <Outcome kind={outcome.kind} message={outcome.message} />}
        </div>
      </Card>

      <div className="grid gap-3 sm:grid-cols-4">
        <Metric label="Lines" value={totals?.lines ?? 0} />
        <Metric label="ITC in books" value={formatAmount(totals?.bookTax ?? 0)} />
        <Metric label="ITC in GSTR-2B" value={formatAmount(totals?.gstr2bTax ?? 0)} />
        <Metric label="Difference" value={formatAmount(totals?.difference ?? 0)} tone={(totals?.difference ?? 0) === 0 ? 'success' : 'warning'} />
      </div>

      <Card>
        <CardHeader title={`Lines for ${result?.period ?? period}`} subtitle="Each status carries the action and the provision behind it." icon={FileSpreadsheet} />
        {isLoading && !result ? <p className="px-5 py-4 text-[11px] text-slate-400">Reading the reconciliation…</p> : (
          <SimpleTable
            empty="No reconciliation for this period yet. Upload the files above."
            head={['Supplier', 'Invoice', 'Books tax', '2B tax', 'Difference', 'Status', 'Action']}
            rows={(result?.rows ?? []).map((row) => [
              <span key="s"><span className="font-semibold text-[#173a5b]">{row.supplierName || '—'}</span><span className="block font-mono text-[10px] text-slate-400">{row.supplierGstin}</span></span>,
              <span key="i">{row.invoiceNumber}<span className="block text-[10px] text-slate-400">{formatDate(row.invoiceDate)}</span></span>,
              formatAmount(row.bookTax), formatAmount(row.gstr2bTax), formatAmount(row.difference),
              <Pill key="st" tone={matchTone(row.status.startsWith('MISMATCH') ? 'MISMATCH' : row.status === 'MISSING_IN_2B' ? 'ONLY_IN_BOOKS' : row.status === 'MISSING_IN_BOOKS' ? 'ONLY_IN_2B' : row.status)}>{row.status.replaceAll('_', ' ')}</Pill>,
              <span key="a" className="block max-w-[280px]">{row.action}<span className="block text-[10px] text-slate-400">{row.provision}</span></span>,
            ])}
          />
        )}
      </Card>
      <Warnings items={result?.warnings} />
    </div>
  )
}

function ItcPanel({ scope }: { scope: string }) {
  const [input, setInput] = useState({ invoiceValue: '118000', taxAmount: '18000', invoiceDate: new Date().toISOString().slice(0, 10), supplierGstin: '', paymentMade: 'true' })
  const [submitted, setSubmitted] = useState(input)
  const { result, isLoading } = useSurface<Itc>('itc', scope, submitted)
  const set = (key: keyof typeof input) => (event: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setInput({ ...input, [key]: event.target.value })
  return (
    <div className="space-y-5">
      <ViewHeader eyebrow="Menu 08 · Returns & Reconciliation" title="ITC analysis" description="Section 16(2) conditions, Section 17(5) blocked credits and the Section 16(4) time limit, tested on the facts you enter. A condition with no evidence stays 'not established'." />
      <Card>
        <CardHeader title="Invoice facts" icon={ShieldCheck} />
        <div className="grid gap-4 px-5 py-4 md:grid-cols-5">
          <Field label="Invoice value (₹)"><input value={input.invoiceValue} onChange={set('invoiceValue')} className={inputClass} /></Field>
          <Field label="Tax (₹)"><input value={input.taxAmount} onChange={set('taxAmount')} className={inputClass} /></Field>
          <Field label="Invoice date"><input type="date" value={input.invoiceDate} onChange={set('invoiceDate')} className={inputClass} /></Field>
          <Field label="Supplier GSTIN"><input value={input.supplierGstin} onChange={set('supplierGstin')} className={inputClass} /></Field>
          <Field label="Paid to supplier within 180 days?">
            <select value={input.paymentMade} onChange={set('paymentMade')} className={inputClass}><option value="true">Yes</option><option value="false">No</option></select>
          </Field>
        </div>
        <div className="border-t border-slate-100 px-5 py-3"><Button variant="primary" onClick={() => setSubmitted(input)}>Analyse</Button></div>
      </Card>
      {isLoading && !result ? <p className="text-[11px] text-slate-400">Analysing…</p> : result && (
        <>
          <div className="grid gap-3 sm:grid-cols-3">
            <Metric label="Eligible credit" value={formatAmount(result.eligibleAmount)} tone="success" />
            <Metric label="Reversal required" value={formatAmount(result.reversalRequired)} tone={result.reversalRequired > 0 ? 'warning' : 'neutral'} />
            <Metric label="Section 16(4) deadline" value={formatDate(result.timeLimitDeadline)} tone={result.withinTimeLimit ? 'info' : 'danger'} />
          </div>
          <Card>
            <CardHeader title="Conclusion" subtitle={result.provisionsApplied.join(' · ')} />
            <p className="px-5 py-4 text-xs leading-5 text-[#173a5b]">{result.conclusion}</p>
            <SimpleTable
              head={['Condition', 'Clause', 'Result', 'Note']}
              rows={result.conditions.map((condition) => [
                condition.label, condition.clause,
                <Pill key="r" tone={condition.satisfied === true ? 'success' : condition.satisfied === false ? 'danger' : 'warning'}>{condition.satisfied === true ? 'Satisfied' : condition.satisfied === false ? 'Not satisfied' : 'Not established'}</Pill>,
                condition.note,
              ])}
            />
          </Card>
          <Warnings items={result.warnings} />
        </>
      )}
    </div>
  )
}
