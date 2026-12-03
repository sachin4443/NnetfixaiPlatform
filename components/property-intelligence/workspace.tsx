'use client'

import { useEffect, useMemo, useState } from 'react'
import useSWR from 'swr'
import { Building2, ChevronDown, LandPlot, Layers, MapPin } from 'lucide-react'
import { PROPERTY_MENUS, isPropertyIntelligenceView, type PropertyMenuLabel } from '@/lib/property-intelligence/constants'
import { menuByView, resolveTarget } from './menu-map'
import { RecordGrid, type Lookups } from './record-grid'
import { Badge, Button, ErrorNotice, Loading, inputClass } from './primitives'
import { DashboardView } from './views/dashboard-view'
import { CompanySelectionView } from './views/company-view'
import { PropertyWizardView } from './views/wizard-view'
import { ReconciliationView } from './views/reconciliation-view'
import { LandBankView } from './views/landbank-view'
import { DocumentVaultView } from './views/documents-view'
import { SemanticSearchView } from './views/semantic-view'
import { VerificationChecklistView } from './views/verification-view'
import { ComplianceEvaluationView } from './views/compliance-view'
import { TitleSearchView } from './views/title-view'
import { RiskView } from './views/risk-view'
import { GisView } from './views/gis-view'
import { TimelineView } from './views/timeline-view'
import { AssistantView } from './views/assistant-view'
import { ReportsView } from './views/reports-view'
import { ConfigView } from './views/config-view'

export { isPropertyIntelligenceView }

export type CompanyOption = {
  id: string
  code: string
  name: string
  tradeName: string | null
  city: string | null
  state: string | null
  status: string
}

export type PortfolioInsights = {
  properties: number
  totalAcres: number
  parcels: number
  documentsPendingApproval: number
  documentsRejected: number
  riskBuckets: Record<string, number>
  assessedProperties: number
  complianceNonCompliant: number
  openLitigation: number
  renewalsDue: number
  verificationMismatches: number
  approvalsNeedingAction: number
  districts: { district: string; properties: number; acres: number }[]
}

export type Bootstrap = {
  companies: CompanyOption[]
  selectedCompanyId: string | null
  lookups: Lookups
  insights: PortfolioInsights
  counts: Record<string, number>
  engineConfig: Record<string, unknown>
  enabledSpecialChecks: string[]
  enabledAgents: string[]
}

/** Everything a purpose-built analytical view receives from the workspace. */
export type ViewContext = {
  companyId: string | null
  propertyId: string | null
  lookups: Lookups
  insights: PortfolioInsights
  counts: Record<string, number>
  engineConfig: Record<string, unknown>
  enabledSpecialChecks: string[]
  enabledAgents: string[]
  companies: CompanyOption[]
  panel: string
  onNotice: (message: string) => void
  onNavigate: (label: string) => void
  onCompanyChange: (companyId: string | null) => void
  onPropertyChange: (propertyId: string | null) => void
}

const fetcher = (url: string) => fetch(url).then((response) => response.json().then((body) => {
  if (!response.ok) throw new Error(body?.error ?? 'Request failed')
  return body
}))

const MENU_COPY: Record<string, string> = {
  'Property Dashboard': 'Portfolio KPIs, land bank position, district concentration and the attention queue across every company.',
  'Company Selection & Property Master': 'Choose the company whose records you are working on, then govern its property master and project register.',
  'Land Bank & Parcel Management': 'Parcels, survey numbers, subdivisions, boundaries and the extent reconciliation that proves the land bank adds up.',
  'Title Deed & Ownership Records': 'Mother deed, title chain links, deed parties and schedules, owners, interests and ownership events.',
  'Document Intelligence & RAG': 'Upload, classify, OCR, extract, version and search every property document with evidence-grade citations.',
  'Government Land Records': 'Patta, chitta, adangal, A-register, FMB, encumbrance certificates and the verification checklist that tracks them.',
  'Planning & Drawing Approvals': 'Jurisdiction, layout and building plan approvals, conditions, approved drawings and deviation comparison.',
  'DTCP / CMDA / Panchayat Regulations': 'Authorities, development control rules, zoning, the rule builder and machine-evaluated compliance.',
  'RERA & Real Estate Projects': 'Project and promoter registration, quarterly disclosures, complaints, orders and allotment agreements.',
  'Legal & Regulatory Intelligence': 'Acts, rules, government orders, gazette notifications, amendments and effective-date validation.',
  'Guideline & Market Valuation': 'Guideline values, market valuations, comparable sales, transactions and certified valuation reports.',
  'Ownership Chain & Title Search': 'Title search, chain continuity, link gaps, extent reconciliation, ownership graph and contradiction matrix.',
  'Legal Risk & Due Diligence': 'The 100-dimensional risk engine, combinatorial analysis, missing evidence, findings and corrective actions.',
  'GIS & Survey Mapping': 'Parcel polygons, boundary coordinates, FMB comparison, zoning overlay and proximity measurement.',
  'Historical Property Timeline': 'Bitemporal history across ownership, documents, approvals, status changes and litigation.',
  'Compliance & Renewal Tracker': 'Compliance checks and findings, renewal tasks, statutory deadlines and pending NOCs.',
  'Property Litigation & Disputes': 'Cases, court orders, claims, attachments and injunctions, tenancy disputes and hearing schedule.',
  'Lease, Rental & Agreement Management': 'Leases, rent receipts, tenants and occupancy, renewals, agreements for sale and joint development agreements.',
  'Property Financial Intelligence': 'Acquisition and construction cost, mortgages and charges, property tax, insurance and rental yield.',
  'AI Property Legal Assistant': 'Ask the property engine, run specialised agents and read answers with paragraph-level evidence citations.',
  'Reports, Audit & Professional Approval': 'Due diligence reports, section-level drafting, professional review, approval workflow, audit log and exports.',
  'Property Engine Configuration': 'Engine settings, jurisdiction hierarchy, document taxonomy, requirement traceability, access and data sources.',
}

export function PropertyIntelligenceWorkspace({ view, onNavigate, onNotice }: {
  view: PropertyMenuLabel
  onNavigate: (label: string) => void
  onNotice: (message: string) => void
}) {
  const menu = menuByView(view)
  const [companyId, setCompanyId] = useState<string | null>(null)
  const [propertyId, setPropertyId] = useState<string | null>(null)
  const [submenu, setSubmenu] = useState<string>(menu.submenus[0] ?? '')

  // The submenu rail resets whenever the user switches to another menu.
  useEffect(() => { setSubmenu(menu.submenus[0] ?? '') }, [menu])

  const params = new URLSearchParams()
  if (companyId) params.set('companyId', companyId)
  if (propertyId) params.set('propertyId', propertyId)

  const { data, error, isLoading, mutate } = useSWR<Bootstrap>(
    `/api/property-intelligence/bootstrap?${params.toString()}`,
    fetcher,
    { keepPreviousData: true },
  )

  // Adopt the server-resolved company on first load so deep links work.
  useEffect(() => {
    if (!data) return
    if (!companyId && data.selectedCompanyId) setCompanyId(data.selectedCompanyId)
    else if (!companyId && data.companies.length === 1) setCompanyId(data.companies[0].id)
  }, [data, companyId])

  const properties = useMemo(
    () => (data?.lookups.property ?? []).filter((option) => !companyId || !option.companyId || option.companyId === companyId),
    [data, companyId],
  )

  // A property from another company must never stay selected after a switch.
  useEffect(() => {
    if (!propertyId) return
    if (!properties.some((option) => option.id === propertyId)) setPropertyId(null)
  }, [properties, propertyId])

  const target = resolveTarget(menu.view, submenu)
  const selectedCompany = data?.companies.find((company) => company.id === companyId) ?? null
  const selectedProperty = properties.find((option) => option.id === propertyId) ?? null

  const context: ViewContext | null = data ? {
    companyId,
    propertyId,
    lookups: data.lookups,
    insights: data.insights,
    counts: data.counts,
    engineConfig: data.engineConfig,
    enabledSpecialChecks: data.enabledSpecialChecks,
    enabledAgents: data.enabledAgents,
    companies: data.companies,
    panel: submenu,
    onNotice,
    onNavigate,
    onCompanyChange: (next) => { setCompanyId(next); setPropertyId(null) },
    onPropertyChange: setPropertyId,
  } : null

  function renderBody() {
    if (error) return <ErrorNotice message={error instanceof Error ? error.message : 'Could not load the property workspace'} onRetry={() => void mutate()} />
    if (isLoading && !data) return <Loading label="Loading the property intelligence workspace" />
    if (!context) return null

    if (target.kind === 'entity') {
      return <RecordGrid entities={target.entities} companyId={companyId} propertyId={propertyId} lookups={data!.lookups} onNotice={onNotice} />
    }
    if (target.kind === 'empty') {
      return <div className="rounded-xl border border-dashed border-slate-200 bg-white p-10 text-center text-xs text-slate-500">This submenu has no records of its own. Use the submenu rail to open a record set.</div>
    }

    switch (target.view) {
      case 'dashboard': return <DashboardView context={context} />
      case 'company': return <CompanySelectionView context={context} />
      case 'wizard': return <PropertyWizardView context={context} onCreated={() => void mutate()} />
      case 'reconciliation': return <ReconciliationView context={context} />
      case 'landbank': return <LandBankView context={context} />
      case 'documents': return <DocumentVaultView context={context} onChanged={() => void mutate()} />
      case 'semantic': return <SemanticSearchView context={context} />
      case 'verification': return <VerificationChecklistView context={context} />
      case 'compliance': return <ComplianceEvaluationView context={context} />
      case 'title': return <TitleSearchView context={context} />
      case 'risk': return <RiskView context={context} />
      case 'gis': return <GisView context={context} />
      case 'timeline': return <TimelineView context={context} />
      case 'assistant': return <AssistantView context={context} />
      case 'reports': return <ReportsView context={context} />
      case 'config': return <ConfigView context={context} onSaved={() => void mutate()} />
      default: return null
    }
  }

  return (
    <div className="mx-auto max-w-[1500px] px-4 py-7 sm:px-7 lg:px-9">
      <header className="mb-5 flex flex-col justify-between gap-4 lg:flex-row lg:items-end">
        <div>
          <div className="mb-2 flex items-center gap-2 text-[10px] font-bold uppercase tracking-[0.18em] text-primary">
            <span className="size-1.5 rounded-full bg-cyan-500" />
            Property intelligence · menu {menu.id} of {String(PROPERTY_MENUS.length).padStart(2, '0')}
          </div>
          <h1 className="text-balance text-[26px] font-semibold tracking-[-0.04em] text-[#102d4b] sm:text-[30px]">
            {menu.label}<span className="text-cyan-500">.</span>
          </h1>
          <p className="mt-1 max-w-3xl text-[13px] leading-5 text-slate-500">{MENU_COPY[menu.view]}</p>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <Badge tone={selectedCompany ? 'success' : 'warning'}>
            <Building2 className="size-3" />
            {selectedCompany ? selectedCompany.name : 'No company selected'}
          </Badge>
          <Badge tone={selectedProperty ? 'info' : 'neutral'}>
            <LandPlot className="size-3" />
            {selectedProperty ? selectedProperty.label : 'No property selected'}
          </Badge>
        </div>
      </header>

      {/* Company and property scope. Every record in the module inherits this. */}
      <section className="mb-5 rounded-2xl border border-slate-200 bg-white p-4 shadow-[0_4px_18px_rgba(15,35,60,0.03)]">
        <div className="grid gap-4 lg:grid-cols-[1.2fr_1fr_auto]">
          <label className="flex flex-col gap-1.5">
            <span className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-[0.14em] text-slate-500">
              <Building2 className="size-3.5 text-primary" />Company
            </span>
            <div className="relative">
              <select
                value={companyId ?? ''}
                onChange={(event) => { setCompanyId(event.target.value || null); setPropertyId(null) }}
                className={`${inputClass} w-full appearance-none pr-9`}
                aria-label="Select company"
              >
                <option value="">All companies (group view)</option>
                {(data?.companies ?? []).map((company) => (
                  <option key={company.id} value={company.id}>{company.name}{company.code ? ` · ${company.code}` : ''}</option>
                ))}
              </select>
              <ChevronDown className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
            </div>
            <span className="text-[10px] leading-4 text-slate-400">
              {selectedCompany
                ? `${selectedCompany.status} · ${[selectedCompany.city, selectedCompany.state].filter(Boolean).join(', ') || 'Location not recorded'}`
                : 'Records are shown group-wide until a company is chosen.'}
            </span>
          </label>

          <label className="flex flex-col gap-1.5">
            <span className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-[0.14em] text-slate-500">
              <MapPin className="size-3.5 text-primary" />Property
            </span>
            <div className="relative">
              <select
                value={propertyId ?? ''}
                onChange={(event) => setPropertyId(event.target.value || null)}
                className={`${inputClass} w-full appearance-none pr-9`}
                aria-label="Select property"
                disabled={!companyId}
              >
                <option value="">{companyId ? 'All properties of this company' : 'Select a company first'}</option>
                {properties.map((option) => <option key={option.id} value={option.id}>{option.label}</option>)}
              </select>
              <ChevronDown className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
            </div>
            <span className="text-[10px] leading-4 text-slate-400">
              {properties.length} propert{properties.length === 1 ? 'y' : 'ies'} in scope
              {data?.insights.totalAcres ? ` · ${Number(data.insights.totalAcres).toLocaleString('en-IN', { maximumFractionDigits: 2 })} acres` : ''}
            </span>
          </label>

          <div className="flex items-end gap-2">
            <Button variant="secondary" onClick={() => void mutate()} className="h-10">Refresh</Button>
            <Button variant="primary" onClick={() => onNavigate('Company Selection & Property Master')} className="h-10">
              <Layers className="size-3.5" />Property master
            </Button>
          </div>
        </div>
      </section>

      {/* Submenu rail: every submenu named in the master architecture. */}
      <nav aria-label={`${menu.label} submenus`} className="mb-5 -mx-1 overflow-x-auto px-1 pb-1">
        <div className="flex min-w-max gap-1.5">
          {menu.submenus.map((item) => {
            const selected = item === submenu
            const owned = resolveTarget(menu.view, item)
            const badge = owned.kind === 'entity'
              ? owned.entities.reduce((total, entity) => total + (data?.counts[entity.key] ?? 0), 0)
              : 0
            return (
              <button
                key={item}
                onClick={() => setSubmenu(item)}
                aria-current={selected ? 'true' : undefined}
                className={`inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-[11.5px] font-semibold whitespace-nowrap transition ${selected ? 'bg-[#08233f] text-white shadow-[0_6px_14px_rgba(8,35,63,0.18)]' : 'border border-slate-200 bg-white text-slate-500 hover:border-cyan-200 hover:text-[#102d4b]'}`}
              >
                {item}
                {badge > 0 && (
                  <span className={`rounded-md px-1.5 py-0.5 text-[9px] font-bold tabular-nums ${selected ? 'bg-white/15 text-cyan-200' : 'bg-slate-100 text-slate-500'}`}>{badge}</span>
                )}
              </button>
            )
          })}
        </div>
      </nav>

      {renderBody()}
    </div>
  )
}
