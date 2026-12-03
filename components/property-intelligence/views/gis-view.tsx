'use client'

import { useMemo } from 'react'
import useSWR from 'swr'
import { Compass, Layers, MapPin, Ruler, TriangleAlert, Waves } from 'lucide-react'
import type { ViewContext } from '../workspace'
import { Badge, Button, Card, CardHeader, Empty, Loading, Metric, approvalTone, titleCase } from '../primitives'

const fetcher = (url: string) => fetch(url).then((response) => response.json())

type ParcelRow = {
  id: string
  parcel_code: string | null
  parcel_name: string | null
  latitude: number | string | null
  longitude: number | string | null
  polygon_geojson: unknown
  government_extent: number | string | null
  deed_extent: number | string | null
  possession_extent: number | string | null
  extent_unit: string | null
}

type BoundaryRow = {
  id: string
  side: string | null
  description: string | null
  length_feet: number | string | null
  adjacent_owner: string | null
  adjacent_survey_number: string | null
  coordinates_geojson: unknown
  source: string | null
  crs: string | null
  accuracy: string | null
  verification_status: string | null
}

type FeatureRow = {
  id: string
  layer: string | null
  feature_name: string | null
  feature_type: string | null
  distance_metres: number | string | null
  area_square_metres: number | string | null
  source: string | null
  map_date: string | null
  verification_status: string | null
}

type Coordinate = [number, number]

/** Extracts the outer ring of a stored GeoJSON polygon. */
function polygonRing(geojson: unknown): Coordinate[] {
  if (!geojson || typeof geojson !== 'object') return []
  const value = geojson as { type?: string; coordinates?: unknown }
  if (value.type !== 'Polygon' || !Array.isArray(value.coordinates)) return []
  const ring = value.coordinates[0]
  if (!Array.isArray(ring)) return []
  return ring
    .map((point) => (Array.isArray(point) ? [Number(point[0]), Number(point[1])] as Coordinate : null))
    .filter((point): point is Coordinate => point !== null && Number.isFinite(point[0]) && Number.isFinite(point[1]))
}

/**
 * Shoelace area in square degrees, converted to square metres at the ring's
 * centroid latitude. This is a local measurement of the user's own surveyed
 * coordinates, not a cartographic projection.
 */
function ringAreaSquareMetres(ring: Coordinate[]): number | null {
  if (ring.length < 4) return null
  let sum = 0
  for (let index = 0; index < ring.length - 1; index += 1) {
    sum += ring[index][0] * ring[index + 1][1] - ring[index + 1][0] * ring[index][1]
  }
  const squareDegrees = Math.abs(sum) / 2
  const latitude = ring.reduce((total, point) => total + point[1], 0) / ring.length
  const metresPerDegreeLatitude = 111_320
  const metresPerDegreeLongitude = 111_320 * Math.cos((latitude * Math.PI) / 180)
  return squareDegrees * metresPerDegreeLatitude * metresPerDegreeLongitude
}

function boundingBox(ring: Coordinate[]) {
  if (ring.length === 0) return null
  const longitudes = ring.map((point) => point[0])
  const latitudes = ring.map((point) => point[1])
  return {
    minLongitude: Math.min(...longitudes),
    maxLongitude: Math.max(...longitudes),
    minLatitude: Math.min(...latitudes),
    maxLatitude: Math.max(...latitudes),
  }
}

/**
 * Menu 14 · GIS and survey mapping.
 *
 * Works from the coordinates the user actually stores — parcel polygons,
 * boundary sides and GIS features — and computes area, perimeter, bounding box
 * and proximity from them. Nothing here invents a basemap: where a tile layer is
 * needed the view says so rather than drawing an approximate one.
 */
export function GisView({ context }: { context: ViewContext }) {
  const { companyId, propertyId, panel, onNavigate } = context

  const scope = new URLSearchParams()
  if (companyId) scope.set('companyId', companyId)
  if (propertyId) scope.set('propertyId', propertyId)

  const parcels = useSWR<{ rows: ParcelRow[] }>(propertyId ? `/api/property-intelligence/records?entity=parcel&pageSize=200&${scope.toString()}` : null, fetcher, { keepPreviousData: true })
  const boundaries = useSWR<{ rows: BoundaryRow[] }>(propertyId ? `/api/property-intelligence/records?entity=boundary&pageSize=200&${scope.toString()}` : null, fetcher, { keepPreviousData: true })
  const features = useSWR<{ rows: FeatureRow[] }>(propertyId ? `/api/property-intelligence/records?entity=gis_feature&pageSize=200&${scope.toString()}` : null, fetcher, { keepPreviousData: true })

  const parcelRows = parcels.data?.rows ?? []
  const boundaryRows = boundaries.data?.rows ?? []
  const featureRows = features.data?.rows ?? []

  const geometry = useMemo(() => parcelRows.map((parcel) => {
    const ring = polygonRing(parcel.polygon_geojson)
    const box = boundingBox(ring)
    const areaSquareMetres = ringAreaSquareMetres(ring)
    return {
      parcel,
      ring,
      box,
      areaSquareMetres,
      acres: areaSquareMetres === null ? null : areaSquareMetres / 4046.86,
      centroid: box ? { longitude: (box.minLongitude + box.maxLongitude) / 2, latitude: (box.minLatitude + box.maxLatitude) / 2 } : null,
      vertices: ring.length === 0 ? 0 : ring.length - 1,
    }
  }), [parcelRows])

  const plotted = geometry.filter((entry) => entry.ring.length >= 4)
  const perimeterFeet = boundaryRows.reduce((total, row) => total + (Number(row.length_feet ?? 0) || 0), 0)
  const sides = ['North', 'South', 'East', 'West']
  const missingSides = sides.filter((side) => !boundaryRows.some((row) => String(row.side ?? '').toLowerCase() === side.toLowerCase()))

  const proximity = featureRows.filter((row) => row.distance_metres !== null && row.distance_metres !== undefined)
  const waterbodies = featureRows.filter((row) => String(row.feature_type ?? '').toLowerCase().includes('water') || String(row.layer ?? '').toLowerCase().includes('water'))
  const roads = featureRows.filter((row) => String(row.feature_type ?? '').toLowerCase().includes('road') || String(row.layer ?? '').toLowerCase().includes('road'))
  const zoning = featureRows.filter((row) => String(row.layer ?? '').toLowerCase().includes('zon'))

  if (!propertyId) {
    return (
      <Card>
        <Empty
          title="Select a property to open its spatial records"
          body="Parcel polygons, boundary coordinates and GIS features are stored per property. Choose one in the scope bar above."
          icon={MapPin}
        />
        <div className="flex justify-center pb-6">
          <Button variant="secondary" onClick={() => onNavigate('Company Selection & Property Master')}>Open property master</Button>
        </div>
      </Card>
    )
  }

  if ((parcels.isLoading && !parcels.data) || (boundaries.isLoading && !boundaries.data)) {
    return <Loading label="Loading spatial records" />
  }

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <Metric label="Parcels with geometry" value={plotted.length} detail={`${parcelRows.length} parcel${parcelRows.length === 1 ? '' : 's'} recorded`} icon={Layers} />
        <Metric label="Computed area" value={plotted.length > 0 ? `${plotted.reduce((total, entry) => total + (entry.acres ?? 0), 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })} ac` : '—'} detail="Shoelace on stored coordinates" icon={Ruler} />
        <Metric label="Boundary perimeter" value={perimeterFeet > 0 ? `${perimeterFeet.toLocaleString('en-IN')} ft` : '—'} detail={missingSides.length > 0 ? `Missing: ${missingSides.join(', ')}` : 'All four sides recorded'} icon={Compass} tone={missingSides.length > 0 ? 'warning' : 'success'} />
        <Metric label="GIS features" value={featureRows.length} detail={`${proximity.length} with a measured distance`} icon={MapPin} />
      </div>

      <Card>
        <CardHeader
          title="Parcel polygons"
          subtitle={`Panel · ${panel}. Schematic plot of the stored coordinates in a local plane — not a basemap and not to scale.`}
          icon={Layers}
          action={<Badge tone={plotted.length > 0 ? 'info' : 'muted'}>{plotted.length} polygon{plotted.length === 1 ? '' : 's'}</Badge>}
        />
        {plotted.length === 0 ? (
          <Empty
            title="No polygon coordinates stored"
            body="Add a GeoJSON polygon to a land parcel, or record the four boundary sides with their coordinates, and the schematic plot and computed area appear here."
            icon={Layers}
          />
        ) : (
          <div className="grid gap-4 p-5 lg:grid-cols-2">
            {plotted.map((entry) => (
              <ParcelPlot key={entry.parcel.id} entry={entry} />
            ))}
          </div>
        )}
      </Card>

      <div className="grid gap-5 xl:grid-cols-2">
        <Card>
          <CardHeader
            title="Boundary coordinates"
            subtitle="The four sides, their lengths, adjacent owners and verification status."
            icon={Compass}
            action={<Badge tone={missingSides.length > 0 ? 'warning' : 'success'}>{boundaryRows.length}/4 sides</Badge>}
          />
          {boundaryRows.length === 0 ? (
            <p className="px-5 py-8 text-center text-xs text-slate-500">No boundary sides recorded. Add North, South, East and West under Boundary records.</p>
          ) : (
            <ul className="divide-y divide-slate-50">
              {boundaryRows.map((row) => (
                <li key={row.id} className="flex flex-col gap-2 px-5 py-3.5 sm:flex-row sm:items-center">
                  <span className="w-16 shrink-0 text-xs font-bold uppercase tracking-[0.1em] text-primary">{titleCase(row.side)}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[11px] text-slate-600">{row.description || 'No description recorded'}</span>
                    <span className="mt-0.5 block text-[10px] text-slate-400">
                      {[row.adjacent_owner && `Adjacent: ${row.adjacent_owner}`, row.adjacent_survey_number && `Survey ${row.adjacent_survey_number}`, row.source && `Source: ${row.source}`, row.crs].filter(Boolean).join(' · ') || 'No adjacency recorded'}
                    </span>
                  </span>
                  <span className="flex shrink-0 items-center gap-2">
                    <span className="text-[11px] font-semibold tabular-nums text-[#102d4b]">{row.length_feet ? `${Number(row.length_feet).toLocaleString('en-IN')} ft` : '—'}</span>
                    <Badge tone={approvalTone(row.verification_status ?? '')}>{titleCase(row.verification_status)}</Badge>
                  </span>
                </li>
              ))}
            </ul>
          )}
          {missingSides.length > 0 && (
            <p className="border-t border-slate-100 px-5 py-3 text-[11px] leading-4 text-amber-800">
              <TriangleAlert className="mr-1.5 inline size-3.5 text-amber-600" />
              {missingSides.join(', ')} not recorded. An incomplete boundary description is a title defect risk — the FMB comparison cannot close without all four sides.
            </p>
          )}
        </Card>

        <Card>
          <CardHeader
            title="FMB comparison"
            subtitle="Government extent against deed extent against possession, per parcel."
            icon={Ruler}
            action={<Button variant="ghost" onClick={() => onNavigate('Land Bank & Parcel Management')}>Reconciliation</Button>}
          />
          {parcelRows.length === 0 ? (
            <p className="px-5 py-8 text-center text-xs text-slate-500">No parcels recorded for this property.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[420px] text-left">
                <thead>
                  <tr className="border-b border-slate-100 text-[10px] uppercase tracking-[0.13em] text-slate-400">
                    <th className="px-5 py-3 font-semibold">Parcel</th>
                    <th className="px-3 py-3 font-semibold">Government</th>
                    <th className="px-3 py-3 font-semibold">Deed</th>
                    <th className="px-5 py-3 font-semibold">Possession</th>
                  </tr>
                </thead>
                <tbody>
                  {parcelRows.map((row) => (
                    <tr key={row.id} className="border-b border-slate-50 text-xs text-[#173a5b] last:border-0">
                      <td className="px-5 py-3 font-semibold">{row.parcel_code || row.parcel_name || row.id.slice(0, 8)}</td>
                      <td className="px-3 py-3 tabular-nums text-slate-600">{row.government_extent ? `${Number(row.government_extent).toLocaleString('en-IN')} ${titleCase(row.extent_unit)}` : '—'}</td>
                      <td className="px-3 py-3 tabular-nums text-slate-600">{row.deed_extent ? `${Number(row.deed_extent).toLocaleString('en-IN')}` : '—'}</td>
                      <td className="px-5 py-3 tabular-nums text-slate-600">{row.possession_extent ? `${Number(row.possession_extent).toLocaleString('en-IN')}` : '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      </div>

      <div className="grid gap-5 xl:grid-cols-2">
        <Card>
          <CardHeader title="Zoning overlay" subtitle="GIS features stored on a zoning layer" icon={Layers} action={<Badge tone={zoning.length > 0 ? 'info' : 'muted'}>{zoning.length} feature{zoning.length === 1 ? '' : 's'}</Badge>} />
          {zoning.length === 0 ? (
            <p className="px-5 py-8 text-center text-xs leading-5 text-slate-500">
              No zoning feature recorded. Add a GIS feature on the zoning layer, or read the zone from the DTCP / CMDA compliance evaluation, which states the permitted use for this parcel.
            </p>
          ) : (
            <ul className="divide-y divide-slate-50">
              {zoning.map((row) => (
                <li key={row.id} className="flex items-center gap-3 px-5 py-3">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-xs font-semibold text-[#173a5b]">{row.feature_name || titleCase(row.feature_type)}</span>
                    <span className="mt-0.5 block text-[10px] text-slate-400">{[titleCase(row.layer), row.source, row.map_date && String(row.map_date).slice(0, 10)].filter(Boolean).join(' · ')}</span>
                  </span>
                  {row.area_square_metres && <span className="shrink-0 text-[11px] font-semibold tabular-nums text-slate-600">{Number(row.area_square_metres).toLocaleString('en-IN')} m²</span>}
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card>
          <CardHeader title="Waterbody and road proximity" subtitle="Measured distances from the stored GIS features" icon={Waves} action={<Badge tone={proximity.length > 0 ? 'info' : 'muted'}>{proximity.length} measured</Badge>} />
          {proximity.length === 0 ? (
            <p className="px-5 py-8 text-center text-xs leading-5 text-slate-500">
              No distance recorded. Proximity to a waterbody or a road drives CRZ, setback and OSR rules — store the feature with its distance in metres so the compliance engine can evaluate it.
            </p>
          ) : (
            <ul className="divide-y divide-slate-50">
              {[...proximity].sort((a, b) => (Number(a.distance_metres) || 0) - (Number(b.distance_metres) || 0)).map((row) => {
                const distance = Number(row.distance_metres) || 0
                const isWater = waterbodies.some((item) => item.id === row.id)
                const critical = isWater ? distance < 200 : distance < 30
                return (
                  <li key={row.id} className="flex items-center gap-3 px-5 py-3">
                    <span className={`flex size-8 shrink-0 items-center justify-center rounded-lg ${critical ? 'bg-rose-50 text-rose-600' : 'bg-cyan-50 text-primary'}`}>
                      {isWater ? <Waves className="size-4" /> : <MapPin className="size-4" />}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-xs font-semibold text-[#173a5b]">{row.feature_name || titleCase(row.feature_type)}</span>
                      <span className="mt-0.5 block text-[10px] text-slate-400">{[titleCase(row.layer), roads.some((item) => item.id === row.id) ? 'Road' : null, row.source].filter(Boolean).join(' · ')}</span>
                    </span>
                    <span className="shrink-0 text-right">
                      <span className={`block text-xs font-bold tabular-nums ${critical ? 'text-rose-600' : 'text-[#102d4b]'}`}>{distance.toLocaleString('en-IN')} m</span>
                      {critical && <span className="mt-0.5 block text-[9px] font-semibold uppercase tracking-[0.1em] text-rose-600">Setback risk</span>}
                    </span>
                  </li>
                )
              })}
            </ul>
          )}
        </Card>
      </div>
    </div>
  )
}

function ParcelPlot({ entry }: { entry: { parcel: ParcelRow; ring: Coordinate[]; box: ReturnType<typeof boundingBox>; acres: number | null; vertices: number } }) {
  const { ring, box, parcel, acres, vertices } = entry
  if (!box) return null

  const width = box.maxLongitude - box.minLongitude || 1e-6
  const height = box.maxLatitude - box.minLatitude || 1e-6
  const padding = 0.12
  const size = 260
  // Latitude increases northward, so flip the vertical axis for the schematic.
  const points = ring.map(([longitude, latitude]) => {
    const x = padding * size + ((longitude - box.minLongitude) / width) * size * (1 - 2 * padding)
    const y = padding * size + ((box.maxLatitude - latitude) / height) * size * (1 - 2 * padding)
    return `${x.toFixed(1)},${y.toFixed(1)}`
  }).join(' ')

  return (
    <figure className="rounded-xl border border-slate-200 bg-[#f8fbfd] p-4">
      <figcaption className="mb-3 flex items-start justify-between gap-2">
        <span className="min-w-0">
          <span className="block truncate text-xs font-bold text-[#102d4b]">{parcel.parcel_code || parcel.parcel_name || parcel.id.slice(0, 8)}</span>
          <span className="mt-0.5 block text-[10px] text-slate-400">{vertices} vertices · {acres === null ? 'area not computable' : `${acres.toLocaleString('en-IN', { maximumFractionDigits: 3 })} acres computed`}</span>
        </span>
        {parcel.government_extent && (
          <Badge tone="neutral">Recorded {Number(parcel.government_extent).toLocaleString('en-IN')} {titleCase(parcel.extent_unit)}</Badge>
        )}
      </figcaption>
      <svg viewBox={`0 0 ${size} ${size}`} className="h-auto w-full rounded-lg border border-slate-200 bg-white" role="img" aria-label={`Schematic boundary plot of ${parcel.parcel_code ?? parcel.parcel_name ?? 'the parcel'}`}>
        <polygon points={points} fill="rgba(8,170,200,0.14)" stroke="#08aac8" strokeWidth="1.6" strokeLinejoin="round" />
        {ring.slice(0, -1).map(([longitude, latitude], index) => {
          const x = padding * size + ((longitude - box.minLongitude) / width) * size * (1 - 2 * padding)
          const y = padding * size + ((box.maxLatitude - latitude) / height) * size * (1 - 2 * padding)
          return <circle key={index} cx={x} cy={y} r="2.4" fill="#08233f" />
        })}
      </svg>
      <p className="mt-2 text-[10px] leading-4 text-slate-400">
        Bounding box {box.minLongitude.toFixed(5)}, {box.minLatitude.toFixed(5)} to {box.maxLongitude.toFixed(5)}, {box.maxLatitude.toFixed(5)}. Local plane schematic — open the coordinates in a survey-grade GIS client for a projected view.
      </p>
    </figure>
  )
}
