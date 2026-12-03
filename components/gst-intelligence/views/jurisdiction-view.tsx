'use client'

import { useState } from 'react'
import { Globe, MapPin, Scale, ShieldCheck } from 'lucide-react'
import { Badge, BarRow, Button, Card, CardHeader, Empty, ViewHeader, verificationTone } from '../primitives'
import { useSurface, type SurfaceProps } from './shared'

type JurisdictionCoverage = {
  jurisdictions: {
    code: string; name: string; type: string; gstStateCode: string | null; hasLegislature: boolean
    localTaxHead: string; sgstAct: string | null; historicalVatLaw: string | null; website: string | null
    monitoringEnabled: boolean; termsReviewed: boolean; sourceCoverage: string; documents: number; notes: string | null
  }[]
  totals: { registered: number; expected: number; states: number; unionTerritories: number; central: number; monitoringEnabled: number; termsReviewed: number; percent: number }
  warnings: string[]
}

type StateComparison = {
  rows: { code: string; name: string; type: string; localTaxHead: string; sgstAct: string | null; historicalVatLaw: string | null; documents: number; rates: number; monitoringEnabled: boolean }[]
  differences: { dimension: string; detail: string }[]
  warnings: string[]
}

function typeLabel(type: string): string {
  return type === 'UNION_TERRITORY' ? 'Union territory' : type === 'CENTRAL' ? 'Central' : 'State'
}

/**
 * Menu 05 — State GST Intelligence.
 *
 * The coverage dashboard reports, for every state and union territory, whether
 * its SGST or UTGST Act is indexed, whether the official source is monitored and
 * whether robots.txt and the terms of use were reviewed before crawling. The
 * comparison panel then names the concrete differences between the selected
 * jurisdictions instead of averaging them away.
 */
export function JurisdictionView({ panel, scope }: SurfaceProps) {
  const { result: coverage, isLoading: coverageLoading } = useSurface<JurisdictionCoverage>('jurisdiction-coverage', scope)
  const [selected, setSelected] = useState<string[]>([])
  const [typeFilter, setTypeFilter] = useState('')

  // The comparison reads a repeated `jurisdictionCode`, so the workspace's own
  // single-jurisdiction filter must not be appended on top of the selection.
  const { result: comparison, isLoading: comparisonLoading, refresh } = useSurface<StateComparison>(
    'state-comparison',
    scope,
    selected.length > 0 ? { jurisdictionCode: selected } : undefined,
    { overridesScope: selected.length > 0 },
  )

  if (panel === 'State comparison') {
    const rows = comparison?.rows ?? []
    const toggle = (code: string) => setSelected((current) =>
      current.includes(code) ? current.filter((item) => item !== code) : [...current, code])

    return (
      <div className="space-y-5">
        <ViewHeader
          eyebrow="Menu 05 · State GST Intelligence"
          title="State comparison"
          description="Select two or more jurisdictions to compare their local tax head, SGST or UTGST Act, repealed VAT law and indexed depth side by side."
        >
          <Button variant="secondary" onClick={refresh}>Compare selected</Button>
        </ViewHeader>

        <Card>
          <CardHeader
            title="Jurisdictions"
            subtitle={`${selected.length} selected for comparison.`}
            icon={MapPin}
          />
          {comparisonLoading && !comparison ? (
            <p className="px-5 py-4 text-[11px] text-slate-400">Loading jurisdictions…</p>
          ) : rows.length === 0 ? (
            <Empty title="No jurisdictions registered" body="Register states and union territories under the Jurisdiction master submenu, then compare them here." />
          ) : (
            <div className="max-h-72 overflow-y-auto">
              <ul className="divide-y divide-slate-100">
                {rows.map((row) => (
                  <li key={row.code}>
                    <label className="flex cursor-pointer items-center gap-3 px-5 py-2.5 transition hover:bg-slate-50">
                      <input
                        type="checkbox"
                        checked={selected.includes(row.code)}
                        onChange={() => toggle(row.code)}
                        className="size-4 rounded border-slate-300 text-primary focus:ring-cyan-500/20"
                      />
                      <span className="min-w-0 flex-1">
                        <span className="block text-xs font-semibold text-[#173a5b]">{row.name}</span>
                        <span className="block text-[10px] text-slate-400">{row.code} · {typeLabel(row.type)} · {row.localTaxHead}</span>
                      </span>
                      <span className="text-[11px] tabular-nums text-slate-500">{row.documents} docs · {row.rates} rates</span>
                    </label>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </Card>

        {comparison && comparison.differences.length > 0 && (
          <Card>
            <CardHeader title="Differences found" subtitle="Where the selected jurisdictions genuinely diverge." icon={Scale} />
            <ul className="divide-y divide-slate-100">
              {comparison.differences.map((difference, index) => (
                <li key={`${difference.dimension}-${index}`} className="px-5 py-3">
                  <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-primary">{difference.dimension}</p>
                  <p className="mt-1 text-xs leading-5 text-slate-600">{difference.detail}</p>
                </li>
              ))}
            </ul>
          </Card>
        )}

        {comparison && comparison.warnings.length > 0 && (
          <Card>
            <CardHeader title="Warnings" icon={ShieldCheck} subtitle="Limits on what this comparison can conclude." />
            <ul className="space-y-2 px-5 py-4">{comparison.warnings.map((warning) => <li key={warning} className="text-[11px] leading-5 text-amber-800">• {warning}</li>)}</ul>
          </Card>
        )}
      </div>
    )
  }

  // Coverage dashboard
  const jurisdictions = (coverage?.jurisdictions ?? []).filter((item) => !typeFilter || item.type === typeFilter)
  const totals = coverage?.totals
  const maxDocuments = Math.max(1, ...jurisdictions.map((item) => item.documents))

  return (
    <div className="space-y-5">
      <ViewHeader
        eyebrow="Menu 05 · State GST Intelligence"
        title="Coverage dashboard"
        description="Every state, union territory and the central jurisdiction, with the depth of its indexed law and whether its official source may lawfully be monitored."
      />

      {totals && (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">Registered</p>
            <p className="mt-1 text-2xl font-semibold tabular-nums tracking-[-0.03em] text-[#102d4b]">{totals.registered}<span className="text-sm text-slate-400">/{totals.expected}</span></p>
            <div className="mt-2"><BarRow label="" value={totals.registered} total={Math.max(totals.expected, 1)} tone="info" /></div>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">States / UTs / central</p>
            <p className="mt-1 text-2xl font-semibold tabular-nums tracking-[-0.03em] text-[#102d4b]">{totals.states} · {totals.unionTerritories} · {totals.central}</p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">Monitoring enabled</p>
            <p className="mt-1 text-2xl font-semibold tabular-nums tracking-[-0.03em] text-[#102d4b]">{totals.monitoringEnabled}</p>
            <p className="mt-1 text-[11px] text-slate-500">{totals.termsReviewed} with robots.txt and terms reviewed</p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">Coverage</p>
            <p className="mt-1 text-2xl font-semibold tabular-nums tracking-[-0.03em] text-[#102d4b]">{totals.percent}%</p>
            <div className="mt-2"><BarRow label="" value={totals.percent} total={100} tone={totals.percent >= 80 ? 'success' : totals.percent >= 50 ? 'warning' : 'danger'} /></div>
          </div>
        </div>
      )}

      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filter by jurisdiction type">
        {[['', 'All'], ['STATE', 'States'], ['UNION_TERRITORY', 'Union territories'], ['CENTRAL', 'Central']].map(([value, label]) => (
          <button
            key={value}
            onClick={() => setTypeFilter(value)}
            className={`rounded-lg px-3 py-1.5 text-[11px] font-semibold transition ${typeFilter === value ? 'bg-primary text-white' : 'border border-slate-200 bg-white text-slate-500 hover:bg-slate-50'}`}
          >
            {label}
          </button>
        ))}
      </div>

      <Card>
        <CardHeader title="Jurisdiction register" subtitle="Local tax head, SGST or UTGST Act, repealed VAT law and source monitoring status." icon={Globe} />
        {coverageLoading && !coverage ? (
          <p className="px-5 py-4 text-[11px] text-slate-400">Loading jurisdiction coverage…</p>
        ) : jurisdictions.length === 0 ? (
          <Empty title="No jurisdictions match this filter" body="Clear the filter, or register the jurisdiction under the Jurisdiction master submenu." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[860px] text-left">
              <thead>
                <tr className="border-b border-slate-100 text-[10px] uppercase tracking-[0.13em] text-slate-400">
                  <th className="px-4 py-3 font-semibold">Jurisdiction</th>
                  <th className="px-4 py-3 font-semibold">Type</th>
                  <th className="px-4 py-3 font-semibold">Local tax head</th>
                  <th className="px-4 py-3 font-semibold">SGST / UTGST Act</th>
                  <th className="px-4 py-3 font-semibold">Repealed VAT law</th>
                  <th className="px-4 py-3 font-semibold">Source coverage</th>
                  <th className="px-4 py-3 font-semibold">Monitoring</th>
                  <th className="px-4 py-3 font-semibold">Docs</th>
                </tr>
              </thead>
              <tbody>
                {jurisdictions.map((item) => (
                  <tr key={item.code} className="border-b border-slate-50 text-xs text-[#173a5b] last:border-0 hover:bg-slate-50/70">
                    <td className="px-4 py-3">
                      <p className="font-semibold">{item.name}</p>
                      <p className="mt-0.5 text-[10px] text-slate-400">{item.code}{item.gstStateCode ? ` · state code ${item.gstStateCode}` : ''}</p>
                    </td>
                    <td className="px-4 py-3 text-slate-600">{typeLabel(item.type)}</td>
                    <td className="px-4 py-3"><Badge tone="info">{item.localTaxHead}</Badge></td>
                    <td className="px-4 py-3 text-slate-600">{item.sgstAct ?? '—'}</td>
                    <td className="px-4 py-3 text-slate-600">{item.historicalVatLaw ?? '—'}</td>
                    <td className="px-4 py-3"><Badge tone={verificationTone(item.sourceCoverage)}>{item.sourceCoverage.replaceAll('_', ' ')}</Badge></td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap gap-1">
                        <Badge tone={item.monitoringEnabled ? 'success' : 'muted'}>{item.monitoringEnabled ? 'Monitored' : 'Not monitored'}</Badge>
                        {item.termsReviewed && <Badge tone="success">Terms reviewed</Badge>}
                        {item.hasLegislature && <Badge tone="neutral">Has legislature</Badge>}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="w-20"><BarRow label="" value={item.documents} total={maxDocuments} tone="info" /></div>
                      <span className="mt-1 block text-[10px] tabular-nums text-slate-400">{item.documents}</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {coverage && coverage.warnings.length > 0 && (
        <Card>
          <CardHeader title="Coverage warnings" subtitle="Jurisdictions the engine cannot yet answer for." icon={ShieldCheck} />
          <ul className="space-y-2 px-5 py-4">{coverage.warnings.map((warning) => <li key={warning} className="text-[11px] leading-5 text-amber-800">• {warning}</li>)}</ul>
        </Card>
      )}
    </div>
  )
}
