'use client'

import { useMemo } from 'react'
import useSWR from 'swr'
import { ArrowUpRight, LandPlot, Layers, MapPin, Wallet } from 'lucide-react'
import { UNIT_TO_SQFT, type ExtentUnit } from '@/lib/property-intelligence/constants'
import type { ViewContext } from '../workspace'
import { Badge, BarRow, Button, Card, CardHeader, Empty, Loading, Metric, titleCase } from '../primitives'

const fetcher = (url: string) => fetch(url).then((response) => response.json())

type ParcelRow = {
  id: string
  parcel_code: string | null
  parcel_name: string | null
  district: string | null
  revenue_village: string | null
  classification: string | null
  land_use: string | null
  parcel_status: string | null
  extent_value: number | string | null
  extent_unit: string | null
  extent_square_feet: number | string | null
  acquisition_value: number | string | null
}

/** Normalises every parcel to square feet so mixed units can be totalled. */
function toSquareFeet(row: ParcelRow): number {
  const explicit = Number(row.extent_square_feet ?? 0)
  if (Number.isFinite(explicit) && explicit > 0) return explicit
  const value = Number(row.extent_value ?? 0)
  if (!Number.isFinite(value) || value <= 0) return 0
  const unit = (row.extent_unit ?? 'acre').replaceAll(' ', '_') as ExtentUnit
  return value * (UNIT_TO_SQFT[unit] ?? UNIT_TO_SQFT.acre)
}

function bucket(rows: ParcelRow[], key: keyof ParcelRow): { label: string; value: number; sqft: number }[] {
  const grouped = new Map<string, { value: number; sqft: number }>()
  for (const row of rows) {
    const label = titleCase(row[key] ? String(row[key]) : '')
    const entry = grouped.get(label) ?? { value: 0, sqft: 0 }
    entry.value += 1
    entry.sqft += toSquareFeet(row)
    grouped.set(label, entry)
  }
  return [...grouped.entries()]
    .map(([label, entry]) => ({ label, ...entry }))
    .sort((a, b) => b.value - a.value)
}

/**
 * Menu 03 · Land bank analytics.
 *
 * Aggregates the stored parcels by classification, use, status and district, and
 * normalises mixed extent units to square feet so the totals are comparable.
 */
export function LandBankView({ context }: { context: ViewContext }) {
  const { companyId, propertyId, onNavigate } = context

  const params = new URLSearchParams({ entity: 'parcel', pageSize: '500' })
  if (companyId) params.set('companyId', companyId)
  if (propertyId) params.set('propertyId', propertyId)

  const { data, isLoading } = useSWR<{ rows: ParcelRow[] }>(`/api/property-intelligence/records?${params.toString()}`, fetcher, { keepPreviousData: true })
  const rows = data?.rows ?? []

  const totals = useMemo(() => {
    const sqft = rows.reduce((total, row) => total + toSquareFeet(row), 0)
    const value = rows.reduce((total, row) => total + (Number(row.acquisition_value ?? 0) || 0), 0)
    return { sqft, acres: sqft / 43560, value }
  }, [rows])

  const classifications = useMemo(() => bucket(rows, 'classification'), [rows])
  const uses = useMemo(() => bucket(rows, 'land_use'), [rows])
  const statuses = useMemo(() => bucket(rows, 'parcel_status'), [rows])
  const districts = useMemo(() => bucket(rows, 'district'), [rows])

  if (isLoading && !data) return <Loading label="Loading the land bank" />

  if (rows.length === 0) {
    return (
      <Card>
        <Empty
          title="No parcels in this scope"
          body="Land bank analytics aggregates the parcels you record under Land parcels. Add the first parcel and this view fills in automatically."
          icon={LandPlot}
        />
        <div className="flex justify-center pb-6">
          <Button variant="primary" onClick={() => onNavigate('Land Bank & Parcel Management')}>Open land parcels</Button>
        </div>
      </Card>
    )
  }

  const maxSqft = Math.max(1, ...classifications.map((entry) => entry.sqft))

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <Metric label="Parcels held" value={rows.length} detail={`${districts.length} district${districts.length === 1 ? '' : 's'}`} icon={LandPlot} />
        <Metric label="Total extent" value={`${totals.acres.toLocaleString('en-IN', { maximumFractionDigits: 2 })} ac`} detail={`${Math.round(totals.sqft).toLocaleString('en-IN')} sq ft normalised`} icon={Layers} />
        <Metric label="Acquisition value" value={totals.value > 0 ? `₹${(totals.value / 10000000).toLocaleString('en-IN', { maximumFractionDigits: 2 })} Cr` : '—'} detail="Sum of recorded acquisition cost" icon={Wallet} />
        <Metric label="Average parcel" value={`${(totals.acres / rows.length).toLocaleString('en-IN', { maximumFractionDigits: 2 })} ac`} detail="Across the current scope" icon={MapPin} />
      </div>

      <div className="grid gap-5 xl:grid-cols-2">
        <Card>
          <CardHeader title="By land classification" subtitle="Extent normalised to square feet" icon={Layers} />
          <div className="space-y-3 p-5">
            {classifications.map((entry) => (
              <div key={entry.label} className="flex items-center gap-3">
                <span className="w-36 shrink-0 truncate text-[11px] font-medium text-slate-600" title={entry.label}>{entry.label}</span>
                <span className="h-2 flex-1 overflow-hidden rounded-full bg-slate-100">
                  <span className="block h-full rounded-full bg-cyan-500 transition-all" style={{ width: `${Math.max(3, (entry.sqft / maxSqft) * 100)}%` }} />
                </span>
                <span className="w-28 shrink-0 text-right text-[11px] font-semibold tabular-nums text-[#102d4b]">
                  {entry.value} · {(entry.sqft / 43560).toLocaleString('en-IN', { maximumFractionDigits: 1 })} ac
                </span>
              </div>
            ))}
          </div>
        </Card>

        <Card>
          <CardHeader title="By land use" subtitle="Parcel count per recorded use" icon={MapPin} />
          <div className="space-y-3 p-5">
            {uses.map((entry) => <BarRow key={entry.label} label={entry.label} value={entry.value} total={rows.length} />)}
          </div>
        </Card>

        <Card>
          <CardHeader title="By parcel status" subtitle="Existing, subdivided, transferred, encroached or disputed" icon={LandPlot} />
          <div className="space-y-3 p-5">
            {statuses.map((entry) => (
              <BarRow
                key={entry.label}
                label={entry.label}
                value={entry.value}
                total={rows.length}
                tone={entry.label === 'Disputed' || entry.label === 'Encroached' ? 'danger' : entry.label === 'Existing' ? 'success' : 'info'}
              />
            ))}
          </div>
        </Card>

        <Card>
          <CardHeader
            title="By district"
            subtitle="Where the land bank is concentrated"
            icon={MapPin}
            action={<Button variant="ghost" onClick={() => onNavigate('Property Dashboard')}>Dashboard<ArrowUpRight className="size-3" /></Button>}
          />
          <div className="space-y-3 p-5">
            {districts.map((entry) => <BarRow key={entry.label} label={entry.label} value={entry.value} total={rows.length} tone="info" />)}
          </div>
        </Card>
      </div>

      <Card>
        <CardHeader
          title="Parcel register"
          subtitle="The stored records behind every figure above"
          icon={Layers}
          action={<Badge tone="info">{rows.length} parcels</Badge>}
        />
        <div className="overflow-x-auto">
          <table className="w-full min-w-[820px] text-left">
            <thead>
              <tr className="border-b border-slate-100 text-[10px] uppercase tracking-[0.13em] text-slate-400">
                <th className="px-5 py-3 font-semibold">Parcel</th>
                <th className="px-3 py-3 font-semibold">Village / district</th>
                <th className="px-3 py-3 font-semibold">Classification</th>
                <th className="px-3 py-3 font-semibold">Use</th>
                <th className="px-3 py-3 font-semibold">Extent</th>
                <th className="px-5 py-3 font-semibold">Status</th>
              </tr>
            </thead>
            <tbody>
              {rows.slice(0, 50).map((row) => (
                <tr key={row.id} className="border-b border-slate-50 text-xs text-[#173a5b] last:border-0 hover:bg-slate-50/70">
                  <td className="px-5 py-3 font-semibold">{row.parcel_code || row.parcel_name || row.id.slice(0, 8)}</td>
                  <td className="px-3 py-3 text-slate-600">{[row.revenue_village, row.district].filter(Boolean).join(' · ') || '—'}</td>
                  <td className="px-3 py-3 text-slate-600">{titleCase(row.classification)}</td>
                  <td className="px-3 py-3 text-slate-600">{titleCase(row.land_use)}</td>
                  <td className="px-3 py-3 tabular-nums text-slate-600">
                    {row.extent_value ? `${Number(row.extent_value).toLocaleString('en-IN')} ${titleCase(row.extent_unit)}` : `${Math.round(toSquareFeet(row)).toLocaleString('en-IN')} sq ft`}
                  </td>
                  <td className="px-5 py-3">
                    <Badge tone={row.parcel_status === 'Disputed' || row.parcel_status === 'Encroached' ? 'danger' : row.parcel_status === 'Existing' ? 'success' : 'neutral'}>
                      {titleCase(row.parcel_status)}
                    </Badge>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {rows.length > 50 && <p className="border-t border-slate-100 px-5 py-3 text-[11px] text-slate-500">Showing the first 50 of {rows.length} parcels. Export the full set as CSV from the Land parcels submenu.</p>}
      </Card>
    </div>
  )
}
