'use client'

import { useState } from 'react'
import { Landmark, Scale } from 'lucide-react'
import { APPEAL_FORUMS } from '@/lib/gst-intelligence/constants'
import { Button, Card, CardHeader, Field, Metric, ViewHeader, formatAmount, inputClass } from '../primitives'
import { postCalculation, type SurfaceProps } from './shared'
import { Outcome, SimpleTable, Warnings } from './bits'

type PreDeposit = { forum: string; provision: string; percent: number; base: number; required: number; alreadyDeposited: number; balance: number; admissionCondition: string; warnings: string[] }

/** The appeal ladder (CGST Act, Chapter XVIII), lowest to highest. */
const FORUM_LADDER = [
  { level: 1, forum: 'Adjudicating authority', provision: 'Sections 73 / 74 / 74A', from: 'Show cause notice', window: 'Reply within the time in the notice', preDeposit: 'None' },
  { level: 2, forum: 'Appellate Authority (first appeal)', provision: 'Section 107', from: 'Order of the adjudicating authority', window: '3 months from communication (+1 month on sufficient cause)', preDeposit: 'Admitted tax, plus 10% of disputed tax (max ₹25 crore CGST)' },
  { level: 3, forum: 'Revisional authority', provision: 'Section 108', from: 'Order found erroneous / prejudicial', window: 'Within 3 years of the order (suo motu)', preDeposit: 'None' },
  { level: 4, forum: 'GST Appellate Tribunal', provision: 'Section 112', from: 'Order of the Appellate Authority', window: '3 months from communication (notified date applies)', preDeposit: 'Further 10% of disputed tax (max ₹20 crore CGST)' },
  { level: 5, forum: 'High Court', provision: 'Section 117', from: 'Tribunal order on a substantial question of law', window: '180 days from receipt', preDeposit: 'None by statute' },
  { level: 6, forum: 'Supreme Court', provision: 'Section 118', from: 'High Court or National Bench order', window: 'As per Supreme Court rules', preDeposit: 'None by statute' },
  { level: 0, forum: 'Writ (High Court)', provision: 'Article 226 of the Constitution', from: 'Jurisdiction, natural justice or vires', window: 'No fixed period; delay must be explained', preDeposit: 'None' },
]

/** Menu 10 — Litigation & Appeals. */
export function AppealView({ panel, scope }: SurfaceProps) {
  if (panel === 'Forum hierarchy') {
    return (
      <div className="space-y-5">
        <ViewHeader eyebrow="Menu 10 · Litigation & Appeals" title="Forum hierarchy" description="The order of appeal under the CGST Act. Each step names the provision, the window and the pre-deposit. Appeal records are kept under Appeal tracker." />
        <Card>
          <CardHeader title="Appeal ladder" icon={Landmark} />
          <SimpleTable
            head={['Level', 'Forum', 'Provision', 'Appeal against', 'Time limit', 'Pre-deposit']}
            rows={FORUM_LADDER.map((row) => [row.level || '—', <span key="f" className="font-semibold text-[#173a5b]">{row.forum}</span>, row.provision, row.from, row.window, row.preDeposit])}
          />
        </Card>
      </div>
    )
  }
  return <PreDepositCalculator scope={scope} />
}

function PreDepositCalculator({ scope }: { scope: string }) {
  const [input, setInput] = useState({ forum: 'APPELLATE_AUTHORITY_S107', disputedTax: '1000000', disputedPenalty: '0', disputedInterest: '0', disputedFee: '0', alreadyDeposited: '0' })
  const [result, setResult] = useState<PreDeposit | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const set = (key: keyof typeof input) => (event: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setInput({ ...input, [key]: event.target.value })

  async function calculate() {
    setBusy(true)
    setError(null)
    try {
      const payload = await postCalculation({
        mode: 'predeposit',
        forum: input.forum,
        disputedTax: Number(input.disputedTax) || 0,
        disputedPenalty: Number(input.disputedPenalty) || 0,
        disputedInterest: Number(input.disputedInterest) || 0,
        disputedFee: Number(input.disputedFee) || 0,
        alreadyDeposited: Number(input.alreadyDeposited) || 0,
      }, scope)
      setResult(payload.preDeposit as PreDeposit)
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : 'The pre-deposit could not be computed')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-5">
      <ViewHeader eyebrow="Menu 10 · Litigation & Appeals" title="Pre-deposit calculator" description="The mandatory deposit for an appeal to be admitted, by forum. Computed by the engine; the result names the provision and the admission condition." />
      <Card>
        <CardHeader title="Disputed amounts" icon={Scale} />
        <div className="grid gap-4 px-5 py-4 md:grid-cols-3">
          <Field label="Forum"><select value={input.forum} onChange={set('forum')} className={inputClass}>{APPEAL_FORUMS.map((forum) => <option key={forum} value={forum}>{forum.replaceAll('_', ' ')}</option>)}</select></Field>
          <Field label="Disputed tax (₹)"><input value={input.disputedTax} onChange={set('disputedTax')} className={inputClass} /></Field>
          <Field label="Disputed penalty (₹)"><input value={input.disputedPenalty} onChange={set('disputedPenalty')} className={inputClass} /></Field>
          <Field label="Disputed interest (₹)"><input value={input.disputedInterest} onChange={set('disputedInterest')} className={inputClass} /></Field>
          <Field label="Disputed fee (₹)"><input value={input.disputedFee} onChange={set('disputedFee')} className={inputClass} /></Field>
          <Field label="Already deposited (₹)"><input value={input.alreadyDeposited} onChange={set('alreadyDeposited')} className={inputClass} /></Field>
        </div>
        <div className="flex items-center gap-3 border-t border-slate-100 px-5 py-3">
          <Button variant="primary" onClick={() => void calculate()} disabled={busy}>{busy ? 'Calculating…' : 'Calculate'}</Button>
          {error && <Outcome kind="error" message={error} />}
        </div>
      </Card>
      {result && (
        <>
          <div className="grid gap-3 sm:grid-cols-4">
            <Metric label="Base" value={formatAmount(result.base)} />
            <Metric label="Rate" value={`${result.percent}%`} />
            <Metric label="Required" value={formatAmount(result.required)} tone="info" />
            <Metric label="Balance to deposit" value={formatAmount(result.balance)} tone={result.balance > 0 ? 'warning' : 'success'} />
          </div>
          <Card>
            <CardHeader title={result.provision} subtitle={result.forum.replaceAll('_', ' ')} />
            <p className="px-5 py-4 text-xs leading-5 text-[#173a5b]">{result.admissionCondition}</p>
          </Card>
          <Warnings items={result.warnings} />
        </>
      )}
    </div>
  )
}
