'use client'

import { History, Layers, ShieldCheck } from 'lucide-react'
import { Badge, BarRow, Card, CardHeader, Empty, ViewHeader } from '../primitives'
import { useSurface, type SurfaceProps } from './shared'

type HistoricalTimeline = {
  events: { period: string; framework: string; coverage: string }[]
  families: { family: string; label: string; scope: string; period: string; documents: number }[]
  warnings: string[]
}

/**
 * Menu 04 — Historical Taxation.
 *
 * Pre-GST law is kept, not deleted: transition credit under Section 140, legacy
 * proceedings and the repealed regimes they arose under all still need the
 * original wording. The timeline is the statutory narrative; the families below
 * carry the live count of indexed documents for each repealed regime.
 */
export function HistoricalView({ panel, scope }: SurfaceProps) {
  const { result, isLoading } = useSurface<HistoricalTimeline>('historical-timeline', scope)
  const events = result?.events ?? []
  const families = result?.families ?? []
  const maxDocuments = Math.max(1, ...families.map((family) => family.documents))
  const indexed = families.filter((family) => family.documents > 0)

  if (panel === 'Transition provisions') {
    return (
      <div className="space-y-5">
        <ViewHeader
          eyebrow="Menu 04 · Historical Taxation"
          title="Transition provisions"
          description="Which repealed regime a transitional credit or pending proceeding arose under, and how many documents of that regime are actually indexed here."
        />

        <Card>
          <CardHeader
            title="Repealed regimes"
            subtitle={`${indexed.length} of ${families.length} regimes have indexed documents. A regime with no indexed document cannot support a transition claim in this system.`}
            icon={Layers}
          />
          {isLoading && !result ? (
            <p className="px-5 py-4 text-[11px] text-slate-400">Loading repealed regimes…</p>
          ) : families.length === 0 ? (
            <Empty title="No historical law families" body="The historical timeline engine returned no family. Reload the workspace to run it again." />
          ) : (
            <ul className="divide-y divide-slate-100">
              {families.map((family) => (
                <li key={family.family} className="flex flex-wrap items-center gap-3 px-5 py-3.5">
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-semibold text-[#173a5b]">{family.label}</p>
                    <p className="mt-0.5 text-[10px] text-slate-400">
                      <code className="rounded bg-slate-100 px-1 py-0.5">{family.family}</code>
                      {' '}· {family.scope} scope · {family.period}
                    </p>
                  </div>
                  <div className="w-36 shrink-0"><BarRow label="" value={family.documents} total={maxDocuments} tone={family.documents > 0 ? 'info' : 'muted'} /></div>
                  <Badge tone={family.documents > 0 ? 'success' : 'warning'}>
                    {family.documents > 0 ? `${family.documents} indexed` : 'Not indexed'}
                  </Badge>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card>
          <CardHeader title="How transition is handled" subtitle="The rules this module applies to legacy positions." icon={ShieldCheck} />
          <ul className="space-y-3 px-5 py-4 text-[11px] leading-5 text-slate-600">
            <li><span className="font-semibold text-[#173a5b]">Repealed law is retained.</span> A repealed family keeps its authority level and is marked REPEALED rather than removed, so a legacy proceeding can still cite the wording that governed it.</li>
            <li><span className="font-semibold text-[#173a5b]">The law as of the transaction date governs.</span> The bitemporal walk under Legal Research &amp; Remedies resolves the wording in force on a past date, not today&apos;s wording.</li>
            <li><span className="font-semibold text-[#173a5b]">Transitional credit needs its source regime.</span> A Section 140 claim is only defensible here if the CENVAT, VAT or service-tax record it arises from is indexed under the matching family above.</li>
            <li><span className="font-semibold text-[#173a5b]">Pending proceedings survive repeal.</span> Proceedings initiated under a repealed Act continue under it; the engine does not migrate them to GST.</li>
          </ul>
        </Card>

        {result && result.warnings.length > 0 && (
          <Card>
            <CardHeader title="Warnings" icon={ShieldCheck} subtitle="Gaps the engine found in the historical library." />
            <ul className="space-y-2 px-5 py-4">{result.warnings.map((warning) => <li key={warning} className="text-[11px] leading-5 text-amber-800">• {warning}</li>)}</ul>
          </Card>
        )}
      </div>
    )
  }

  // Historical timeline
  return (
    <div className="space-y-5">
      <ViewHeader
        eyebrow="Menu 04 · Historical Taxation"
        title="Historical timeline"
        description="India's indirect-tax framework from state sales tax through MODVAT, CENVAT and service tax to the 101st Constitutional Amendment and GST."
      />

      <Card>
        <CardHeader title="Statutory narrative" subtitle="Each era, the framework that governed it and what it covered." icon={History} />
        {isLoading && !result ? (
          <p className="px-5 py-4 text-[11px] text-slate-400">Loading the historical timeline…</p>
        ) : events.length === 0 ? (
          <Empty title="No timeline events" body="The historical timeline engine returned no era. Reload the workspace to run it again." />
        ) : (
          <ol className="relative space-y-0 px-5 py-4">
            {events.map((event, index) => (
              <li key={event.period} className="relative flex gap-4 pb-5 last:pb-0">
                {index < events.length - 1 && <span aria-hidden="true" className="absolute left-[7px] top-4 h-full w-px bg-slate-200" />}
                <span className="relative z-10 mt-1 size-3.5 shrink-0 rounded-full border-2 border-white bg-cyan-500 ring-1 ring-cyan-200" />
                <div className="min-w-0 flex-1">
                  <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-primary">{event.period}</p>
                  <p className="mt-1 text-xs font-semibold text-[#173a5b]">{event.framework}</p>
                  <p className="mt-0.5 text-[11px] leading-5 text-slate-500">{event.coverage}</p>
                </div>
              </li>
            ))}
          </ol>
        )}
      </Card>

      {families.length > 0 && (
        <Card>
          <CardHeader title="Indexed depth by repealed regime" subtitle="How much of each pre-GST framework is actually held in this library." icon={Layers} />
          <div className="space-y-2.5 px-5 py-4">
            {families.map((family) => (
              <BarRow key={family.family} label={`${family.label} (${family.period})`} value={family.documents} total={maxDocuments} tone={family.documents > 0 ? 'info' : 'muted'} />
            ))}
          </div>
        </Card>
      )}

      {result && result.warnings.length > 0 && (
        <Card>
          <CardHeader title="Warnings" icon={ShieldCheck} subtitle="Gaps the engine found in the historical library." />
          <ul className="space-y-2 px-5 py-4">{result.warnings.map((warning) => <li key={warning} className="text-[11px] leading-5 text-amber-800">• {warning}</li>)}</ul>
        </Card>
      )}
    </div>
  )
}
