'use client'

import { AlertTriangle, CheckCircle2, LandPlot, Scale } from 'lucide-react'
import type { ViewContext } from '../workspace'
import { Badge, Button, Card, CardHeader, Empty, ErrorNotice, Loading, Metric } from '../primitives'
import { useSurface } from './use-surface'

type ReconciliationRow = {
  id: string
  label: string
  unit: string
  governmentExtent: number | null
  deedExtent: number | null
  possessionExtent: number | null
  variancePercent: number | null
  withinTolerance: boolean | null
  tolerancePercent: number
}

/**
 * Menus 03 and 12 · Extent reconciliation.
 *
 * Compares the extent in the deed against the government record and actual
 * possession for every survey number or parcel, and flags any variance outside
 * the engine tolerance. This is the check that catches a boundary that has moved.
 */
export function ReconciliationView({ context }: { context: ViewContext }) {
  const { companyId, propertyId, onNavigate } = context
  const { data, error, isLoading, mutate } = useSurface<{ reconciliation: ReconciliationRow[] }>('reconciliation', { companyId, propertyId })

  if (!propertyId) {
    return (
      <Card>
        <Empty
          title="Select a property to reconcile its extents"
          body="Extent reconciliation compares deed, government and possession extents for every survey number and parcel of one property. Choose the property in the scope bar above."
          icon={Scale}
        />
        <div className="flex justify-center pb-6">
          <Button variant="secondary" onClick={() => onNavigate('Company Selection & Property Master')}>Open property master</Button>
        </div>
      </Card>
    )
  }

  if (error) return <ErrorNotice message={error.message} onRetry={() => void mutate()} />
  if (isLoading && !data) return <Loading label="Reconciling extents" />

  const rows = data?.reconciliation ?? []
  const compared = rows.filter((row) => row.variancePercent !== null)
  const outside = compared.filter((row) => row.withinTolerance === false)
  const tolerance = rows[0]?.tolerancePercent ?? 0

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <Metric label="Records compared" value={compared.length} detail={`${rows.length} survey or parcel rows`} icon={Scale} />
        <Metric label="Within tolerance" value={compared.length - outside.length} detail={`±${tolerance}% variance allowed`} icon={CheckCircle2} tone="success" />
        <Metric label="Outside tolerance" value={outside.length} detail="Needs survey verification" icon={AlertTriangle} tone={outside.length > 0 ? 'danger' : 'success'} />
        <Metric label="Largest variance" value={compared.length > 0 ? `${Math.max(...compared.map((row) => Math.abs(row.variancePercent ?? 0))).toFixed(2)}%` : '—'} detail="Absolute deviation from government record" icon={LandPlot} tone={outside.length > 0 ? 'warning' : 'neutral'} />
      </div>

      <Card>
        <CardHeader
          title="Extent reconciliation"
          subtitle={`Deed extent versus government record versus possession, per survey number or parcel. Tolerance ±${tolerance}%.`}
          icon={Scale}
          action={<Badge tone={outside.length > 0 ? 'danger' : 'success'}>{outside.length} outside tolerance</Badge>}
        />
        {rows.length === 0 ? (
          <Empty
            title="No survey numbers or parcels recorded"
            body="Reconciliation reads the survey numbers first and falls back to land parcels. Add either under Land Bank & Parcel Management to run this check."
            icon={LandPlot}
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-left">
              <thead>
                <tr className="border-b border-slate-100 text-[10px] uppercase tracking-[0.13em] text-slate-400">
                  <th className="px-5 py-3 font-semibold">Survey / parcel</th>
                  <th className="px-3 py-3 font-semibold">Government</th>
                  <th className="px-3 py-3 font-semibold">Deed</th>
                  <th className="px-3 py-3 font-semibold">Possession</th>
                  <th className="px-3 py-3 font-semibold">Variance</th>
                  <th className="px-5 py-3 font-semibold">Result</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.id} className="border-b border-slate-50 text-xs text-[#173a5b] last:border-0 hover:bg-slate-50/70">
                    <td className="px-5 py-3 font-semibold">{row.label || '—'}</td>
                    <td className="px-3 py-3 tabular-nums text-slate-600">{row.governmentExtent === null ? '—' : `${row.governmentExtent.toLocaleString('en-IN')} ${row.unit}`}</td>
                    <td className="px-3 py-3 tabular-nums text-slate-600">{row.deedExtent === null ? '—' : `${row.deedExtent.toLocaleString('en-IN')} ${row.unit}`}</td>
                    <td className="px-3 py-3 tabular-nums text-slate-600">{row.possessionExtent === null ? '—' : `${row.possessionExtent.toLocaleString('en-IN')} ${row.unit}`}</td>
                    <td className={`px-3 py-3 font-semibold tabular-nums ${row.withinTolerance === false ? 'text-rose-600' : 'text-slate-600'}`}>
                      {row.variancePercent === null ? '—' : `${row.variancePercent > 0 ? '+' : ''}${row.variancePercent.toFixed(2)}%`}
                    </td>
                    <td className="px-5 py-3">
                      {row.variancePercent === null ? (
                        <Badge tone="muted">Insufficient data</Badge>
                      ) : row.withinTolerance ? (
                        <Badge tone="success"><CheckCircle2 className="size-3" />Within tolerance</Badge>
                      ) : (
                        <Badge tone="danger"><AlertTriangle className="size-3" />Variance exceeds ±{tolerance}%</Badge>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {outside.length > 0 && (
        <div className="rounded-xl border border-rose-200 bg-rose-50/60 p-4">
          <p className="text-xs font-bold text-rose-900">Recommended corrective action</p>
          <p className="mt-1 text-[11px] leading-5 text-rose-800">
            Commission a licensed surveyor to re-measure {outside.map((row) => row.label).filter(Boolean).join(', ')}, then record the outcome as a physical inspection and a government record verification. Until the variance is explained, the title search treats the affected extent as unproven.
          </p>
          <Button variant="danger" className="mt-3" onClick={() => onNavigate('GIS & Survey Mapping')}>Open survey mapping</Button>
        </div>
      )}
    </div>
  )
}
