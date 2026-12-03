'use client'

import { useMemo, useState } from 'react'
import { AlertTriangle, FileQuestion, Gauge, Layers, Play, ShieldAlert, Wrench } from 'lucide-react'
import { COMBINATORIAL_ANALYSES, DIMENSIONS, RISK_CATEGORIES } from '@/lib/property-intelligence/constants'
import type { ViewContext } from '../workspace'
import { Badge, BarRow, Button, Card, CardHeader, Empty, ErrorNotice, Loading, Metric, dimensionTone, riskTone, titleCase } from '../primitives'
import { scopeQuery, useSurface } from './use-surface'

type DimensionFinding = {
  dimension_code: string
  dimension_label: string
  dimension_group: string
  finding_kind: string | null
  status: string
  score: number | string | null
  finding: string | null
  evidence: string | null
  missing_evidence: string | null
  requires_professional_review: boolean | string | null
}

type Assessment = {
  id: string
  assessment_date: string | null
  overall_risk_level: string | null
  title_risk: string | null
  document_completeness_percent: number | string | null
  approval_status: string | null
  regulatory_verification: string | null
  category_scores: Record<string, number> | null
  findings_count: number | string | null
  confirmed_defects: number | string | null
  potential_defects: number | string | null
  missing_evidence: number | string | null
  data_mismatches: number | string | null
  methodology: string | null
  engine_version: string | null
  reviewed_by: string | null
}

type DimensionsResponse = { assessment: Assessment | null; findings: DimensionFinding[]; dimensions: typeof DIMENSIONS; contradictions: { left: string; right: string; detail: string; severity: string }[] }

const CLEAN = new Set(['No issue', 'Not evaluated'])

/**
 * Menu 13 · Legal risk and due diligence.
 *
 * The 100 dimensions are evaluated deterministically from stored records and
 * written to `dimension_findings`, so this view, the due diligence report and
 * the audit log all read the same rows. A missing document is reported as
 * missing evidence — never silently upgraded into a title defect.
 */
export function RiskView({ context }: { context: ViewContext }) {
  const { companyId, propertyId, panel, onNotice, onNavigate } = context
  const [running, setRunning] = useState(false)
  const [runError, setRunError] = useState<string | null>(null)
  const [group, setGroup] = useState('')
  const [statusFilter, setStatusFilter] = useState('')

  const { data, error, isLoading, mutate } = useSurface<DimensionsResponse>('dimensions', { companyId, propertyId })

  async function run() {
    if (!propertyId) return
    setRunning(true)
    setRunError(null)
    const response = await fetch(`/api/property-intelligence/analyze${scopeQuery(companyId, propertyId)}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'dimensions', propertyId }),
    })
    const body = await response.json().catch(() => null)
    setRunning(false)
    if (!response.ok) {
      setRunError(body?.error ?? 'The risk engine could not run')
      return
    }
    onNotice(`Risk assessment complete — overall ${body?.assessment?.overall_risk_level ?? 'unrated'}, ${body?.summary?.findings ?? 0} findings recorded.`)
    void mutate()
  }

  const findings = data?.findings ?? []
  const assessment = data?.assessment ?? null

  const groups = useMemo(() => [...new Set(DIMENSIONS.map((dimension) => dimension.group))], [])
  const visible = findings.filter((finding) =>
    (!group || finding.dimension_group === group) &&
    (!statusFilter || finding.status === statusFilter))

  const flagged = findings.filter((finding) => !CLEAN.has(finding.status))
  const missingEvidence = findings.filter((finding) => finding.status === 'Missing evidence' || finding.status === 'Insufficient evidence')
  const confirmed = findings.filter((finding) => finding.status === 'Confirmed defect')
  const needsReview = findings.filter((finding) => finding.requires_professional_review === true || finding.requires_professional_review === 't')

  const byStatus = findings.reduce<Record<string, number>>((accumulator, finding) => {
    accumulator[finding.status] = (accumulator[finding.status] ?? 0) + 1
    return accumulator
  }, {})

  const categoryScores = (assessment?.category_scores ?? null) as Record<string, number> | null

  if (!propertyId) {
    return (
      <Card>
        <Empty
          title="Select a property to assess its legal risk"
          body="The 100-dimensional engine reads one property's deeds, documents, government records, approvals, litigation and valuations. Choose the property in the scope bar above."
          icon={ShieldAlert}
        />
        <div className="flex justify-center pb-6">
          <Button variant="secondary" onClick={() => onNavigate('Company Selection & Property Master')}>Open property master</Button>
        </div>
      </Card>
    )
  }

  if (error) return <ErrorNotice message={error.message} onRetry={() => void mutate()} />
  if (isLoading && !data) return <Loading label="Loading the risk assessment" />

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <Metric
          label="Overall risk"
          value={assessment?.overall_risk_level ? titleCase(assessment.overall_risk_level) : 'Not assessed'}
          detail={assessment?.assessment_date ? `Assessed ${String(assessment.assessment_date).slice(0, 10)}` : 'Run the engine to assess'}
          icon={Gauge}
          tone={riskTone(assessment?.overall_risk_level ?? '')}
        />
        <Metric label="Dimensions evaluated" value={findings.length} detail={`of ${DIMENSIONS.length} in the framework`} icon={Layers} />
        <Metric label="Flagged findings" value={flagged.length} detail={`${confirmed.length} confirmed defect${confirmed.length === 1 ? '' : 's'}`} icon={AlertTriangle} tone={confirmed.length > 0 ? 'danger' : flagged.length > 0 ? 'warning' : 'success'} />
        <Metric label="Missing evidence" value={missingEvidence.length} detail={`${needsReview.length} need professional review`} icon={FileQuestion} tone={missingEvidence.length > 0 ? 'warning' : 'success'} />
      </div>

      <Card>
        <CardHeader
          title="Run the 100-dimensional engine"
          subtitle={`Panel · ${panel}. Deterministic evaluation from stored records — no language model decides a finding.`}
          icon={Play}
          action={
            <>
              {assessment?.engine_version && <Badge tone="neutral">Engine {assessment.engine_version}</Badge>}
              <Button variant="primary" onClick={() => void run()} disabled={running}>
                <Play className="size-3.5" />{running ? 'Evaluating 100 dimensions…' : findings.length > 0 ? 'Re-run assessment' : 'Run assessment'}
              </Button>
            </>
          }
        />
        {runError && <div className="px-5 pb-5"><ErrorNotice message={runError} /></div>}

        {assessment && (
          <div className="grid gap-4 border-t border-slate-100 p-5 lg:grid-cols-4">
            {[
              ['Title risk', assessment.title_risk],
              ['Document completeness', assessment.document_completeness_percent === null ? null : `${Number(assessment.document_completeness_percent).toFixed(0)}%`],
              ['Approval status', assessment.approval_status],
              ['Regulatory verification', assessment.regulatory_verification],
            ].map(([label, value]) => (
              <div key={String(label)} className="rounded-xl border border-slate-200 bg-[#f8fbfd] p-3">
                <p className="text-[9px] font-bold uppercase tracking-[0.14em] text-slate-400">{label}</p>
                <p className="mt-1 text-sm font-bold text-[#102d4b]">{value ? titleCase(String(value)) : '—'}</p>
              </div>
            ))}
          </div>
        )}

        {findings.length > 0 && (
          <div className="grid gap-5 border-t border-slate-100 p-5 lg:grid-cols-2">
            <div>
              <p className="mb-3 text-[10px] font-bold uppercase tracking-[0.16em] text-slate-400">Findings by status</p>
              <div className="space-y-2.5">
                {Object.entries(byStatus).sort((a, b) => b[1] - a[1]).map(([status, count]) => (
                  <BarRow key={status} label={status} value={count} total={findings.length} tone={dimensionTone(status)} />
                ))}
              </div>
            </div>
            <div>
              <p className="mb-3 text-[10px] font-bold uppercase tracking-[0.16em] text-slate-400">Score by risk category</p>
              <div className="space-y-2.5">
                {RISK_CATEGORIES.map((category) => {
                  const score = categoryScores?.[category.key]
                  const categoryFindings = findings.filter((finding) => (category.dimensions as readonly string[]).includes(finding.dimension_code))
                  const flaggedCount = categoryFindings.filter((finding) => !CLEAN.has(finding.status)).length
                  return (
                    <div key={category.key} className="flex items-center gap-3">
                      <span className="w-44 shrink-0 truncate text-[11px] font-medium text-slate-600">{category.label}</span>
                      <span className="h-2 flex-1 overflow-hidden rounded-full bg-slate-100">
                        <span
                          className={`block h-full rounded-full transition-all ${flaggedCount === 0 ? 'bg-emerald-500' : flaggedCount > categoryFindings.length / 3 ? 'bg-rose-500' : 'bg-amber-500'}`}
                          style={{ width: `${Math.max(3, categoryFindings.length === 0 ? 0 : ((categoryFindings.length - flaggedCount) / categoryFindings.length) * 100)}%` }}
                        />
                      </span>
                      <span className="w-24 shrink-0 text-right text-[11px] font-semibold tabular-nums text-[#102d4b]">
                        {score !== undefined && score !== null ? `${Number(score).toFixed(0)}/100` : `${flaggedCount} flagged`}
                      </span>
                    </div>
                  )
                })}
              </div>
            </div>
          </div>
        )}
      </Card>

      <Card>
        <CardHeader
          title="Dimension findings"
          subtitle="Each dimension states its finding, the evidence behind it, and what is missing when it cannot conclude."
          icon={Layers}
          action={
            <>
              <select value={group} onChange={(event) => setGroup(event.target.value)} aria-label="Filter by dimension group" className="h-9 rounded-lg border border-slate-200 bg-white px-2.5 text-xs text-slate-600 outline-none focus:border-cyan-400">
                <option value="">All groups</option>
                {groups.map((item) => <option key={item} value={item}>{item}</option>)}
              </select>
              <select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)} aria-label="Filter by status" className="h-9 rounded-lg border border-slate-200 bg-white px-2.5 text-xs text-slate-600 outline-none focus:border-cyan-400">
                <option value="">All statuses</option>
                {Object.keys(byStatus).map((status) => <option key={status} value={status}>{status}</option>)}
              </select>
            </>
          }
        />
        {findings.length === 0 ? (
          <Empty
            title="No assessment stored yet"
            body="Run the engine above. Findings are written to dimension_findings with their evidence reference, so the report and the audit log cite the same rows."
            icon={Layers}
          />
        ) : (
          <ul className="max-h-[560px] divide-y divide-slate-50 overflow-y-auto">
            {visible.map((finding) => (
              <li key={finding.dimension_code} className="px-5 py-3.5">
                <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                  <p className="min-w-0 text-xs font-semibold text-[#102d4b]">
                    <code className="mr-2 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] text-slate-600">{finding.dimension_code}</code>
                    {finding.dimension_label}
                  </p>
                  <div className="flex shrink-0 items-center gap-2">
                    {finding.score !== null && finding.score !== undefined && <span className="text-[10px] font-bold tabular-nums text-slate-400">{Number(finding.score).toFixed(0)}</span>}
                    <Badge tone={dimensionTone(finding.status)}>{finding.status}</Badge>
                  </div>
                </div>
                <p className="mt-1 text-[10px] uppercase tracking-[0.12em] text-slate-400">{finding.dimension_group}{finding.finding_kind ? ` · ${finding.finding_kind}` : ''}</p>
                {finding.finding && <p className="mt-1.5 text-[11px] leading-5 text-slate-600">{finding.finding}</p>}
                {finding.evidence && <p className="mt-1 text-[11px] leading-4 text-slate-500"><span className="font-semibold text-slate-600">Evidence:</span> {finding.evidence}</p>}
                {finding.missing_evidence && (
                  <p className="mt-1.5 rounded-lg border border-amber-200 bg-amber-50/60 px-3 py-2 text-[11px] leading-4 text-amber-900">
                    <span className="font-semibold">Missing:</span> {finding.missing_evidence}
                  </p>
                )}
              </li>
            ))}
          </ul>
        )}
        {visible.length === 0 && findings.length > 0 && (
          <p className="border-t border-slate-100 px-5 py-4 text-center text-[11px] text-slate-500">No dimension matches these filters.</p>
        )}
      </Card>

      <div className="grid gap-5 xl:grid-cols-2">
        <Card>
          <CardHeader
            title="Combinatorial analysis"
            subtitle="Dimensions read together reveal what no single dimension can."
            icon={Layers}
            action={<Badge tone="info">{COMBINATORIAL_ANALYSES.length} combinations</Badge>}
          />
          <ul className="divide-y divide-slate-50">
            {COMBINATORIAL_ANALYSES.map((analysis) => {
              const related = findings.filter((finding) => (analysis.dimensions as readonly string[]).includes(finding.dimension_code))
              const flaggedCount = related.filter((finding) => !CLEAN.has(finding.status)).length
              return (
                <li key={analysis.key} className="px-5 py-3.5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-[#102d4b]">{titleCase(analysis.key)}</p>
                      <p className="mt-0.5 text-[11px] leading-4 text-slate-500">{analysis.intelligence}</p>
                    </div>
                    <Badge tone={flaggedCount > 0 ? 'warning' : related.length > 0 ? 'success' : 'muted'}>
                      {related.length === 0 ? 'Not evaluated' : `${flaggedCount}/${related.length} flagged`}
                    </Badge>
                  </div>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {analysis.dimensions.map((code) => {
                      const finding = findings.find((item) => item.dimension_code === code)
                      const label = DIMENSIONS.find((dimension) => dimension.code === code)?.label ?? code
                      return (
                        <span
                          key={code}
                          title={finding?.finding ?? label}
                          className={`rounded-md px-2 py-1 text-[10px] font-semibold ${finding && !CLEAN.has(finding.status) ? 'bg-amber-50 text-amber-800' : 'bg-slate-100 text-slate-500'}`}
                        >
                          {code} · {label.length > 34 ? `${label.slice(0, 34)}…` : label}
                        </span>
                      )
                    })}
                  </div>
                </li>
              )
            })}
          </ul>
        </Card>

        <Card>
          <CardHeader
            title="Missing evidence and corrective actions"
            subtitle="What must be obtained, and from where, before a clean opinion can issue."
            icon={Wrench}
            action={<Badge tone={missingEvidence.length > 0 ? 'warning' : 'success'}>{missingEvidence.length} outstanding</Badge>}
          />
          {missingEvidence.length === 0 ? (
            <p className="px-5 py-8 text-center text-xs text-slate-500">
              {findings.length === 0 ? 'Run the assessment to identify missing evidence.' : 'No dimension reports missing evidence. Every evaluated dimension has the records it needs.'}
            </p>
          ) : (
            <ul className="max-h-[420px] divide-y divide-slate-50 overflow-y-auto">
              {missingEvidence.map((finding) => (
                <li key={finding.dimension_code} className="px-5 py-3.5">
                  <p className="text-xs font-semibold text-[#102d4b]">
                    <code className="mr-2 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] text-slate-600">{finding.dimension_code}</code>
                    {finding.dimension_label}
                  </p>
                  <p className="mt-1.5 text-[11px] leading-5 text-slate-600">{finding.missing_evidence || finding.finding || 'Evidence not recorded.'}</p>
                  <p className="mt-1.5 text-[10px] leading-4 text-slate-400">
                    Corrective action: obtain the record, file it under the owning menu, then re-run the assessment so the finding closes with an evidence reference.
                  </p>
                </li>
              ))}
            </ul>
          )}
          <div className="flex flex-wrap gap-2 border-t border-slate-100 px-5 py-4">
            <Button variant="secondary" onClick={() => onNavigate('Document Intelligence & RAG')}>Upload documents</Button>
            <Button variant="secondary" onClick={() => onNavigate('Government Land Records')}>Record verifications</Button>
            <Button variant="secondary" onClick={() => onNavigate('Reports, Audit & Professional Approval')}>Open due diligence report</Button>
          </div>
        </Card>
      </div>
    </div>
  )
}
