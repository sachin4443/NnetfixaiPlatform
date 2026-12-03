'use client'

import { useState } from 'react'
import { Calculator, Clock3, Percent, ReceiptIndianRupee, Save, ShieldCheck } from 'lucide-react'
import { RETURN_FORMS, SUPPLY_TYPES } from '@/lib/gst-intelligence/constants'
import {
  Badge, Button, Card, CardHeader, ErrorNotice, Field, ViewHeader,
  formatAmount, formatDate, formatRate, inputClass,
} from '../primitives'
import { postCalculation, type SurfaceProps } from './shared'

type ResolvedRate = {
  found: boolean; code: string | null; codeType: string | null; description: string | null
  matchedAt: string | null; supplyType: string; cgstRate: number; sgstRate: number; igstRate: number
  cessRate: number; totalRate: number; exemptionType: string | null; effectiveFrom: string | null
  effectiveTo: string | null; sourceReference: string | null; verificationStatus: string | null
  jurisdictionCode: string; localTaxHead: string; steps: string[]; warnings: string[]
}

type TaxCalculation = {
  taxableValue: number; supplyType: string; jurisdictionCode: string; supplyDate: string
  rate: ResolvedRate; roundingPolicy: string
  heads: { head: string; ratePercent: number; computed: number; rounded: number; provision: string }[]
  totalTax: number; invoiceTotal: number; provisionsApplied: string[]; warnings: string[]; steps: string[]
}

type InterestResult = { interest: number; ratePercent: number; days: number; provision: string; basis: string; computedOn: number; formula: string; warnings: string[] }
type LateFeeResult = { lateFee: number; perDay: number; days: number; cap: number; capped: boolean; provision: string; formula: string; warnings: string[] }

const INTEREST_BASES = ['DELAYED_PAYMENT', 'UNDUE_REFUND', 'WRONG_ITC', 'APPELLATE']

function Steps({ steps }: { steps: string[] }) {
  if (steps.length === 0) return null
  return (
    <div>
      <p className="mb-2 text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">How the engine got here</p>
      <ol className="space-y-1.5">
        {steps.map((step, index) => (
          <li key={`${step}-${index}`} className="flex gap-2 text-[11px] leading-4 text-slate-600">
            <span className="mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-full bg-slate-100 text-[9px] font-bold tabular-nums text-slate-500">{index + 1}</span>
            <span>{step}</span>
          </li>
        ))}
      </ol>
    </div>
  )
}

function Warnings({ warnings }: { warnings: string[] }) {
  if (warnings.length === 0) return null
  return (
    <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3">
      <p className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-[0.14em] text-amber-700"><ShieldCheck className="size-3" />Engine warnings</p>
      <ul className="mt-1.5 space-y-1">{warnings.map((warning) => <li key={warning} className="text-[11px] leading-4 text-amber-800">• {warning}</li>)}</ul>
    </div>
  )
}

/**
 * Menus 07 and 08 — the deterministic calculation engine.
 *
 * Tax, rate resolution, Section 50 interest and Section 47 late fee are all
 * computed server-side and returned with the steps and the rounding policy that
 * produced them, so a figure can be reproduced and defended years later. A
 * calculation may be persisted, which stores the input snapshot and rule version.
 */
export function CalculatorView({ panel, scope, jurisdictionCode, onNotice }: SurfaceProps) {
  const today = new Date().toISOString().slice(0, 10)

  // ---- tax
  const [taxableValue, setTaxableValue] = useState('100000')
  const [code, setCode] = useState('')
  const [codeType, setCodeType] = useState('HSN')
  const [supplyType, setSupplyType] = useState<string>('INTRA_STATE')
  const [supplyDate, setSupplyDate] = useState(today)
  const [reverseCharge, setReverseCharge] = useState(false)
  const [save, setSave] = useState(false)
  const [taxResult, setTaxResult] = useState<{ calculation: TaxCalculation; savedId: string | null } | null>(null)
  const [rateResult, setRateResult] = useState<ResolvedRate | null>(null)
  const [taxError, setTaxError] = useState<string | null>(null)
  const [taxBusy, setTaxBusy] = useState(false)

  // ---- interest and late fee
  const [taxAmount, setTaxAmount] = useState('')
  const [dueDate, setDueDate] = useState(today)
  const [paidDate, setPaidDate] = useState('')
  const [basis, setBasis] = useState('DELAYED_PAYMENT')
  const [netCashLiability, setNetCashLiability] = useState('')
  const [form, setForm] = useState('GSTR-3B')
  const [filedDate, setFiledDate] = useState('')
  const [nilReturn, setNilReturn] = useState(false)
  const [turnover, setTurnover] = useState('')
  const [interest, setInterest] = useState<InterestResult | null>(null)
  const [lateFee, setLateFee] = useState<LateFeeResult | null>(null)
  const [feeError, setFeeError] = useState<string | null>(null)
  const [feeBusy, setFeeBusy] = useState(false)

  async function runTax(mode: 'tax' | 'rate') {
    setTaxBusy(true)
    setTaxError(null)
    try {
      const result = await postCalculation({
        mode,
        code: code.trim(),
        codeType,
        supplyType,
        supplyDate,
        jurisdictionCode: jurisdictionCode ?? undefined,
        reverseCharge,
        ...(mode === 'tax' ? { taxableValue: Number(taxableValue) || 0, save } : {}),
      }, scope)
      if (mode === 'rate') {
        setRateResult(result.rate as ResolvedRate)
        setTaxResult(null)
      } else {
        setTaxResult({ calculation: result.calculation as TaxCalculation, savedId: result.savedId ?? null })
        setRateResult(null)
        onNotice(result.savedId ? 'Calculation stored with its input snapshot and rule version.' : 'Tax calculated. Enable “store this run” to keep it reproducible.')
      }
    } catch (error) {
      setTaxError(error instanceof Error ? error.message : 'The calculation could not be completed')
    } finally {
      setTaxBusy(false)
    }
  }

  async function runFees(mode: 'interest' | 'latefee') {
    setFeeBusy(true)
    setFeeError(null)
    try {
      const result = await postCalculation(
        mode === 'interest'
          ? { mode, taxAmount: Number(taxAmount) || 0, dueDate, paidDate: paidDate || null, basis, netCashLiability: netCashLiability === '' ? null : Number(netCashLiability) }
          : { mode, form, dueDate, filedDate: filedDate || null, nilReturn, turnover: turnover === '' ? null : Number(turnover) },
        scope,
      )
      if (mode === 'interest') setInterest(result.interest as InterestResult)
      else setLateFee(result.lateFee as LateFeeResult)
    } catch (error) {
      setFeeError(error instanceof Error ? error.message : 'The computation could not be completed')
    } finally {
      setFeeBusy(false)
    }
  }

  if (panel === 'Interest & late fee') {
    return (
      <div className="space-y-5">
        <ViewHeader
          eyebrow="Menu 08 · Returns & Reconciliation"
          title="Interest & late fee"
          description="Section 50 interest and Section 47 late fee, computed by the engine with the rate, the day count, the base and the cap it applied. Neither figure is estimated in the browser."
        />

        <div className="grid gap-5 lg:grid-cols-2">
          <Card>
            <CardHeader title="Section 50 interest" subtitle="Interest on delayed payment, undue refund or wrong ITC availment." icon={Clock3} />
            <form className="space-y-4 px-5 py-4" onSubmit={(event) => { event.preventDefault(); void runFees('interest') }}>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Tax amount *" hint="The tax that was paid late.">
                  <input type="number" min="0" step="0.01" value={taxAmount} onChange={(event) => setTaxAmount(event.target.value)} className={inputClass} placeholder="0" required />
                </Field>
                <Field label="Basis">
                  <select value={basis} onChange={(event) => setBasis(event.target.value)} className={inputClass}>
                    {INTEREST_BASES.map((item) => <option key={item} value={item}>{item.replaceAll('_', ' ')}</option>)}
                  </select>
                </Field>
                <Field label="Due date *">
                  <input type="date" value={dueDate} onChange={(event) => setDueDate(event.target.value)} className={inputClass} required />
                </Field>
                <Field label="Paid date" hint="Left empty, interest runs to today.">
                  <input type="date" value={paidDate} onChange={(event) => setPaidDate(event.target.value)} className={inputClass} />
                </Field>
                <Field label="Net cash liability" hint="For delayed payment, interest is on the cash component only. Leave empty to use the full tax amount." className="sm:col-span-2">
                  <input type="number" min="0" step="0.01" value={netCashLiability} onChange={(event) => setNetCashLiability(event.target.value)} className={inputClass} placeholder="Empty — use the full tax amount" />
                </Field>
              </div>
              <Button type="submit" variant="primary" disabled={feeBusy || !taxAmount || !dueDate}>{feeBusy ? 'Computing…' : 'Compute interest'}</Button>
              {feeError && <ErrorNotice message={feeError} />}
            </form>

            {interest && (
              <div className="space-y-3 border-t border-slate-100 px-5 py-4">
                <div className="flex flex-wrap items-end justify-between gap-3">
                  <div>
                    <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">Interest payable</p>
                    <p className="mt-1 text-3xl font-semibold tabular-nums tracking-[-0.04em] text-[#102d4b]">{formatAmount(interest.interest)}</p>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    <Badge tone="info">{interest.provision}</Badge>
                    <Badge tone="neutral">{formatRate(interest.ratePercent)}</Badge>
                    <Badge tone="neutral">{interest.days} days</Badge>
                    <Badge tone="muted">{interest.basis.replaceAll('_', ' ')}</Badge>
                  </div>
                </div>
                <p className="rounded-lg bg-slate-50 px-3 py-2 text-[11px] leading-4 text-slate-600">
                  Computed on <span className="font-semibold tabular-nums">{formatAmount(interest.computedOn)}</span>
                </p>
                <p className="rounded-lg bg-slate-50 px-3 py-2 font-mono text-[10px] leading-4 text-slate-600">{interest.formula}</p>
                <Warnings warnings={interest.warnings} />
              </div>
            )}
          </Card>

          <Card>
            <CardHeader title="Section 47 late fee" subtitle="Per-day late fee for a return filed after its due date, subject to the statutory cap." icon={ReceiptIndianRupee} />
            <form className="space-y-4 px-5 py-4" onSubmit={(event) => { event.preventDefault(); void runFees('latefee') }}>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Return form *">
                  <select value={form} onChange={(event) => setForm(event.target.value)} className={inputClass}>
                    {RETURN_FORMS.map((item) => <option key={item.form} value={item.form}>{item.form} · {item.provision}</option>)}
                  </select>
                </Field>
                <Field label="Due date *">
                  <input type="date" value={dueDate} onChange={(event) => setDueDate(event.target.value)} className={inputClass} required />
                </Field>
                <Field label="Filed date" hint="Left empty, the fee runs to today.">
                  <input type="date" value={filedDate} onChange={(event) => setFiledDate(event.target.value)} className={inputClass} />
                </Field>
                <Field label="Turnover" hint="Drives the cap for annual returns.">
                  <input type="number" min="0" step="0.01" value={turnover} onChange={(event) => setTurnover(event.target.value)} className={inputClass} placeholder="0" />
                </Field>
                <label className="flex items-center gap-2 text-[11px] font-semibold text-[#173a5b] sm:col-span-2">
                  <input type="checkbox" checked={nilReturn} onChange={(event) => setNilReturn(event.target.checked)} className="size-4 rounded border-slate-300 text-primary focus:ring-cyan-500/20" />
                  This is a nil return (the lower per-day fee applies)
                </label>
              </div>
              <Button type="submit" variant="primary" disabled={feeBusy || !dueDate}>{feeBusy ? 'Computing…' : 'Compute late fee'}</Button>
            </form>

            {lateFee && (
              <div className="space-y-3 border-t border-slate-100 px-5 py-4">
                <div className="flex flex-wrap items-end justify-between gap-3">
                  <div>
                    <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">Late fee payable</p>
                    <p className="mt-1 text-3xl font-semibold tabular-nums tracking-[-0.04em] text-[#102d4b]">{formatAmount(lateFee.lateFee)}</p>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    <Badge tone="info">{lateFee.provision}</Badge>
                    <Badge tone="neutral">{formatAmount(lateFee.perDay)} per day</Badge>
                    <Badge tone="neutral">{lateFee.days} days</Badge>
                    {lateFee.capped && <Badge tone="warning">Capped at {formatAmount(lateFee.cap)}</Badge>}
                  </div>
                </div>
                <p className="rounded-lg bg-slate-50 px-3 py-2 font-mono text-[10px] leading-4 text-slate-600">{lateFee.formula}</p>
                <Warnings warnings={lateFee.warnings} />
              </div>
            )}
          </Card>
        </div>
      </div>
    )
  }

  // ---- Tax calculator
  const calculation = taxResult?.calculation
  return (
    <div className="space-y-5">
      <ViewHeader
        eyebrow="Menu 07 · GST Calculation Engine"
        title="Tax calculator"
        description="Resolves the rate bitemporally from the HSN or SAC hierarchy, splits it into the correct heads for the supply type and destination, applies the configured rounding policy and returns every step. Nothing is computed in the browser."
      />

      <Card>
        <CardHeader
          title="Calculation inputs"
          subtitle={`Jurisdiction: ${jurisdictionCode ?? 'resolved from the rate schedule'}. The supply date drives which rate version applies.`}
          icon={Calculator}
        />
        <form className="space-y-4 px-5 py-4" onSubmit={(event) => { event.preventDefault(); void runTax('tax') }}>
          <div className="grid gap-4 md:grid-cols-3">
            <Field label="Taxable value *" hint="The value under Section 15, before tax.">
              <input type="number" min="0" step="0.01" value={taxableValue} onChange={(event) => setTaxableValue(event.target.value)} className={inputClass} required />
            </Field>
            <Field label="HSN or SAC code *" hint="The engine walks from the most specific code down to the two-digit chapter.">
              <input value={code} onChange={(event) => setCode(event.target.value)} className={inputClass} placeholder="For example 6802 or 998314" required />
            </Field>
            <Field label="Code type">
              <select value={codeType} onChange={(event) => setCodeType(event.target.value)} className={inputClass}>
                <option value="HSN">HSN — goods</option>
                <option value="SAC">SAC — services</option>
              </select>
            </Field>
            <Field label="Supply type" hint="Decides whether the tax splits into CGST plus SGST or UTGST, or is IGST.">
              <select value={supplyType} onChange={(event) => setSupplyType(event.target.value)} className={inputClass}>
                {SUPPLY_TYPES.map((item) => <option key={item} value={item}>{item.replaceAll('_', ' ')}</option>)}
              </select>
            </Field>
            <Field label="Supply date *" hint="The date the rate is resolved as of.">
              <input type="date" value={supplyDate} max={today} onChange={(event) => setSupplyDate(event.target.value)} className={inputClass} required />
            </Field>
            <div className="flex flex-col justify-end gap-2 pb-1">
              <label className="flex items-center gap-2 text-[11px] font-semibold text-[#173a5b]">
                <input type="checkbox" checked={reverseCharge} onChange={(event) => setReverseCharge(event.target.checked)} className="size-4 rounded border-slate-300 text-primary focus:ring-cyan-500/20" />
                Reverse charge applies
              </label>
              <label className="flex items-center gap-2 text-[11px] font-semibold text-[#173a5b]">
                <input type="checkbox" checked={save} onChange={(event) => setSave(event.target.checked)} className="size-4 rounded border-slate-300 text-primary focus:ring-cyan-500/20" />
                Store this run for reproduction
              </label>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            <Button type="submit" variant="primary" disabled={taxBusy || !code.trim() || !taxableValue}>
              {taxBusy ? 'Calculating…' : 'Calculate tax'}
            </Button>
            <Button type="button" variant="secondary" onClick={() => void runTax('rate')} disabled={taxBusy || !code.trim()}>
              <Percent className="size-3.5" />Resolve rate only
            </Button>
          </div>

          {taxError && <ErrorNotice message={taxError} />}
        </form>
      </Card>

      {rateResult && !calculation && (
        <Card>
          <CardHeader
            title={`Rate resolved for ${rateResult.code ?? code}`}
            subtitle={rateResult.found ? `${rateResult.description ?? 'No description recorded'} · matched at ${rateResult.matchedAt ?? 'the code supplied'}` : 'No rate row matched this code on this date.'}
            icon={Percent}
            action={<Badge tone={rateResult.found ? 'success' : 'danger'}>{rateResult.found ? 'Found' : 'Not found'}</Badge>}
          />
          <div className="space-y-4 px-5 py-4">
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
              {[
                ['CGST', rateResult.cgstRate], ['SGST / UTGST', rateResult.sgstRate],
                ['IGST', rateResult.igstRate], ['Cess', rateResult.cessRate], ['Total', rateResult.totalRate],
              ].map(([label, value]) => (
                <div key={String(label)} className="rounded-xl border border-slate-200 bg-white p-3">
                  <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">{label}</p>
                  <p className="mt-1 text-xl font-semibold tabular-nums tracking-[-0.03em] text-[#102d4b]">{formatRate(value)}</p>
                </div>
              ))}
            </div>
            <div className="flex flex-wrap gap-1.5">
              <Badge tone="info">{rateResult.localTaxHead}</Badge>
              <Badge tone="neutral">{rateResult.jurisdictionCode}</Badge>
              <Badge tone="neutral">Valid {formatDate(rateResult.effectiveFrom)} → {formatDate(rateResult.effectiveTo)}</Badge>
              {rateResult.exemptionType && <Badge tone="warning">Exemption: {rateResult.exemptionType.replaceAll('_', ' ')}</Badge>}
              {rateResult.verificationStatus && <Badge tone={rateResult.verificationStatus === 'SOURCE_VERIFIED' ? 'success' : 'warning'}>{rateResult.verificationStatus.replaceAll('_', ' ')}</Badge>}
            </div>
            {rateResult.sourceReference && <p className="text-[11px] text-slate-500">Source: <span className="font-semibold text-[#173a5b]">{rateResult.sourceReference}</span></p>}
            <Steps steps={rateResult.steps} />
            <Warnings warnings={rateResult.warnings} />
          </div>
        </Card>
      )}

      {calculation && (
        <>
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">Total tax</p>
              <p className="mt-1 text-3xl font-semibold tabular-nums tracking-[-0.04em] text-[#102d4b]">{formatAmount(calculation.totalTax)}</p>
              <p className="mt-1 text-[11px] text-slate-500">on {formatAmount(calculation.taxableValue)} taxable value</p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">Invoice total</p>
              <p className="mt-1 text-3xl font-semibold tabular-nums tracking-[-0.04em] text-[#102d4b]">{formatAmount(calculation.invoiceTotal)}</p>
              <p className="mt-1 text-[11px] text-slate-500">{calculation.supplyType.replaceAll('_', ' ')} · {calculation.jurisdictionCode}</p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">Rounding & storage</p>
              <p className="mt-1.5"><Badge tone="info">{calculation.roundingPolicy.replaceAll('_', ' ')}</Badge></p>
              <p className="mt-2 flex items-center gap-1.5 text-[11px] text-slate-500">
                {taxResult?.savedId ? <><Save className="size-3 text-emerald-600" />Stored · {taxResult.savedId.slice(0, 8)}</> : 'Not stored'}
              </p>
            </div>
          </div>

          <Card>
            <CardHeader title="Tax heads" subtitle="Each head with the rate applied, the unrounded computation, the rounded figure and the provision behind it." icon={ReceiptIndianRupee} />
            <div className="overflow-x-auto">
              <table className="w-full min-w-[620px] text-left">
                <thead>
                  <tr className="border-b border-slate-100 text-[10px] uppercase tracking-[0.13em] text-slate-400">
                    <th className="px-4 py-3 font-semibold">Head</th>
                    <th className="px-4 py-3 font-semibold">Rate</th>
                    <th className="px-4 py-3 font-semibold">Computed</th>
                    <th className="px-4 py-3 font-semibold">Rounded</th>
                    <th className="px-4 py-3 font-semibold">Provision</th>
                  </tr>
                </thead>
                <tbody>
                  {calculation.heads.map((head, index) => (
                    <tr key={`${head.head}-${index}`} className="border-b border-slate-50 text-xs text-[#173a5b] last:border-0">
                      <td className="px-4 py-3 font-semibold">{head.head}</td>
                      <td className="px-4 py-3 tabular-nums text-slate-600">{formatRate(head.ratePercent)}</td>
                      <td className="px-4 py-3 tabular-nums text-slate-600">{formatAmount(head.computed)}</td>
                      <td className="px-4 py-3 font-semibold tabular-nums">{formatAmount(head.rounded)}</td>
                      <td className="px-4 py-3 text-slate-600">{head.provision}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>

          <div className="grid gap-5 lg:grid-cols-2">
            <Card>
              <CardHeader title="Calculation steps" subtitle="The full walk, so a reviewer can see which code matched and why." icon={Calculator} />
              <div className="px-5 py-4"><Steps steps={calculation.steps} /></div>
            </Card>
            <Card>
              <CardHeader title="Provisions applied" subtitle="The statutory basis behind each part of this computation." icon={ShieldCheck} />
              <div className="space-y-3 px-5 py-4">
                <div className="flex flex-wrap gap-1.5">
                  {calculation.provisionsApplied.map((provision) => <Badge key={provision} tone="neutral">{provision}</Badge>)}
                </div>
                <Warnings warnings={calculation.warnings} />
                <p className="text-[11px] leading-5 text-slate-500">
                  Resolved as of <span className="font-semibold text-[#173a5b]">{formatDate(calculation.supplyDate)}</span> for
                  {' '}<span className="font-semibold text-[#173a5b]">{calculation.jurisdictionCode}</span>. The local tax head is
                  {' '}<span className="font-semibold text-[#173a5b]">{calculation.rate.localTaxHead}</span>.
                </p>
              </div>
            </Card>
          </div>
        </>
      )}
    </div>
  )
}
