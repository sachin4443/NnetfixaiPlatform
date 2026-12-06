'use client'

import { useState } from 'react'
import { Bot, Grid3X3, Save } from 'lucide-react'
import { AUDIT_PROFILES } from '@/lib/gst-intelligence/constants'
import { BarRow, Button, Card, CardHeader, Field, Metric, ViewHeader, dimensionTone, inputClass, riskTone } from '../primitives'
import { postGst, useSurface, type SurfaceProps } from './shared'
import { Outcome, Pill, SimpleTable, Warnings } from './bits'

type Audit = {
  profile: string
  dimensions: { group: string; dimension: string; status: string; severity: string; finding: string; evidence: string; provision: string | null }[]
  totals: { status: string; count: number }[]
  groupScores: { group: string; evaluated: number; issues: number; score: number }[]
  maturity: { level: string; label: string; description: string; reached: boolean }[]
  overallRisk: string
  warnings: string[]
}
type MultiAgent = {
  issue: string
  agents: { key: string; name: string; focus: string; dimensions: string[]; engaged: boolean; reason: string; evidenceAvailable: number }[]
  orchestrator: { consolidates: string; disagreementPolicy: string }
  maturity: { level: string; label: string; description: string; reached: boolean }[]
  warnings: string[]
}

/** Menu 14 — Audit & Validation Reports: 100D audit and multi-agent reasoning. */
export function AuditView({ panel, scope, companyId, onNotice, onRefresh }: SurfaceProps) {
  if (panel === 'Multi-agent reasoning') return <MultiAgentPanel scope={scope} />
  return <HundredD scope={scope} companyId={companyId} onNotice={onNotice} onRefresh={onRefresh} />
}

function HundredD({ scope, companyId, onNotice, onRefresh }: { scope: string; companyId: string | null; onNotice: (message: string) => void; onRefresh: () => void }) {
  const [profile, setProfile] = useState('FULL_SCOPE')
  const [group, setGroup] = useState('')
  const [busy, setBusy] = useState(false)
  const [outcome, setOutcome] = useState<{ kind: 'ok' | 'error'; message: string } | null>(null)
  const { result, isLoading } = useSurface<Audit>('audit', scope, { profile })

  async function save() {
    setBusy(true)
    setOutcome(null)
    try {
      const response = await postGst<{ runId: string; findings: number; high: number; overallRisk: string }>('/api/gst-intelligence/audits', { companyId, profile })
      setOutcome({ kind: 'ok', message: `Audit run saved with ${response.findings} findings (${response.high} high or critical). Overall risk ${response.overallRisk}. See Audit runs and Audit findings.` })
      onNotice('Audit run saved')
      onRefresh()
    } catch (error) {
      setOutcome({ kind: 'error', message: error instanceof Error ? error.message : 'The audit could not be saved' })
    } finally {
      setBusy(false)
    }
  }

  const dimensions = (result?.dimensions ?? []).filter((dimension) => !group || dimension.group === group)
  const evaluated = (result?.dimensions ?? []).filter((dimension) => dimension.status !== 'Not evaluated').length

  return (
    <div className="space-y-5">
      <ViewHeader eyebrow="Menu 14 · Audit & Validation Reports" title="100D analysis" description="Ten groups of ten dimensions evaluated against your GST records. A dimension with no records is 'Not evaluated' or 'Insufficient evidence' — never 'No issue'. Save a run to keep its findings.">
        <select value={profile} onChange={(event) => setProfile(event.target.value)} className={inputClass} aria-label="Audit profile">
          {AUDIT_PROFILES.map((item) => <option key={item} value={item}>{item.replaceAll('_', ' ')}</option>)}
        </select>
        <Button variant="primary" onClick={() => void save()} disabled={busy}><Save className="size-3.5" />{busy ? 'Saving…' : 'Save audit run'}</Button>
      </ViewHeader>
      {outcome && <Outcome kind={outcome.kind} message={outcome.message} />}
      {isLoading && !result ? <p className="text-[11px] text-slate-400">Evaluating 100 dimensions…</p> : result && (
        <>
          <div className="grid gap-3 sm:grid-cols-3">
            <Metric label="Overall risk" value={result.overallRisk} tone={riskTone(result.overallRisk)} />
            <Metric label="Dimensions evaluated" value={`${evaluated} / ${result.dimensions.length}`} />
            <Metric label="Issues" value={result.groupScores.reduce((sum, item) => sum + item.issues, 0)} tone="warning" />
          </div>
          <Card>
            <CardHeader title="Group scores" subtitle="Click a group to filter the dimensions." icon={Grid3X3} />
            <div className="space-y-2 px-5 py-4">
              {result.groupScores.map((item) => (
                <button key={item.group} onClick={() => setGroup(group === item.group ? '' : item.group)} className={`block w-full rounded-lg px-2 py-1 text-left ${group === item.group ? 'bg-cyan-50' : 'hover:bg-slate-50'}`}>
                  <BarRow label={item.group} value={item.score} total={100} tone={item.score >= 80 ? 'success' : item.score >= 50 ? 'warning' : 'danger'} />
                </button>
              ))}
            </div>
          </Card>
          <Card>
            <CardHeader title={group || 'All dimensions'} />
            <SimpleTable
              head={['Dimension', 'Status', 'Severity', 'Finding', 'Evidence', 'Provision']}
              rows={dimensions.map((dimension) => [
                <span key="d" className="font-semibold text-[#173a5b]">{dimension.dimension}<span className="block text-[10px] font-normal text-slate-400">{dimension.group}</span></span>,
                <Pill key="s" tone={dimensionTone(dimension.status)}>{dimension.status}</Pill>,
                dimension.severity, <span key="f" className="block max-w-[300px]">{dimension.finding}</span>, <span key="e" className="block max-w-[220px]">{dimension.evidence}</span>, dimension.provision ?? '—',
              ])}
            />
          </Card>
          <Warnings items={result.warnings} />
        </>
      )}
    </div>
  )
}

function MultiAgentPanel({ scope }: { scope: string }) {
  const [issue, setIssue] = useState('Input tax credit reversal on missing GSTR-2B invoices')
  const [submitted, setSubmitted] = useState(issue)
  const { result, isLoading } = useSurface<MultiAgent>('multi-agent', scope, { issue: submitted })
  return (
    <div className="space-y-5">
      <ViewHeader eyebrow="Menu 14 · Audit & Validation Reports" title="Multi-agent reasoning" description="Which specialist agents an issue engages, and how much evidence each has in your records. The orchestrator surfaces disagreement instead of averaging it away." />
      <Card>
        <div className="flex flex-col gap-3 px-5 py-4 md:flex-row md:items-end">
          <Field label="Issue" className="flex-1"><input value={issue} onChange={(event) => setIssue(event.target.value)} className={inputClass} /></Field>
          <Button variant="primary" onClick={() => setSubmitted(issue)}>Analyse</Button>
        </div>
      </Card>
      {isLoading && !result ? <p className="text-[11px] text-slate-400">Routing the issue…</p> : result && (
        <>
          <Card>
            <CardHeader title="Agents" icon={Bot} />
            <SimpleTable
              head={['Agent', 'Focus', 'Engaged', 'Why', 'Evidence rows']}
              rows={result.agents.map((agent) => [
                <span key="n" className="font-semibold text-[#173a5b]">{agent.name}</span>, <span key="f" className="block max-w-[260px]">{agent.focus}</span>,
                <Pill key="e" tone={agent.engaged ? 'success' : 'muted'}>{agent.engaged ? 'Engaged' : 'Not needed'}</Pill>, <span key="r" className="block max-w-[260px]">{agent.reason}</span>, agent.evidenceAvailable,
              ])}
            />
          </Card>
          <Card>
            <CardHeader title="Orchestrator" />
            <div className="space-y-2 px-5 py-4 text-[11px] leading-5 text-slate-600"><p>{result.orchestrator.consolidates}</p><p>{result.orchestrator.disagreementPolicy}</p></div>
          </Card>
          <Card>
            <CardHeader title="AI maturity" />
            <SimpleTable head={['Level', 'Stage', 'Description', 'Reached']} rows={result.maturity.map((level) => [level.level, level.label, level.description, <Pill key="r" tone={level.reached ? 'success' : 'muted'}>{level.reached ? 'Yes' : 'Not yet'}</Pill>])} />
          </Card>
          <Warnings items={result.warnings} />
        </>
      )}
    </div>
  )
}
