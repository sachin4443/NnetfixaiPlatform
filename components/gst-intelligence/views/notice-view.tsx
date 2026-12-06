'use client'

import { useState } from 'react'
import { FileSearch, FileText, Gavel, Hourglass, Upload } from 'lucide-react'
import { NOTICE_TYPES } from '@/lib/gst-intelligence/constants'
import { Badge, Button, Card, CardHeader, Field, Metric, ViewHeader, formatAmount, formatDate, inputClass, riskTone } from '../primitives'
import { postGst, useRecords, useSurface, type SurfaceProps } from './shared'
import { Outcome, Pill, SimpleTable, Warnings, fileInputClass } from './bits'

type Limitation = { ruleKey: string; provision: string; label: string; triggerDate: string; deadline: string; extendedDeadline: string | null; daysRemaining: number; status: string; basis: string; notes: string[] }
type NoticeAnalysis = {
  noticeType: string
  classification: { provision: string; label: string; basis: string; severity: string }
  allegations: { section: string; label: string; provision: string }[]
  limitation: Limitation[]
  exposure: { tax: number; penalty: number; interest: number; preDeposit: number; total: number; formula: string }
  workflow: { step: number; description: string; status: string; detail: string }[]
  remedies: { problem: string; response: string; category: string; forum: string; provisions: string[] }[]
  provisionsApplied: string[]
  warnings: string[]
}
type Extraction = Record<string, unknown> & { confidence: Record<string, string>; sections: string[] }
type IngestResult = { extracted: Extraction; text: string; ocr: boolean; ocrConfidence: number | null; warnings: string[]; noticeId: string | null }

const FIELD_LABELS: [string, string][] = [
  ['reference', 'Reference'], ['din', 'DIN'], ['form', 'Form'], ['noticeType', 'Notice type'], ['gstin', 'GSTIN'],
  ['legalName', 'Taxpayer'], ['noticeDate', 'Notice date'], ['responseDueDate', 'Reply due'], ['hearingDate', 'Hearing'],
  ['financialYear', 'Financial year'], ['issuingAuthority', 'Authority'], ['demandTax', 'Tax'], ['demandInterest', 'Interest'],
  ['demandPenalty', 'Penalty'], ['totalExposure', 'Total'],
]

/** Menu 09 — Notice Intelligence. */
export function NoticeView({ panel, scope, companyId, onNotice, onRefresh }: SurfaceProps) {
  if (panel === 'Notice register') return <NoticeUpload companyId={companyId} onNotice={onNotice} onRefresh={onRefresh} />
  if (panel === 'Draft replies') return <DraftReplies scope={scope} onNotice={onNotice} />
  return <NoticeAnalyser scope={scope} panel={panel} />
}

function NoticeUpload({ companyId, onNotice, onRefresh }: { companyId: string | null; onNotice: (message: string) => void; onRefresh: () => void }) {
  const [file, setFile] = useState<File | null>(null)
  const [busy, setBusy] = useState(false)
  const [preview, setPreview] = useState<IngestResult | null>(null)
  const [outcome, setOutcome] = useState<{ kind: 'ok' | 'error'; message: string } | null>(null)

  async function send(save: boolean) {
    if (!file) { setOutcome({ kind: 'error', message: 'Choose the notice (PDF, scanned PDF, Word or text).' }); return }
    if (save && !companyId) { setOutcome({ kind: 'error', message: 'Choose the company at the top before saving the notice.' }); return }
    setBusy(true)
    setOutcome(null)
    try {
      const form = new FormData()
      form.set('file', file)
      if (companyId) form.set('companyId', companyId)
      form.set('save', save ? 'true' : 'false')
      const result = await postGst<IngestResult>('/api/gst-intelligence/notices', form)
      setPreview(result)
      if (result.noticeId) {
        setOutcome({ kind: 'ok', message: 'Notice saved to the register with its allegations and limitation. Review the extracted fields in the register below.' })
        onNotice('Notice saved')
        onRefresh()
      }
    } catch (error) {
      setOutcome({ kind: 'error', message: error instanceof Error ? error.message : 'The notice could not be read' })
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-5">
      <ViewHeader eyebrow="Menu 09 · Notice Intelligence" title="Notice register" description="Upload a GST notice. Text PDFs are read directly and scans with OCR; the reference, DIN, sections, dates and demand are extracted for you to check before saving." />
      <Card>
        <CardHeader title="Upload a notice" subtitle="PDF, scanned PDF, Word or text, up to 10 MB." icon={Upload} />
        <div className="flex flex-col gap-3 px-5 py-4 md:flex-row md:items-end">
          <Field label="Notice file" className="flex-1"><input type="file" accept=".pdf,.txt,.docx" onChange={(event) => { setFile(event.target.files?.[0] ?? null); setPreview(null) }} className={fileInputClass} /></Field>
          <Button onClick={() => void send(false)} disabled={busy}>{busy ? 'Reading…' : 'Read and preview'}</Button>
          <Button variant="primary" onClick={() => void send(true)} disabled={busy || !preview}>Save to register</Button>
        </div>
        {outcome && <div className="px-5 pb-4"><Outcome kind={outcome.kind} message={outcome.message} /></div>}
      </Card>
      {preview && (
        <Card>
          <CardHeader title="Extracted fields" subtitle={preview.ocr ? `Read with OCR${preview.ocrConfidence ? ` · confidence ${Math.round(preview.ocrConfidence)}%` : ''}` : 'Read from the PDF text layer'} icon={FileSearch} />
          <div className="grid gap-x-6 gap-y-2 px-5 py-4 sm:grid-cols-2 lg:grid-cols-3">
            {FIELD_LABELS.map(([key, label]) => {
              const value = preview.extracted[key]
              const confidence = preview.extracted.confidence?.[key] ?? 'missing'
              return (
                <div key={key} className="flex items-center justify-between gap-2 border-b border-slate-100 py-1.5 text-[11px]">
                  <span className="text-slate-500">{label}</span>
                  <span className="flex items-center gap-2 text-right font-semibold text-[#173a5b]">
                    {value === null || value === undefined || value === '' ? '—' : typeof value === 'number' ? formatAmount(value) : String(value)}
                    <Badge tone={confidence === 'high' ? 'success' : confidence === 'low' ? 'warning' : 'muted'}>{confidence}</Badge>
                  </span>
                </div>
              )
            })}
            <div className="flex items-center justify-between gap-2 py-1.5 text-[11px]"><span className="text-slate-500">Sections</span><span className="font-semibold text-[#173a5b]">{preview.extracted.sections.join(', ') || '—'}</span></div>
          </div>
          <details className="border-t border-slate-100 px-5 py-3 text-[11px] text-slate-500">
            <summary className="cursor-pointer font-semibold">Text read from the file</summary>
            <pre className="mt-2 max-h-64 overflow-auto whitespace-pre-wrap rounded-lg bg-slate-50 p-3 font-mono text-[10px] leading-4">{preview.text}</pre>
          </details>
        </Card>
      )}
      <Warnings items={preview?.warnings} title="Check before saving" />
    </div>
  )
}

function NoticeAnalyser({ scope, panel }: { scope: string; panel: string }) {
  const today = new Date().toISOString().slice(0, 10)
  const [input, setInput] = useState({ noticeType: 'DEMAND_S73', section: 'Section 73', taxAmount: '500000', interestAmount: '0', penaltyAmount: '50000', noticeDate: today, relevantDate: '', fraud: 'false' })
  const [submitted, setSubmitted] = useState(input)
  const extra = { ...submitted, section: submitted.section.split(',').map((item) => item.trim()).filter(Boolean) }
  const { result, isLoading } = useSurface<NoticeAnalysis>('notice', scope, extra)
  const set = (key: keyof typeof input) => (event: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setInput({ ...input, [key]: event.target.value })

  return (
    <div className="space-y-5">
      <ViewHeader eyebrow="Menu 09 · Notice Intelligence" title={panel} description="Every limitation window that may apply and the full exposure (tax, interest, penalty and the appeal pre-deposit), computed by the engine from the facts below." />
      <Card>
        <CardHeader title="Notice facts" icon={Gavel} />
        <div className="grid gap-4 px-5 py-4 md:grid-cols-4">
          <Field label="Notice type"><select value={input.noticeType} onChange={set('noticeType')} className={inputClass}>{NOTICE_TYPES.map((type) => <option key={type} value={type}>{type.replaceAll('_', ' ')}</option>)}</select></Field>
          <Field label="Sections cited" hint="Comma separated"><input value={input.section} onChange={set('section')} className={inputClass} /></Field>
          <Field label="Notice date"><input type="date" value={input.noticeDate} onChange={set('noticeDate')} className={inputClass} /></Field>
          <Field label="Relevant date" hint="Due date of the annual return for the year"><input type="date" value={input.relevantDate} onChange={set('relevantDate')} className={inputClass} /></Field>
          <Field label="Tax (₹)"><input value={input.taxAmount} onChange={set('taxAmount')} className={inputClass} /></Field>
          <Field label="Interest (₹)"><input value={input.interestAmount} onChange={set('interestAmount')} className={inputClass} /></Field>
          <Field label="Penalty (₹)"><input value={input.penaltyAmount} onChange={set('penaltyAmount')} className={inputClass} /></Field>
          <Field label="Fraud / suppression alleged?"><select value={input.fraud} onChange={set('fraud')} className={inputClass}><option value="false">No</option><option value="true">Yes</option></select></Field>
        </div>
        <div className="border-t border-slate-100 px-5 py-3"><Button variant="primary" onClick={() => setSubmitted(input)}>Analyse</Button></div>
      </Card>

      {isLoading && !result ? <p className="text-[11px] text-slate-400">Analysing…</p> : result && (
        <>
          <Card>
            <CardHeader title={result.classification.label} subtitle={`${result.classification.provision} · ${result.classification.basis}`} icon={FileText} action={<Badge tone={riskTone(result.classification.severity)}>{result.classification.severity}</Badge>} />
          </Card>
          <div className="grid gap-3 sm:grid-cols-5">
            <Metric label="Tax" value={formatAmount(result.exposure.tax)} />
            <Metric label="Interest" value={formatAmount(result.exposure.interest)} />
            <Metric label="Penalty" value={formatAmount(result.exposure.penalty)} />
            <Metric label="Appeal pre-deposit" value={formatAmount(result.exposure.preDeposit)} tone="info" />
            <Metric label="Total exposure" value={formatAmount(result.exposure.total)} tone="warning" />
          </div>
          <p className="text-[11px] text-slate-500">{result.exposure.formula}</p>
          <Card>
            <CardHeader title="Limitation windows" subtitle="Which window applies depends on facts the professional must settle." icon={Hourglass} />
            <SimpleTable
              head={['Window', 'Provision', 'From', 'Deadline', 'Days left', 'Status']}
              rows={result.limitation.map((row) => [
                <span key="l" className="font-semibold text-[#173a5b]">{row.label}<span className="block text-[10px] font-normal text-slate-400">{row.basis}</span></span>,
                row.provision, formatDate(row.triggerDate), formatDate(row.extendedDeadline ?? row.deadline), row.daysRemaining,
                <Pill key="s" tone={row.status === 'EXPIRED' ? 'danger' : row.status === 'DUE_SOON' ? 'warning' : 'success'}>{row.status.replaceAll('_', ' ')}</Pill>,
              ])}
            />
          </Card>
          <Card>
            <CardHeader title="Response workflow" />
            <SimpleTable head={['Step', 'What', 'Status', 'Detail']} rows={result.workflow.map((step) => [step.step, step.description, <Pill key="s" tone={step.status === 'REQUIRES_HUMAN' ? 'warning' : step.status === 'COMPLETE' ? 'success' : 'info'}>{step.status.replaceAll('_', ' ')}</Pill>, step.detail])} />
          </Card>
          <Warnings items={result.warnings} />
        </>
      )}
    </div>
  )
}

function DraftReplies({ scope, onNotice }: { scope: string; onNotice: (message: string) => void }) {
  const { rows, isLoading, refresh } = useRecords('notice', scope)
  const [busy, setBusy] = useState<string | null>(null)
  const [draft, setDraft] = useState<{ noticeId: string; draft: string; reviewCaseId: string | null } | null>(null)
  const [error, setError] = useState<string | null>(null)

  async function makeDraft(noticeId: string) {
    setBusy(noticeId)
    setError(null)
    try {
      const result = await postGst<{ noticeId: string; draft: string; reviewCaseId: string | null }>('/api/gst-intelligence/notices/reply', { noticeId })
      setDraft(result)
      onNotice('Draft reply prepared and sent for review')
      refresh()
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : 'The draft could not be prepared')
    } finally {
      setBusy(null)
    }
  }

  return (
    <div className="space-y-5">
      <ViewHeader eyebrow="Menu 09 · Notice Intelligence" title="Draft replies" description="An issue-wise draft built from the notice, its allegations and the provisions in the library. Every draft is marked AI DRAFT — NOT FILED and goes to an expert review case." />
      <Card>
        <CardHeader title="Notices" subtitle="Upload notices under Notice register." icon={FileText} />
        {isLoading && !rows.length ? <p className="px-5 py-4 text-[11px] text-slate-400">Loading notices…</p> : (
          <SimpleTable
            empty="No notices yet. Upload one under Notice register."
            head={['Reference', 'Type', 'Reply due', 'Exposure', 'Status', 'Review', '']}
            rows={rows.map((row) => [
              <span key="r" className="font-semibold text-[#173a5b]">{String(row.notice_reference)}</span>,
              String(row.notice_type).replaceAll('_', ' '), formatDate(row.response_due_date), formatAmount(row.total_exposure),
              <Pill key="s" tone="info">{String(row.status).replaceAll('_', ' ')}</Pill>,
              <Pill key="v" tone={row.review_status === 'APPROVED' ? 'success' : 'warning'}>{String(row.review_status).replaceAll('_', ' ')}</Pill>,
              <Button key="b" onClick={() => void makeDraft(String(row.id))} disabled={busy !== null}>{busy === row.id ? 'Drafting…' : row.reply_draft ? 'Redraft' : 'Draft reply'}</Button>,
            ])}
          />
        )}
      </Card>
      {error && <Outcome kind="error" message={error} />}
      {draft && (
        <Card>
          <CardHeader title="Draft reply" subtitle={draft.reviewCaseId ? 'Sent to Auditor & Expert Panel → Review cases' : 'Draft'} />
          <pre className="max-h-[480px] overflow-auto whitespace-pre-wrap px-5 py-4 font-sans text-xs leading-5 text-[#173a5b]">{draft.draft}</pre>
        </Card>
      )}
    </div>
  )
}
