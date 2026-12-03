'use client'

import { useState } from 'react'
import { AlertTriangle, CheckCircle2, Play, Scale, ShieldCheck, UserCheck } from 'lucide-react'
import type { ViewContext } from '../workspace'
import { Badge, BarRow, Button, Card, CardHeader, Empty, ErrorNotice, Loading, Metric, complianceTone, titleCase } from '../primitives'
import { scopeQuery, useSurface } from './use-surface'

type Finding = {
  rule_code: string
  rule_name: string
  legal_provision: string | null
  authority_key: string | null
  result: string
  severity: string | null
  expected_value: string | null
  actual_value: string | null
  variance: string | number | null
  evidence_reference: string | null
  professional_review_required: boolean | string | null
  reviewed_by: string | null
  corrective_action: string | null
}

type Evaluation = {
  id: string
  overall_result: string | null
  evaluation_date: string | null
  total_rules: number | string | null
  compliant_count: number | string | null
  non_compliant_count: number | string | null
  review_required_count: number | string | null
  evaluated_by: string | null
}

type ComplianceResponse = { evaluation: Evaluation | null; findings: Finding[] }

/**
 * Menu 08 · Compliance evaluation.
 *
 * Runs the stored DTCP, CMDA, panchayat and RERA rules against the property's
 * own records. Every finding carries the legal provision it came from, the
 * expected versus actual value, and the evidence reference — so a conclusion is
 * auditable rather than asserted.
 */
export function ComplianceEvaluationView({ context }: { context: ViewContext }) {
  const { companyId, propertyId, onNotice, onNavigate } = context
  const { data, error, isLoading, mutate } = useSurface<ComplianceResponse>('compliance', { companyId, propertyId })
  const [running, setRunning] = useState(false)
  const [runError, setRunError] = useState<string | null>(null)
  const [authority, setAuthority] = useState('')

  async function run() {
    if (!propertyId) return
    setRunning(true)
    setRunError(null)
    const response = await fetch(`/api/property-intelligence/analyze${scopeQuery(companyId, propertyId)}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'compliance', propertyId }),
    })
    const body = await response.json().catch(() => null)
    setRunning(false)
    if (!response.ok) {
      setRunError(body?.error ?? 'The evaluation could not run')
      return
    }
    onNotice(`Compliance evaluation complete — ${body?.summary?.total ?? 0} rules evaluated, ${body?.summary?.nonCompliant ?? 0} non-compliant.`)
    void mutate()
  }

  if (!propertyId) {
    return (
      <Card>
        <Empty
          title="Select a property to evaluate its compliance"
          body="Compliance rules are evaluated against one property's stored approvals, extents, setbacks and registrations. Choose the property in the scope bar above."
          icon={Scale}
        />
        <div className="flex justify-center pb-6">
          <Button variant="secondary" onClick={() => onNavigate('Company Selection & Property Master')}>Open property master</Button>
        </div>
      </Card>
    )
  }

  if (error) return <ErrorNotice message={error.message} onRetry={() => void mutate()} />
  if (isLoading && !data) return <Loading label="Loading compliance findings" />

  const findings = data?.findings ?? []
  const evaluation = data?.evaluation ?? null
  const visible = authority ? findings.filter((finding) => finding.authority_key === authority) : findings
  const authorities = [...new Set(findings.map((finding) => finding.authority_key).filter(Boolean))] as string[]

  const byResult = findings.reduce<Record<string, number>>((accumulator, finding) => {
    accumulator[finding.result] = (accumulator[finding.result] ?? 0) + 1
    return accumulator
  }, {})
  const nonCompliant = findings.filter((finding) => finding.result === 'Non-compliant')
  const needsReview = findings.filter((finding) => finding.professional_review_required === true || finding.professional_review_required === 't')

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <Metric label="Rules evaluated" value={Number(evaluation?.total_rules ?? findings.length)} detail={evaluation?.evaluation_date ? `Last run ${String(evaluation.evaluation_date).slice(0, 10)}` : 'Not yet run'} icon={Scale} />
        <Metric label="Compliant" value={byResult['Compliant'] ?? 0} detail="Evidence satisfies the rule" icon={CheckCircle2} tone="success" />
        <Metric label="Non-compliant" value={nonCompliant.length} detail="Corrective action required" icon={AlertTriangle} tone={nonCompliant.length > 0 ? 'danger' : 'success'} />
        <Metric label="Needs professional review" value={needsReview.length} detail="Engine will not decide alone" icon={UserCheck} tone={needsReview.length > 0 ? 'warning' : 'success'} />
      </div>

      <Card>
        <CardHeader
          title="Run the compliance engine"
          subtitle="Deterministic evaluation of every stored rule against this property's records. No language model is involved."
          icon={Play}
          action={
            <>
              {evaluation?.overall_result && <Badge tone={complianceTone(evaluation.overall_result)}>{evaluation.overall_result}</Badge>}
              <Button variant="primary" onClick={() => void run()} disabled={running}>
                <Play className="size-3.5" />{running ? 'Evaluating…' : evaluation ? 'Re-run evaluation' : 'Run evaluation'}
              </Button>
            </>
          }
        />
        {runError && <div className="px-5 pb-5"><ErrorNotice message={runError} /></div>}
        {findings.length > 0 && (
          <div className="grid gap-4 p-5 md:grid-cols-2">
            <div>
              <p className="mb-3 text-[10px] font-bold uppercase tracking-[0.16em] text-slate-400">Outcome distribution</p>
              <div className="space-y-2.5">
                {Object.entries(byResult).map(([result, count]) => (
                  <BarRow key={result} label={result} value={count} total={findings.length} tone={complianceTone(result)} />
                ))}
              </div>
            </div>
            <div>
              <p className="mb-3 text-[10px] font-bold uppercase tracking-[0.16em] text-slate-400">By authority</p>
              <div className="space-y-2.5">
                {authorities.map((key) => (
                  <BarRow key={key} label={titleCase(key)} value={findings.filter((finding) => finding.authority_key === key).length} total={findings.length} tone="info" />
                ))}
                {authorities.length === 0 && <p className="text-[11px] text-slate-500">No authority recorded on these findings.</p>}
              </div>
            </div>
          </div>
        )}
      </Card>

      <Card>
        <CardHeader
          title="Rule-by-rule findings"
          subtitle="Expected versus actual, the legal provision, and the evidence the conclusion rests on."
          icon={ShieldCheck}
          action={
            <select value={authority} onChange={(event) => setAuthority(event.target.value)} aria-label="Filter by authority" className="h-9 rounded-lg border border-slate-200 bg-white px-2.5 text-xs text-slate-600 outline-none focus:border-cyan-400">
              <option value="">All authorities</option>
              {authorities.map((key) => <option key={key} value={key}>{titleCase(key)}</option>)}
            </select>
          }
        />
        {findings.length === 0 ? (
          <Empty
            title="No findings stored yet"
            body="Run the evaluation above. Findings are written to compliance_findings so the report, the audit log and this view all read the same rows."
            icon={ShieldCheck}
          />
        ) : (
          <ul className="divide-y divide-slate-50">
            {visible.map((finding) => (
              <li key={finding.rule_code} className="px-5 py-4">
                <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-[#102d4b]">
                      <code className="mr-2 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600">{finding.rule_code}</code>
                      {finding.rule_name}
                    </p>
                    {finding.legal_provision && <p className="mt-1 text-[11px] leading-4 text-slate-500">{finding.legal_provision}</p>}
                  </div>
                  <div className="flex shrink-0 flex-wrap items-center gap-2">
                    {finding.severity && <Badge tone={finding.severity === 'High' ? 'danger' : finding.severity === 'Medium' ? 'warning' : 'neutral'}>{finding.severity}</Badge>}
                    <Badge tone={complianceTone(finding.result)}>{finding.result}</Badge>
                  </div>
                </div>

                <div className="mt-3 grid gap-2 sm:grid-cols-3">
                  <div className="rounded-lg bg-[#f8fbfd] px-3 py-2">
                    <p className="text-[9px] font-bold uppercase tracking-[0.14em] text-slate-400">Expected</p>
                    <p className="mt-0.5 text-[11px] font-semibold text-[#173a5b]">{finding.expected_value || '—'}</p>
                  </div>
                  <div className="rounded-lg bg-[#f8fbfd] px-3 py-2">
                    <p className="text-[9px] font-bold uppercase tracking-[0.14em] text-slate-400">Actual</p>
                    <p className="mt-0.5 text-[11px] font-semibold text-[#173a5b]">{finding.actual_value || '—'}</p>
                  </div>
                  <div className="rounded-lg bg-[#f8fbfd] px-3 py-2">
                    <p className="text-[9px] font-bold uppercase tracking-[0.14em] text-slate-400">Variance</p>
                    <p className="mt-0.5 text-[11px] font-semibold text-[#173a5b]">{finding.variance === null || finding.variance === '' ? '—' : String(finding.variance)}</p>
                  </div>
                </div>

                {finding.evidence_reference && (
                  <p className="mt-2 text-[11px] leading-4 text-slate-500"><span className="font-semibold text-slate-600">Evidence:</span> {finding.evidence_reference}</p>
                )}
                {finding.corrective_action && (
                  <p className="mt-2 rounded-lg border border-amber-200 bg-amber-50/60 px-3 py-2 text-[11px] leading-4 text-amber-900">
                    <span className="font-semibold">Corrective action:</span> {finding.corrective_action}
                  </p>
                )}
                {(finding.professional_review_required === true || finding.professional_review_required === 't') && (
                  <p className="mt-2 inline-flex items-center gap-1.5 text-[11px] font-semibold text-cyan-800">
                    <UserCheck className="size-3.5" />
                    {finding.reviewed_by ? `Reviewed by ${finding.reviewed_by}` : 'Requires professional review before it can be relied on'}
                  </p>
                )}
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  )
}
