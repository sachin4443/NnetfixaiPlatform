'use client'

import { useMemo } from 'react'
import useSWR from 'swr'
import { ArrowUpRight, Building2, CheckCircle2, LandPlot } from 'lucide-react'
import type { ViewContext } from '../workspace'
import { Badge, Button, Card, CardHeader, Empty, Loading } from '../primitives'

const fetcher = (url: string) => fetch(url).then((response) => response.json())

type PropertyRow = { id: string; company_id: string | null; property_name: string; district: string | null; extent_acres: number | string | null; current_status: string | null; legal_status: string | null }

/**
 * Menu 02 · Company selection.
 *
 * The company chosen here scopes every other menu in the module, so this view
 * shows the property position of each company before the user commits to one.
 */
export function CompanySelectionView({ context }: { context: ViewContext }) {
  const { companies, companyId, onCompanyChange, onNavigate, onNotice } = context

  const { data, isLoading } = useSWR<{ rows: PropertyRow[] }>('/api/property-intelligence/records?entity=property&pageSize=500', fetcher, { keepPreviousData: true })

  const byCompany = useMemo(() => {
    const grouped = new Map<string, { properties: number; acres: number }>()
    for (const row of data?.rows ?? []) {
      const key = row.company_id ?? 'unassigned'
      const entry = grouped.get(key) ?? { properties: 0, acres: 0 }
      entry.properties += 1
      entry.acres += Number(row.extent_acres ?? 0) || 0
      grouped.set(key, entry)
    }
    return grouped
  }, [data])

  const unassigned = byCompany.get('unassigned')

  return (
    <div className="space-y-5">
      <Card>
        <CardHeader
          title="Choose the company you are working on"
          subtitle="Property records, documents, approvals and risk assessments are all scoped to this company."
          icon={Building2}
          action={
            <Button variant="secondary" onClick={() => { onCompanyChange(null); onNotice('Showing the group-wide consolidated view.') }}>
              Group-wide view
            </Button>
          }
        />
        {isLoading && !data ? (
          <Loading label="Loading companies" />
        ) : companies.length === 0 ? (
          <Empty
            title="No companies yet"
            body="Property records attach to a company from the Organisation Master. Create the company there first, then return to build its property register."
            icon={Building2}
          />
        ) : (
          <ul className="grid gap-3 p-5 md:grid-cols-2 xl:grid-cols-3">
            {companies.map((company) => {
              const stats = byCompany.get(company.id) ?? { properties: 0, acres: 0 }
              const selected = company.id === companyId
              return (
                <li key={company.id}>
                  <button
                    onClick={() => { onCompanyChange(company.id); onNotice(`${company.name} selected. Every menu now shows its property records.`) }}
                    aria-pressed={selected}
                    className={`flex h-full w-full flex-col rounded-xl border p-4 text-left transition ${selected ? 'border-cyan-300 bg-cyan-50/60 shadow-[0_6px_18px_rgba(8,170,200,0.12)]' : 'border-slate-200 bg-white hover:border-cyan-200 hover:shadow-sm'}`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-[#08233f] text-cyan-300"><Building2 className="size-4" /></span>
                      {selected && <Badge tone="success"><CheckCircle2 className="size-3" />In scope</Badge>}
                    </div>
                    <span className="mt-3 block text-sm font-bold leading-5 text-[#102d4b]">{company.name}</span>
                    <span className="mt-1 block text-[11px] text-slate-500">{company.code || 'No company code'} · {[company.city, company.state].filter(Boolean).join(', ') || 'Location not recorded'}</span>
                    <span className="mt-3 flex items-center gap-3 border-t border-slate-100 pt-3 text-[11px] font-semibold text-slate-600">
                      <span className="inline-flex items-center gap-1"><LandPlot className="size-3.5 text-primary" />{stats.properties} propert{stats.properties === 1 ? 'y' : 'ies'}</span>
                      <span className="tabular-nums">{stats.acres.toLocaleString('en-IN', { maximumFractionDigits: 2 })} ac</span>
                    </span>
                  </button>
                </li>
              )
            })}
          </ul>
        )}
      </Card>

      {unassigned && unassigned.properties > 0 && (
        <div className="flex flex-col gap-3 rounded-xl border border-amber-200 bg-amber-50/60 p-4 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-xs leading-5 text-amber-900">
            <strong className="font-bold">{unassigned.properties}</strong> propert{unassigned.properties === 1 ? 'y has' : 'ies have'} no company attached. Assign a company so group consolidation and reporting stay complete.
          </p>
          <Button variant="secondary" onClick={() => onNavigate('Company Selection & Property Master')}>Open property master</Button>
        </div>
      )}

      <Card>
        <CardHeader title="What company selection controls" subtitle="The scope contract applied across all 22 menus" icon={ArrowUpRight} />
        <ul className="divide-y divide-slate-50">
          {[
            ['Record creation', 'Company-scoped and property-scoped entities inherit the selected company automatically, so a record can never be filed against the wrong entity.'],
            ['Reads and search', 'Every list, lookup and analytical surface filters by the selected company. Choosing "All companies" gives the group-wide consolidation.'],
            ['Documents and approvals', 'Uploads, OCR extractions, planning approvals and RERA registrations are stored against the company and, where relevant, the property.'],
            ['Risk and reporting', 'The 100-dimensional engine, compliance evaluation and due diligence report all run per property within the selected company.'],
          ].map(([title, body]) => (
            <li key={title} className="px-5 py-3.5">
              <p className="text-xs font-semibold text-[#173a5b]">{title}</p>
              <p className="mt-1 text-[11px] leading-5 text-slate-500">{body}</p>
            </li>
          ))}
        </ul>
      </Card>
    </div>
  )
}
