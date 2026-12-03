'use client'

import { useState } from 'react'
import { GitBranch, Layers, Scale, ShieldCheck } from 'lucide-react'
import { GST_STATUTORY_FAMILIES, HISTORICAL_LAW_FAMILIES } from '@/lib/gst-intelligence/constants'
import { Badge, BarRow, Card, CardHeader, Empty, ViewHeader, verificationTone } from '../primitives'
import { useSurface, type SurfaceProps } from './shared'

type AuthorityHierarchy = {
  levels: { level: number; family: string; label: string; legalEffect: string; documents: number; note: string }[]
  warnings: string[]
}

type EngineHealth = {
  checks: { key: string; label: string; status: 'HEALTHY' | 'DEGRADED' | 'UNAVAILABLE'; detail: string; action: string }[]
  overall: 'HEALTHY' | 'DEGRADED' | 'UNAVAILABLE'
  score: number
  warnings: string[]
}

function healthTone(status: string) {
  return status === 'HEALTHY' ? 'success' : status === 'DEGRADED' ? 'warning' : 'danger'
}

/**
 * Menu 01 — the National Engine.
 *
 * Three panels over the same statutory library: the engine's own health checks,
 * the declared statutory families, and the authority hierarchy that decides
 * which source outranks which when two disagree.
 */
export function EngineView({ panel, scope }: SurfaceProps) {
  const { result: hierarchy, isLoading: hierarchyLoading } = useSurface<AuthorityHierarchy>('authority-hierarchy', scope)
  const { result: health, isLoading: healthLoading } = useSurface<EngineHealth>('engine-health', scope)
  const [familyFilter, setFamilyFilter] = useState<string>('')

  if (panel === 'Authority hierarchy') {
    const levels = hierarchy?.levels ?? []
    const maxDocuments = Math.max(1, ...levels.map((level) => level.documents))
    return (
      <div className="space-y-5">
        <ViewHeader
          eyebrow="Menu 01 · National Engine"
          title="Authority hierarchy"
          description="When two sources disagree, the higher authority level governs. Level 1 is the Constitution; repealed pre-GST families sit at the bottom and are marked as such rather than deleted."
        />
        <Card>
          <CardHeader title="Ranked statutory families" subtitle="Authority level, legal effect and the number of indexed documents at each level." icon={Scale} />
          {hierarchyLoading && !hierarchy ? (
            <p className="px-5 py-4 text-[11px] text-slate-400">Ranking the statutory families…</p>
          ) : levels.length === 0 ? (
            <Empty title="No statutory families ranked" body="Index legal documents under Legal Knowledge Library and the hierarchy will rank them by authority level." />
          ) : (
            <ul className="divide-y divide-slate-100">
              {levels.map((level) => (
                <li key={`${level.family}-${level.level}`} className="flex flex-wrap items-center gap-3 px-5 py-3.5">
                  <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-[#08233f] text-[11px] font-bold tabular-nums text-white">{level.level}</span>
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-semibold text-[#173a5b]">{level.label}</p>
                    <p className="mt-0.5 text-[11px] leading-4 text-slate-500">{level.note}</p>
                  </div>
                  <div className="w-40 shrink-0"><BarRow label="" value={level.documents} total={maxDocuments} tone={level.legalEffect === 'REPEALED' ? 'muted' : 'info'} /></div>
                  <Badge tone={verificationTone(level.legalEffect === 'REPEALED' ? 'UNVERIFIED' : 'VERIFIED')}>{level.legalEffect.replaceAll('_', ' ')}</Badge>
                  <span className="w-16 text-right text-[11px] font-semibold tabular-nums text-slate-500">{level.documents} docs</span>
                </li>
              ))}
            </ul>
          )}
        </Card>
        {hierarchy && hierarchy.warnings.length > 0 && (
          <Card>
            <CardHeader title="Engine warnings" subtitle="Conditions the hierarchy engine could not resolve on its own." icon={ShieldCheck} />
            <ul className="space-y-2 px-5 py-4">{hierarchy.warnings.map((warning) => <li key={warning} className="text-[11px] leading-5 text-amber-800">• {warning}</li>)}</ul>
          </Card>
        )}
      </div>
    )
  }

  if (panel === 'Statutory families') {
    // One list, tagged by origin, so the filter can separate the four GST
    // statutes from the repealed pre-GST regimes without parsing family codes.
    const families = [
      ...GST_STATUTORY_FAMILIES.map((family) => ({ ...family, historical: false, scope: null as string | null, period: null as string | null })),
      ...HISTORICAL_LAW_FAMILIES.map((family) => ({ ...family, historical: true, authorityLevel: 2, legalEffect: 'REPEALED' as const })),
    ]
    const filtered = familyFilter === 'HISTORICAL'
      ? families.filter((family) => family.historical)
      : familyFilter === 'GST'
        ? families.filter((family) => !family.historical)
        : families
    return (
      <div className="space-y-5">
        <ViewHeader
          eyebrow="Menu 01 · National Engine"
          title="Statutory families"
          description="Every family of law the engine recognises: the four GST statutes and their rules, plus the repealed pre-GST regimes kept for transition and legacy proceedings."
        />
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filter statutory families">
          <button onClick={() => setFamilyFilter('')} className={`rounded-lg px-3 py-1.5 text-[11px] font-semibold transition ${familyFilter === '' ? 'bg-primary text-white' : 'border border-slate-200 bg-white text-slate-500 hover:bg-slate-50'}`}>All families</button>
          <button onClick={() => setFamilyFilter('GST')} className={`rounded-lg px-3 py-1.5 text-[11px] font-semibold transition ${familyFilter === 'GST' ? 'bg-primary text-white' : 'border border-slate-200 bg-white text-slate-500 hover:bg-slate-50'}`}>GST statutes</button>
          <button onClick={() => setFamilyFilter('HISTORICAL')} className={`rounded-lg px-3 py-1.5 text-[11px] font-semibold transition ${familyFilter === 'HISTORICAL' ? 'bg-primary text-white' : 'border border-slate-200 bg-white text-slate-500 hover:bg-slate-50'}`}>Pre-GST (repealed)</button>
        </div>
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {filtered.map((family) => (
            <div key={family.family} className="rounded-xl border border-slate-200 bg-white p-4 transition hover:border-cyan-200 hover:shadow-sm">
              <div className="mb-2 flex items-start justify-between gap-2">
                <code className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600">{family.family}</code>
                <Badge tone={family.legalEffect === 'REPEALED' ? 'muted' : 'info'}>Level {family.authorityLevel}</Badge>
              </div>
              <p className="text-xs font-bold text-[#102d4b]">{family.label}</p>
              <p className="mt-1.5 text-[11px] leading-5 text-slate-500">
                {family.historical ? `${family.scope} scope · repealed` : family.legalEffect.replaceAll('_', ' ')}
              </p>
              {family.period && <p className="mt-2 text-[10px] font-semibold uppercase tracking-wider text-slate-400">{family.period}</p>}
            </div>
          ))}
        </div>
      </div>
    )
  }

  // Engine overview
  const checks = health?.checks ?? []
  return (
    <div className="space-y-5">
      <ViewHeader
        eyebrow="Menu 01 · National Engine"
        title="Engine overview"
        description="The national engine's own self-assessment: whether the statutory library, the rate schedule, the jurisdiction register and the expert panel are complete enough to answer a question defensibly."
      />

      {health && (
        <div className="grid gap-3 sm:grid-cols-3">
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">Overall status</p>
            <p className="mt-2"><Badge tone={healthTone(health.overall)}>{health.overall.replaceAll('_', ' ')}</Badge></p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">Health score</p>
            <p className="mt-1 text-2xl font-semibold tabular-nums tracking-[-0.03em] text-[#102d4b]">{health.score}<span className="text-sm text-slate-400">/100</span></p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">Checks run</p>
            <p className="mt-1 text-2xl font-semibold tabular-nums tracking-[-0.03em] text-[#102d4b]">{checks.length}</p>
          </div>
        </div>
      )}

      <Card>
        <CardHeader title="Self-checks" subtitle="Each check names the condition it found and the action that clears it." icon={Layers} />
        {healthLoading && !health ? (
          <p className="px-5 py-4 text-[11px] text-slate-400">Running engine self-checks…</p>
        ) : checks.length === 0 ? (
          <Empty title="No self-checks returned" body="The engine health surface did not return any check. Reload the workspace to run it again." />
        ) : (
          <ul className="divide-y divide-slate-100">
            {checks.map((check) => (
              <li key={check.key} className="flex flex-wrap items-start gap-3 px-5 py-3.5">
                <Badge tone={healthTone(check.status)}>{check.status.replaceAll('_', ' ')}</Badge>
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-semibold text-[#173a5b]">{check.label}</p>
                  <p className="mt-0.5 text-[11px] leading-4 text-slate-500">{check.detail}</p>
                  <p className="mt-1 flex items-start gap-1.5 text-[11px] leading-4 text-cyan-800"><GitBranch className="mt-0.5 size-3 shrink-0" />{check.action}</p>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>

      {health && health.warnings.length > 0 && (
        <Card>
          <CardHeader title="Warnings" subtitle="Conditions that do not fail a check but weaken an answer." icon={ShieldCheck} />
          <ul className="space-y-2 px-5 py-4">{health.warnings.map((warning) => <li key={warning} className="text-[11px] leading-5 text-amber-800">• {warning}</li>)}</ul>
        </Card>
      )}
    </div>
  )
}
