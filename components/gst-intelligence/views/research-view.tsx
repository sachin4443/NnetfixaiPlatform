'use client'

import { useState } from 'react'
import { BookOpen, CalendarRange, Gavel, Scale, ShieldCheck, Sparkles } from 'lucide-react'
import { REMEDY_CATALOGUE } from '@/lib/gst-intelligence/constants'
import {
  Badge, Button, Card, CardHeader, Empty, ErrorNotice, Field, Loading, ViewHeader,
  formatAmount, formatDate, inputClass, riskTone, statusTone,
} from '../primitives'
import { postResearch, useSurface, type SurfaceProps } from './shared'

type LawAsOf = {
  asOfDate: string
  jurisdictionCode: string
  documents: { id: string; code: string; title: string; kind: string; family: string; authorityLevel: number; legalEffect: string; effectiveFrom: string | null; effectiveTo: string | null; isCurrent: boolean }[]
  amendmentsInForce: { id: string; reference: string; type: string; effectiveFrom: string | null; summary: string | null; retrospective: boolean }[]
  notificationsInForce: { code: string; number: string; title: string; kind: string; effectiveFrom: string | null; jurisdictionCode: string | null }[]
  provisionsInForce: number
  warnings: string[]
}

type Remedy = {
  problem: string
  matched: { problem: string; response: string; category: string; forum: string; provisions: readonly string[] } | null
  parts: Record<string, string>
  limitation: { ruleKey: string; provision: string; label: string; triggerDate: string; deadline: string; extendedDeadline: string | null; daysRemaining: number; status: string; basis: string; notes: string[] }[]
  preDeposit: { forum: string; provision: string; percent: number; base: number; required: number; alreadyDeposited: number; balance: number; admissionCondition: string; warnings: string[] } | null
  interest: { interest: number; ratePercent: number; days: number; provision: string; basis: string; computedOn: number; formula: string; warnings: string[] } | null
  evidenceGaps: string[]
  relatedRecords: { kind: string; count: number }[]
  reviewRequired: boolean
  warnings: string[]
}

type ResearchResponse = {
  answer: string
  disclaimer: string
  model: string
  asOfDate: string
  enginesRun: string[]
  engineErrors: string[]
  evidenceLines: number
  answerParts: string[]
}

function limitationTone(status: string) {
  return status === 'OPEN' ? 'success' : status === 'DUE_SOON' ? 'warning' : 'danger'
}

/**
 * Menu 06 — Legal Research & Remedies.
 *
 * Three surfaces over one bitemporal library. "Law as of date" resolves the
 * wording in force on a past date. "Remedy catalogue" runs the deterministic
 * remedy engine. "AI GST research" hands only that computed evidence to the
 * model, so the answer cannot assert a statutory fact the system does not hold.
 */
export function ResearchView({ panel, scope, jurisdictionCode, onNotice }: SurfaceProps) {
  const today = new Date().toISOString().slice(0, 10)

  // ---- law as of date
  const [asOfDate, setAsOfDate] = useState(today)
  const { result: law, isLoading: lawLoading } = useSurface<LawAsOf>('law-as-of', scope, { asOfDate })

  // ---- remedy
  const [problem, setProblem] = useState('')
  const [disputedAmount, setDisputedAmount] = useState('')
  const [triggerDate, setTriggerDate] = useState(today)
  const [fraud, setFraud] = useState(false)
  const [remedyQuery, setRemedyQuery] = useState<{ problem: string; disputedAmount: string; triggerDate: string; fraud: boolean } | null>(null)
  const { result: remedy, isLoading: remedyLoading, error: remedyError } = useSurface<Remedy>(
    'remedy',
    scope,
    remedyQuery ? { problem: remedyQuery.problem, disputedAmount: remedyQuery.disputedAmount, triggerDate: remedyQuery.triggerDate, fraud: remedyQuery.fraud ? 'true' : undefined } : { problem: '' },
  )

  // ---- AI research
  const [question, setQuestion] = useState('')
  const [includeMultiAgent, setIncludeMultiAgent] = useState(false)
  const [running, setRunning] = useState(false)
  const [researchError, setResearchError] = useState<string | null>(null)
  const [research, setResearch] = useState<ResearchResponse | null>(null)

  async function runResearch(event: React.FormEvent) {
    event.preventDefault()
    if (question.trim().length < 3) return
    setRunning(true)
    setResearchError(null)
    try {
      const result = await postResearch({
        question: question.trim(),
        asOfDate,
        disputedAmount: Number(disputedAmount) || 0,
        includeMultiAgent,
      }, scope)
      setResearch(result as ResearchResponse)
      onNotice(`Research complete · ${result.enginesRun?.length ?? 0} engines contributed ${result.evidenceLines ?? 0} evidence lines.`)
    } catch (error) {
      setResearchError(error instanceof Error ? error.message : 'The research run could not be completed')
    } finally {
      setRunning(false)
    }
  }

  if (panel === 'Law as of date') {
    return (
      <div className="space-y-5">
        <ViewHeader
          eyebrow="Menu 06 · Legal Research & Remedies"
          title="Law as of date"
          description="The bitemporal walk: which documents, amendments and notifications were in force on a chosen date, and how many provisions that resolves to. Today's wording is not substituted for the wording that governed then."
        />

        <Card>
          <CardHeader title="Resolve a date" subtitle={`Jurisdiction: ${law?.jurisdictionCode ?? jurisdictionCode ?? 'IN-CENTRAL'}.`} icon={CalendarRange} />
          <div className="flex flex-wrap items-end gap-3 px-5 py-4">
            <Field label="Law in force on">
              <input type="date" value={asOfDate} max={today} onChange={(event) => setAsOfDate(event.target.value)} className={inputClass} />
            </Field>
            <div className="flex flex-wrap gap-1.5">
              {['2017-07-01', '2019-02-01', '2022-07-18', '2023-04-01'].map((date) => (
                <button key={date} onClick={() => setAsOfDate(date)} className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[10px] font-semibold text-slate-500 transition hover:bg-slate-50">
                  {date}
                </button>
              ))}
            </div>
          </div>
        </Card>

        {lawLoading && !law ? (
          <Loading label="Resolving the law in force" />
        ) : !law ? (
          <Empty title="No resolution yet" body="Choose a date to resolve the statutory position that governed it." />
        ) : (
          <>
            <div className="grid gap-3 sm:grid-cols-4">
              {[
                ['Documents in force', law.documents.length],
                ['Amendments in force', law.amendmentsInForce.length],
                ['Notifications in force', law.notificationsInForce.length],
                ['Provisions in force', law.provisionsInForce],
              ].map(([label, value]) => (
                <div key={String(label)} className="rounded-xl border border-slate-200 bg-white p-4">
                  <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">{label}</p>
                  <p className="mt-1 text-2xl font-semibold tabular-nums tracking-[-0.03em] text-[#102d4b]">{Number(value).toLocaleString('en-IN')}</p>
                </div>
              ))}
            </div>

            <Card>
              <CardHeader title="Documents in force" subtitle="Each document's authority level, legal effect and validity window on that date." icon={BookOpen} />
              {law.documents.length === 0 ? (
                <Empty title="Nothing in force on this date" body="No indexed document has a validity window covering the chosen date. Index the document under Legal Knowledge Library, or check its effective-from date." />
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[820px] text-left">
                    <thead>
                      <tr className="border-b border-slate-100 text-[10px] uppercase tracking-[0.13em] text-slate-400">
                        <th className="px-4 py-3 font-semibold">Document</th>
                        <th className="px-4 py-3 font-semibold">Family</th>
                        <th className="px-4 py-3 font-semibold">Level</th>
                        <th className="px-4 py-3 font-semibold">Legal effect</th>
                        <th className="px-4 py-3 font-semibold">Valid from</th>
                        <th className="px-4 py-3 font-semibold">Valid to</th>
                        <th className="px-4 py-3 font-semibold">Current</th>
                      </tr>
                    </thead>
                    <tbody>
                      {law.documents.map((document) => (
                        <tr key={document.id} className="border-b border-slate-50 text-xs text-[#173a5b] last:border-0 hover:bg-slate-50/70">
                          <td className="px-4 py-3">
                            <p className="font-semibold">{document.title}</p>
                            <p className="mt-0.5 text-[10px] text-slate-400">{document.code} · {document.kind.replaceAll('_', ' ')}</p>
                          </td>
                          <td className="px-4 py-3 text-slate-600">{document.family.replaceAll('_', ' ')}</td>
                          <td className="px-4 py-3 tabular-nums text-slate-600">{document.authorityLevel}</td>
                          <td className="px-4 py-3"><Badge tone={document.legalEffect === 'REPEALED' ? 'muted' : 'info'}>{document.legalEffect.replaceAll('_', ' ')}</Badge></td>
                          <td className="px-4 py-3 tabular-nums text-slate-600">{formatDate(document.effectiveFrom)}</td>
                          <td className="px-4 py-3 tabular-nums text-slate-600">{formatDate(document.effectiveTo)}</td>
                          <td className="px-4 py-3"><Badge tone={document.isCurrent ? 'success' : 'neutral'}>{document.isCurrent ? 'Yes' : 'Historical'}</Badge></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>

            {law.amendmentsInForce.length > 0 && (
              <Card>
                <CardHeader title="Amendments in force" subtitle="Retrospective amendments are flagged, because they change the position on a date already passed." icon={Scale} />
                <ul className="divide-y divide-slate-100">
                  {law.amendmentsInForce.map((amendment) => (
                    <li key={amendment.id} className="flex flex-wrap items-start gap-3 px-5 py-3">
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-semibold text-[#173a5b]">{amendment.reference}</p>
                        {amendment.summary && <p className="mt-0.5 text-[11px] leading-4 text-slate-500">{amendment.summary}</p>}
                      </div>
                      <Badge tone="neutral">{amendment.type.replaceAll('_', ' ')}</Badge>
                      <span className="text-[11px] tabular-nums text-slate-500">from {formatDate(amendment.effectiveFrom)}</span>
                      {amendment.retrospective && <Badge tone="warning">Retrospective</Badge>}
                    </li>
                  ))}
                </ul>
              </Card>
            )}

            {law.warnings.length > 0 && (
              <Card>
                <CardHeader title="Warnings" subtitle="Why this resolution may be incomplete." icon={ShieldCheck} />
                <ul className="space-y-2 px-5 py-4">{law.warnings.map((warning) => <li key={warning} className="text-[11px] leading-5 text-amber-800">• {warning}</li>)}</ul>
              </Card>
            )}
          </>
        )}
      </div>
    )
  }

  if (panel === 'Remedy catalogue') {
    return (
      <div className="space-y-5">
        <ViewHeader
          eyebrow="Menu 06 · Legal Research & Remedies"
          title="Remedy catalogue"
          description="State the problem and the engine returns the matching remedy, its forum, the provisions behind it, every applicable limitation window, the pre-deposit and interest it computes, and the evidence still missing."
        />

        <Card>
          <CardHeader title="Research a remedy" subtitle={`${REMEDY_CATALOGUE.length} catalogued problems. The engine matches on the problem statement, not on a keyword.`} icon={Gavel} />
          <form
            className="grid gap-4 px-5 py-4 md:grid-cols-2"
            onSubmit={(event) => {
              event.preventDefault()
              if (problem.trim().length < 3) return
              setRemedyQuery({ problem: problem.trim(), disputedAmount, triggerDate, fraud })
            }}
          >
            <Field label="Problem *" hint="For example: ITC denied because the supplier did not file GSTR-1" className="md:col-span-2">
              <textarea value={problem} onChange={(event) => setProblem(event.target.value)} rows={2} className={`${inputClass} h-auto py-2 leading-5`} placeholder="Describe the GST problem you need a remedy for" />
            </Field>
            <Field label="Disputed amount" hint="Used for the pre-deposit and interest computation.">
              <input type="number" min="0" step="0.01" value={disputedAmount} onChange={(event) => setDisputedAmount(event.target.value)} className={inputClass} placeholder="0" />
            </Field>
            <Field label="Trigger date" hint="The date the window starts running from.">
              <input type="date" value={triggerDate} onChange={(event) => setTriggerDate(event.target.value)} className={inputClass} />
            </Field>
            <label className="flex items-center gap-2 text-[11px] font-semibold text-[#173a5b] md:col-span-2">
              <input type="checkbox" checked={fraud} onChange={(event) => setFraud(event.target.checked)} className="size-4 rounded border-slate-300 text-primary focus:ring-cyan-500/20" />
              Suppression, fraud or wilful misstatement is alleged (Section 74 rather than Section 73)
            </label>
            <div className="md:col-span-2">
              <Button type="submit" variant="primary" disabled={problem.trim().length < 3}>Research remedy</Button>
            </div>
          </form>
        </Card>

        {remedyError ? (
          <ErrorNotice message={remedyError instanceof Error ? remedyError.message : 'The remedy engine could not complete'} />
        ) : !remedyQuery ? (
          <>
            <Card>
              <CardHeader title="Catalogued problems" subtitle="Select one to research it." icon={BookOpen} />
              <div className="grid gap-2 px-5 py-4 md:grid-cols-2 xl:grid-cols-3">
                {REMEDY_CATALOGUE.map((item) => (
                  <button
                    key={item.problem}
                    onClick={() => { setProblem(item.problem); setRemedyQuery({ problem: item.problem, disputedAmount, triggerDate, fraud }) }}
                    className="rounded-lg border border-slate-200 bg-white p-3 text-left transition hover:border-cyan-300 hover:bg-cyan-50/40"
                  >
                    <p className="text-[11px] font-semibold leading-4 text-[#173a5b]">{item.problem}</p>
                    <p className="mt-1.5 text-[10px] text-slate-400">{item.category} · {item.forum}</p>
                  </button>
                ))}
              </div>
            </Card>
          </>
        ) : remedyLoading && !remedy ? (
          <Loading label="Researching the remedy" />
        ) : remedy ? (
          <>
            <Card>
              <CardHeader
                title={remedy.matched ? remedy.matched.problem : 'No catalogued remedy matched'}
                subtitle={remedy.matched ? `${remedy.matched.category} · forum: ${remedy.matched.forum}` : 'The engine could not match this problem to a catalogued remedy. It still returns the limitation windows and the evidence gaps.'}
                icon={Gavel}
                action={remedy.reviewRequired ? <Badge tone="warning">Professional review required</Badge> : <Badge tone="success">No review gate</Badge>}
              />
              <div className="space-y-4 px-5 py-4">
                {remedy.matched && (
                  <div className="rounded-lg border border-cyan-100 bg-cyan-50/50 p-4">
                    <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-primary">Response</p>
                    <p className="mt-1.5 text-xs leading-5 text-[#173a5b]">{remedy.matched.response}</p>
                    <div className="mt-3 flex flex-wrap gap-1.5">
                      {remedy.matched.provisions.map((provision) => <Badge key={provision} tone="neutral">{provision}</Badge>)}
                    </div>
                  </div>
                )}

                <div>
                  <p className="mb-2 text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">Structured answer parts</p>
                  <dl className="grid gap-2 md:grid-cols-2">
                    {Object.entries(remedy.parts).map(([key, value]) => (
                      <div key={key} className="rounded-lg bg-slate-50 px-3 py-2">
                        <dt className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">{key}</dt>
                        <dd className="mt-1 text-[11px] leading-4 text-[#173a5b]">{value || 'Not evidenced'}</dd>
                      </div>
                    ))}
                  </dl>
                </div>
              </div>
            </Card>

            {remedy.limitation.length > 0 && (
              <Card>
                <CardHeader title="Limitation windows" subtitle="Every window that could apply. Which one governs depends on facts only a professional can settle." icon={CalendarRange} />
                <ul className="divide-y divide-slate-100">
                  {remedy.limitation.map((window) => (
                    <li key={window.ruleKey} className="flex flex-wrap items-start gap-3 px-5 py-3">
                      <Badge tone={limitationTone(window.status)}>{window.status.replaceAll('_', ' ')}</Badge>
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-semibold text-[#173a5b]">{window.label}</p>
                        <p className="mt-0.5 text-[11px] text-slate-500">{window.provision} · {window.basis}</p>
                        {window.notes.length > 0 && <ul className="mt-1.5 space-y-0.5">{window.notes.map((note) => <li key={note} className="text-[10px] leading-4 text-slate-400">— {note}</li>)}</ul>}
                      </div>
                      <div className="text-right text-[11px]">
                        <p className="font-semibold tabular-nums text-[#173a5b]">{formatDate(window.deadline)}</p>
                        {window.extendedDeadline && <p className="text-[10px] text-slate-400">extended {formatDate(window.extendedDeadline)}</p>}
                        <p className={`mt-0.5 text-[10px] font-semibold tabular-nums ${window.daysRemaining < 0 ? 'text-rose-600' : window.daysRemaining < 30 ? 'text-amber-600' : 'text-slate-500'}`}>
                          {window.daysRemaining < 0 ? `${Math.abs(window.daysRemaining)} days past` : `${window.daysRemaining} days left`}
                        </p>
                      </div>
                    </li>
                  ))}
                </ul>
              </Card>
            )}

            <div className="grid gap-5 lg:grid-cols-2">
              {remedy.preDeposit && (
                <Card>
                  <CardHeader title="Pre-deposit" subtitle={`${remedy.preDeposit.provision} · ${remedy.preDeposit.percent}% of the disputed base.`} icon={Scale} />
                  <dl className="space-y-2 px-5 py-4 text-[11px]">
                    {[
                      ['Forum', remedy.preDeposit.forum],
                      ['Disputed base', formatAmount(remedy.preDeposit.base)],
                      ['Required deposit', formatAmount(remedy.preDeposit.required)],
                      ['Already deposited', formatAmount(remedy.preDeposit.alreadyDeposited)],
                      ['Balance payable', formatAmount(remedy.preDeposit.balance)],
                    ].map(([label, value]) => (
                      <div key={String(label)} className="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-2">
                        <dt className="text-slate-500">{label}</dt>
                        <dd className="font-bold tabular-nums text-[#102d4b]">{value}</dd>
                      </div>
                    ))}
                    <p className="pt-1 leading-4 text-slate-500">{remedy.preDeposit.admissionCondition}</p>
                  </dl>
                </Card>
              )}

              {remedy.interest && (
                <Card>
                  <CardHeader title="Interest" subtitle={`${remedy.interest.provision} · ${remedy.interest.ratePercent}% on ${formatAmount(remedy.interest.computedOn)} for ${remedy.interest.days} days.`} icon={Scale} />
                  <div className="space-y-3 px-5 py-4">
                    <p className="text-2xl font-semibold tabular-nums tracking-[-0.03em] text-[#102d4b]">{formatAmount(remedy.interest.interest)}</p>
                    <p className="rounded-lg bg-slate-50 px-3 py-2 font-mono text-[10px] leading-4 text-slate-600">{remedy.interest.formula}</p>
                    <Badge tone="neutral">{remedy.interest.basis.replaceAll('_', ' ')}</Badge>
                  </div>
                </Card>
              )}
            </div>

            {remedy.evidenceGaps.length > 0 && (
              <Card>
                <CardHeader title="Evidence gaps" subtitle="What must be obtained before this remedy can be pursued." icon={ShieldCheck} />
                <ul className="space-y-2 px-5 py-4">{remedy.evidenceGaps.map((gap) => <li key={gap} className="text-[11px] leading-5 text-amber-800">• {gap}</li>)}</ul>
              </Card>
            )}

            {remedy.relatedRecords.length > 0 && (
              <Card>
                <CardHeader title="Related records in scope" subtitle="What the engine found in your own data for this problem." icon={BookOpen} />
                <div className="flex flex-wrap gap-2 px-5 py-4">
                  {remedy.relatedRecords.map((record) => (
                    <Badge key={record.kind} tone={record.count > 0 ? 'info' : 'muted'}>{record.kind.replaceAll('_', ' ')}: {record.count}</Badge>
                  ))}
                </div>
              </Card>
            )}

            {remedy.warnings.length > 0 && (
              <Card>
                <CardHeader title="Warnings" icon={ShieldCheck} subtitle="Limits on what this remedy research concludes." />
                <ul className="space-y-2 px-5 py-4">{remedy.warnings.map((warning) => <li key={warning} className="text-[11px] leading-5 text-amber-800">• {warning}</li>)}</ul>
              </Card>
            )}
          </>
        ) : null}
      </div>
    )
  }

  // ---- AI GST research
  return (
    <div className="space-y-5">
      <ViewHeader
        eyebrow="Menu 06 · Legal Research & Remedies"
        title="AI GST research"
        description="The model answers only from an evidence pack the deterministic engines build from your own records — the bitemporal law-as-of walk, the authority hierarchy, the remedy catalogue, GSTR-2B reconciliation and the 100-dimension audit. It cannot compute a statutory number itself."
      />

      <Card>
        <CardHeader title="Ask a GST question" subtitle={`Law resolved as of ${asOfDate}. Scope: ${jurisdictionCode ?? 'all jurisdictions'}.`} icon={Sparkles} />
        <form className="space-y-4 px-5 py-4" onSubmit={runResearch}>
          <Field label="Question *" hint="Be specific about the transaction, the period and the jurisdiction.">
            <textarea value={question} onChange={(event) => setQuestion(event.target.value)} rows={3} className={`${inputClass} h-auto py-2 leading-5`} placeholder="For example: Is ITC available on goods used to construct an immovable property when the supplier filed GSTR-1 late?" />
          </Field>
          <div className="grid gap-4 md:grid-cols-3">
            <Field label="Law as of">
              <input type="date" value={asOfDate} max={today} onChange={(event) => setAsOfDate(event.target.value)} className={inputClass} />
            </Field>
            <Field label="Disputed amount" hint="Feeds the remedy and pre-deposit engines.">
              <input type="number" min="0" step="0.01" value={disputedAmount} onChange={(event) => setDisputedAmount(event.target.value)} className={inputClass} placeholder="0" />
            </Field>
            <label className="flex items-end gap-2 pb-2.5 text-[11px] font-semibold text-[#173a5b]">
              <input type="checkbox" checked={includeMultiAgent} onChange={(event) => setIncludeMultiAgent(event.target.checked)} className="size-4 rounded border-slate-300 text-primary focus:ring-cyan-500/20" />
              Include multi-agent reasoning
            </label>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <Button type="submit" variant="primary" disabled={running || question.trim().length < 3}>
              {running ? 'Running engines and researching…' : 'Research'}
            </Button>
            <p className="text-[10px] text-slate-400">Runs up to eight engines before the model is called. This can take a minute.</p>
          </div>
          {researchError && <ErrorNotice message={researchError} />}
        </form>
      </Card>

      {running && <Loading label="Building the evidence pack" />}

      {research && !running && (
        <>
          <Card>
            <CardHeader
              title="Answer"
              subtitle={`Model ${research.model} · ${research.evidenceLines} evidence lines from ${research.enginesRun.length} engines.`}
              icon={Sparkles}
              action={<Badge tone="info">Evidence-grounded</Badge>}
            />
            <div className="space-y-3 px-5 py-4">
              <div className="flex flex-wrap gap-1.5">
                {research.enginesRun.map((engine) => <Badge key={engine} tone="success">{engine}</Badge>)}
              </div>
              {research.engineErrors.length > 0 && (
                <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3">
                  <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-amber-700">Engines that could not complete</p>
                  <ul className="mt-1.5 space-y-1">{research.engineErrors.map((item) => <li key={item} className="text-[11px] leading-4 text-amber-800">• {item}</li>)}</ul>
                </div>
              )}
              <article className="whitespace-pre-wrap text-xs leading-6 text-[#173a5b]">{research.answer}</article>
              <p className="rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-[11px] leading-5 text-slate-600">{research.disclaimer}</p>
            </div>
          </Card>

          <Card>
            <CardHeader title="Required answer structure" subtitle="The ten parts every research answer must carry. The model is instructed to write “Not evidenced” under any part the pack cannot support." icon={BookOpen} />
            <ol className="grid gap-2 px-5 py-4 md:grid-cols-2">
              {research.answerParts.map((part, index) => (
                <li key={part} className="flex items-start gap-2 rounded-lg bg-slate-50 px-3 py-2">
                  <span className="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full bg-[#08233f] text-[9px] font-bold tabular-nums text-white">{index + 1}</span>
                  <span className="text-[11px] leading-4 text-[#173a5b]">{part}</span>
                </li>
              ))}
            </ol>
          </Card>
        </>
      )}

      {!research && !running && (
        <Card>
          <CardHeader title="What the assistant will not do" subtitle="Guardrails enforced by the route, not by a prompt alone." icon={ShieldCheck} />
          <ul className="space-y-2.5 px-5 py-4 text-[11px] leading-5 text-slate-600">
            <li className="flex gap-2"><Badge tone={riskTone('HIGH')}>Never</Badge><span>Invent a section, notification, circular, judgment, rate, HSN or SAC code, GSTIN, date or amount.</span></li>
            <li className="flex gap-2"><Badge tone={riskTone('HIGH')}>Never</Badge><span>Compute a statutory number itself — it may only quote what an engine already computed.</span></li>
            <li className="flex gap-2"><Badge tone={riskTone('HIGH')}>Never</Badge><span>State that a position is safe, settled, exempt or compliant.</span></li>
            <li className="flex gap-2"><Badge tone={statusTone('PENDING')}>Always</Badge><span>Name the missing record when the evidence pack cannot support a part of the answer.</span></li>
            <li className="flex gap-2"><Badge tone={statusTone('PENDING')}>Always</Badge><span>Resolve the law as of the transaction date, and say so when the wording has since changed.</span></li>
          </ul>
        </Card>
      )}
    </div>
  )
}
