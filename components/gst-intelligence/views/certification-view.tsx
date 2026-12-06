'use client'

import { useEffect, useState } from 'react'
import useSWR from 'swr'
import { BadgeCheck, ClipboardCheck, UserCheck } from 'lucide-react'
import { Button, Card, CardHeader, Field, Metric, ViewHeader, formatDate, inputClass, riskTone, verificationTone } from '../primitives'
import { postGst, useSurface, type SurfaceProps } from './shared'
import { Outcome, Pill, SimpleTable, Warnings } from './bits'

type Certification = {
  experts: { id: string; name: string; category: string; verificationStatus: string; specialisations: string[]; assigned: number; approved: number; returned: number }[]
  reviews: { id: string; reviewType: string; title: string; status: string; priority: string; requestedAt: string | null; dueAt: string | null; expert: string | null; subject: string | null }[]
  totals: { pending: number; inReview: number; approved: number; returned: number; rejected: number; escalated: number; verifiedExperts: number; blockedPublications: number }
  byType: { reviewType: string; pending: number; approved: number }[]
  warnings: string[]
}

const fetcher = (url: string) => fetch(url).then((response) => response.json())

/** Menu 12 — Auditor & Expert Panel: reviewers, open cases and recorded decisions. */
export function CertificationView({ panel, scope, onNotice, onRefresh }: SurfaceProps) {
  const { result, refresh } = useSurface<Certification>('certification', scope)
  const { data: meta } = useSWR<{ checklist: string[]; decisions: string[] }>('/api/gst-intelligence/reviews/decision', fetcher)
  const [caseId, setCaseId] = useState('')
  const [expertId, setExpertId] = useState('')
  const [decision, setDecision] = useState('APPROVE')
  const [comments, setComments] = useState('')
  const [conflict, setConflict] = useState(false)
  const [checks, setChecks] = useState<Record<string, boolean>>({})
  const [busy, setBusy] = useState(false)
  const [outcome, setOutcome] = useState<{ kind: 'ok' | 'error'; message: string } | null>(null)

  const open = (result?.reviews ?? []).filter((review) => !['APPROVED', 'REJECTED'].includes(review.status))
  const verified = (result?.experts ?? []).filter((expert) => expert.verificationStatus === 'VERIFIED')

  useEffect(() => { if (!caseId && open[0]) setCaseId(open[0].id) }, [open, caseId])
  useEffect(() => { if (!expertId && verified[0]) setExpertId(verified[0].id) }, [verified, expertId])

  async function decide() {
    if (!caseId || !expertId) { setOutcome({ kind: 'error', message: 'Choose the review case and a verified reviewer.' }); return }
    setBusy(true)
    setOutcome(null)
    try {
      const response = await postGst<{ status: string; note: string }>('/api/gst-intelligence/reviews/decision', { reviewCaseId: caseId, expertId, decision, comments, conflictDeclared: conflict, checklist: checks })
      setOutcome({ kind: 'ok', message: `Review case is now ${response.status.replaceAll('_', ' ')}. ${response.note ?? ''}` })
      onNotice('Review decision recorded')
      setCaseId('')
      setChecks({})
      refresh()
      onRefresh()
    } catch (error) {
      setOutcome({ kind: 'error', message: error instanceof Error ? error.message : 'The decision could not be recorded' })
    } finally {
      setBusy(false)
    }
  }

  const totals = result?.totals
  return (
    <div className="space-y-5">
      <ViewHeader eyebrow="Menu 12 · Auditor & Expert Panel" title={panel} description="Only a verified, active expert with no conflict can decide a review. Critical matters need two independent approvals. Legal updates, research answers and notice replies stay drafts until approved here." />
      <div className="grid gap-3 sm:grid-cols-4">
        <Metric label="Open cases" value={(totals?.pending ?? 0) + (totals?.inReview ?? 0)} tone="warning" />
        <Metric label="Approved" value={totals?.approved ?? 0} tone="success" />
        <Metric label="Verified experts" value={totals?.verifiedExperts ?? 0} />
        <Metric label="Publications on hold" value={totals?.blockedPublications ?? 0} tone="info" />
      </div>

      <Card>
        <CardHeader title="Record a decision" subtitle="Add reviewers under Expert profiles; set Verification status to VERIFIED once their credentials are checked." icon={ClipboardCheck} />
        <div className="grid gap-4 px-5 py-4 md:grid-cols-3">
          <Field label="Review case">
            <select value={caseId} onChange={(event) => setCaseId(event.target.value)} className={inputClass}>
              <option value="">Choose…</option>
              {open.map((review) => <option key={review.id} value={review.id}>[{review.priority}] {review.title}</option>)}
            </select>
          </Field>
          <Field label="Reviewer">
            <select value={expertId} onChange={(event) => setExpertId(event.target.value)} className={inputClass}>
              <option value="">Choose…</option>
              {verified.map((expert) => <option key={expert.id} value={expert.id}>{expert.name} · {expert.category.replaceAll('_', ' ')}</option>)}
            </select>
          </Field>
          <Field label="Decision">
            <select value={decision} onChange={(event) => setDecision(event.target.value)} className={inputClass}>
              {(meta?.decisions ?? ['APPROVE']).map((item) => <option key={item} value={item}>{item.replaceAll('_', ' ')}</option>)}
            </select>
          </Field>
          <Field label="Comments" className="md:col-span-3"><textarea value={comments} onChange={(event) => setComments(event.target.value)} className={`${inputClass} h-20 py-2`} /></Field>
        </div>
        {decision.startsWith('APPROVE') && (
          <div className="grid gap-1.5 border-t border-slate-100 px-5 py-3 sm:grid-cols-2">
            {(meta?.checklist ?? []).map((item) => (
              <label key={item} className="flex items-center gap-2 text-[11px] text-slate-600">
                <input type="checkbox" checked={checks[item] === true} onChange={(event) => setChecks({ ...checks, [item]: event.target.checked })} />
                {item}
              </label>
            ))}
          </div>
        )}
        <div className="flex flex-wrap items-center gap-3 border-t border-slate-100 px-5 py-3">
          <label className="flex items-center gap-2 text-[11px] text-slate-600"><input type="checkbox" checked={conflict} onChange={(event) => setConflict(event.target.checked)} />I have a conflict of interest in this matter</label>
          <Button variant="primary" onClick={() => void decide()} disabled={busy}>{busy ? 'Saving…' : 'Record decision'}</Button>
          {outcome && <Outcome kind={outcome.kind} message={outcome.message} />}
        </div>
      </Card>

      <Card>
        <CardHeader title="Review cases" icon={BadgeCheck} />
        <SimpleTable
          empty="No review cases yet. They open automatically for legal updates, high-risk research and notice replies."
          head={['Case', 'Type', 'Priority', 'Requested', 'Due', 'Reviewer', 'Status']}
          rows={(result?.reviews ?? []).map((review) => [
            <span key="t" className="block max-w-[280px] font-semibold text-[#173a5b]">{review.title}<span className="block text-[10px] font-normal text-slate-400">{review.subject ?? ''}</span></span>,
            review.reviewType.replaceAll('_', ' '),
            <Pill key="p" tone={riskTone(review.priority)}>{review.priority}</Pill>,
            formatDate(review.requestedAt), formatDate(review.dueAt), review.expert ?? '—',
            <Pill key="s" tone={review.status === 'APPROVED' ? 'success' : review.status === 'REJECTED' ? 'danger' : 'warning'}>{review.status.replaceAll('_', ' ')}</Pill>,
          ])}
        />
      </Card>

      <Card>
        <CardHeader title="Expert panel" icon={UserCheck} />
        <SimpleTable
          empty="No experts yet. Add them under Expert profiles."
          head={['Expert', 'Category', 'Verification', 'Assigned', 'Approved', 'Returned']}
          rows={(result?.experts ?? []).map((expert) => [
            <span key="n" className="font-semibold text-[#173a5b]">{expert.name}</span>,
            expert.category.replaceAll('_', ' '),
            <Pill key="v" tone={verificationTone(expert.verificationStatus)}>{expert.verificationStatus}</Pill>,
            expert.assigned, expert.approved, expert.returned,
          ])}
        />
      </Card>
      <Warnings items={result?.warnings} />
    </div>
  )
}
