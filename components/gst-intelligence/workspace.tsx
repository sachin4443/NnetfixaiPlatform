'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import useSWR from 'swr'
import { MapPin, ReceiptIndianRupee } from 'lucide-react'
import { GroupCompanySelect } from '@/components/groups/group-company-select'
import { GST_MENU_VIEWS, GST_MENUS } from '@/lib/gst-intelligence/constants'
import type { CommandInsights } from '@/lib/gst-intelligence/engines'
import { menuByView, resolveTarget } from './menu-map'
import { RecordGrid, type Lookups } from './record-grid'
import { ErrorNotice, Loading, inputClass } from './primitives'
import { CommandView } from './views/command-view'
import { EngineView } from './views/engine-view'
import { HistoricalView } from './views/historical-view'
import { JurisdictionView } from './views/jurisdiction-view'
import { ResearchView } from './views/research-view'
import { CalculatorView } from './views/calculator-view'
import { ReturnsView } from './views/returns-view'
import { NoticeView } from './views/notice-view'
import { AppealView } from './views/appeal-view'
import { UpdatesView } from './views/updates-view'
import { CertificationView } from './views/certification-view'
import { McpView } from './views/mcp-view'
import { AuditView } from './views/audit-view'
import { ConfigView } from './views/config-view'
import { LawTextView } from './views/lawtext-view'
import { MonitorView } from './views/monitor-view'

export function isGstIntelligenceView(view: string): boolean {
  return GST_MENU_VIEWS.includes(view)
}

type Bootstrap = {
  companies: { id: string; name: string; code: string; gstin: string | null; groupId: string | null }[]
  jurisdictions: { code: string; name: string; type: string }[]
  /** How many jurisdictions the statute defines (28 states, 8 UTs and the Centre). */
  statutoryJurisdictions: number
  selectedCompanyId: string | null
  selectedJurisdictionCode: string | null
  lookups: Lookups
  insights: CommandInsights
  counts: Record<string, number>
  engineConfig: Record<string, unknown>
  agents: { key: string; name: string; focus: string }[]
  mcpTools: Record<string, unknown>[]
}

const fetcher = (url: string) => fetch(url).then((response) => response.json().then((body) => {
  if (!response.ok) throw new Error(body?.error ?? 'Request failed')
  return body
}))

/**
 * The GST Intelligence workspace shell.
 *
 * One bootstrap call loads the companies, the statutory jurisdictions, the
 * reference lookups and the live command insights; every submenu then renders
 * either the generic record grid or its purpose-built analytical view against
 * that same company and jurisdiction scope.
 */
export function GstIntelligenceWorkspace({ view, initialSubmenu, onNavigate, onNotice }: {
  view: string
  /** Submenu to open first (a notification link "Menu|Submenu"). */
  initialSubmenu?: string
  onNavigate: (label: string) => void
  onNotice: (message: string) => void
}) {
  const menu = menuByView(view)
  const firstSubmenu = initialSubmenu && menu.submenus.includes(initialSubmenu) ? initialSubmenu : menu.submenus[0] ?? ''
  const [submenu, setSubmenu] = useState<string>(firstSubmenu)
  const [companyId, setCompanyId] = useState<string | null>(null)
  const [jurisdictionCode, setJurisdictionCode] = useState<string | null>(null)
  const [bootstrapped, setBootstrapped] = useState(false)

  const scope = useMemo(() => {
    const params = new URLSearchParams()
    if (companyId) params.set('companyId', companyId)
    if (jurisdictionCode) params.set('jurisdictionCode', jurisdictionCode)
    const query = params.toString()
    return query ? `?${query}` : ''
  }, [companyId, jurisdictionCode])

  const { data, error, isLoading, mutate } = useSWR<Bootstrap>(`/api/gst-intelligence/bootstrap${scope}`, fetcher)

  // Adopt the server's remembered scope once, then let the user drive it.
  useEffect(() => {
    if (!data || bootstrapped) return
    setCompanyId(data.selectedCompanyId)
    setJurisdictionCode(data.selectedJurisdictionCode)
    setBootstrapped(true)
  }, [data, bootstrapped])

  useEffect(() => {
    setSubmenu(firstSubmenu)
  }, [menu, firstSubmenu])

  const refresh = useCallback(() => { void mutate() }, [mutate])
  const target = useMemo(() => resolveTarget(menu.view, submenu), [menu.view, submenu])

  if (error) {
    return (
      <div className="mx-auto max-w-[1500px] px-4 py-7 sm:px-7 lg:px-9">
        <ErrorNotice message={error instanceof Error ? error.message : 'The GST workspace could not load'} onRetry={refresh} />
      </div>
    )
  }

  if (isLoading || !data) {
    return (
      <div className="mx-auto max-w-[1500px] px-4 py-7 sm:px-7 lg:px-9">
        <Loading label="Loading the GST Intelligence workspace" />
      </div>
    )
  }

  const shared = {
    companyId,
    jurisdictionCode,
    lookups: data.lookups,
    insights: data.insights,
    counts: data.counts,
    engineConfig: data.engineConfig,
    agents: data.agents,
    mcpTools: data.mcpTools,
    jurisdictions: data.jurisdictions,
    scope,
    onNotice,
    onNavigate,
    onRefresh: refresh,
  }

  return (
    <div className="mx-auto max-w-[1500px] px-4 py-7 sm:px-7 lg:px-9">
      <header className="mb-5 flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <div className="mb-2 flex items-center gap-2 text-[10px] font-bold uppercase tracking-[0.18em] text-primary">
            <ReceiptIndianRupee className="size-3.5" />
            Menu {menu.id} · {menu.view}
          </div>
          <h1 className="text-[26px] font-semibold tracking-[-0.04em] text-[#102d4b] sm:text-[30px]">
            {menu.view}<span className="text-cyan-500">.</span>
          </h1>
          <p className="mt-1 max-w-3xl text-[13px] leading-5 text-slate-500">{menu.description}</p>
        </div>

        <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
          <div className="sm:w-[30rem]">
            <GroupCompanySelect
              companies={data.companies.map((company) => ({ id: company.id, name: company.name, code: company.gstin, groupId: company.groupId }))}
              value={companyId ?? ''}
              onChange={(id) => { setCompanyId(id || null); setBootstrapped(true) }}
              allLabel="All companies"
              selectClass={`${inputClass} w-full`}
              labelClass="flex flex-col gap-1.5 text-[10px] font-bold uppercase tracking-[0.14em] text-slate-500"
            />
          </div>

          <label className="flex flex-col gap-1.5 text-[10px] font-bold uppercase tracking-[0.14em] text-slate-500">
            <span className="flex items-center gap-1.5"><MapPin className="size-3" />Jurisdiction</span>
            <select
              value={jurisdictionCode ?? ''}
              onChange={(event) => { setJurisdictionCode(event.target.value || null); setBootstrapped(true) }}
              className={`${inputClass} w-full sm:w-56`}
            >
              <option value="">All jurisdictions</option>
              {data.jurisdictions.map((jurisdiction) => (
                <option key={jurisdiction.code} value={jurisdiction.code}>{jurisdiction.name}</option>
              ))}
            </select>
          </label>
        </div>
      </header>

      <nav aria-label={`${menu.view} submenus`} className="mb-5 flex flex-wrap gap-1.5 border-b border-slate-200 pb-3">
        {menu.submenus.map((item) => (
          <button
            key={item}
            onClick={() => setSubmenu(item)}
            aria-current={item === submenu ? 'page' : undefined}
            className={`rounded-lg px-3 py-1.5 text-[11px] font-semibold transition ${item === submenu ? 'bg-[#08233f] text-white' : 'border border-slate-200 bg-white text-slate-500 hover:bg-slate-50 hover:text-[#102d4b]'}`}
          >
            {item}
          </button>
        ))}
      </nav>

      {target.kind === 'entity' && (
        <RecordGrid entities={target.entities} companyId={companyId} jurisdictionCode={jurisdictionCode} lookups={data.lookups} onNotice={onNotice} />
      )}

      {target.kind === 'view' && target.view === 'command' && <CommandView {...shared} />}
      {target.kind === 'view' && target.view !== 'command' && (() => {
        const viewProps = { ...shared, panel: target.panel, entities: target.entities }
        switch (target.view) {
          case 'engine': return <EngineView {...viewProps} />
          case 'historical': return <HistoricalView {...viewProps} />
          case 'jurisdiction': return <JurisdictionView {...viewProps} />
          case 'research': return <ResearchView {...viewProps} />
          case 'calculator': return <CalculatorView {...viewProps} />
          case 'returns': return <ReturnsView {...viewProps} />
          case 'notice': return <NoticeView {...viewProps} />
          case 'appeal': return <AppealView {...viewProps} />
          case 'updates': return <UpdatesView {...viewProps} />
          case 'certification': return <CertificationView {...viewProps} />
          case 'mcp': return <McpView {...viewProps} />
          case 'audit': return <AuditView {...viewProps} />
          case 'config': return <ConfigView {...viewProps} />
          case 'lawtext': return <LawTextView {...viewProps} />
          case 'monitor': return <MonitorView {...viewProps} />
          default: return null
        }
      })()}

      {/* The stored records behind the submenu, under its engine view. */}
      {target.kind === 'view' && target.view !== 'command' && target.entities.length > 0 && (
        <div className="mt-6">
          <RecordGrid entities={target.entities} companyId={companyId} jurisdictionCode={jurisdictionCode} lookups={data.lookups} onNotice={onNotice} />
        </div>
      )}

      {target.kind === 'empty' && (
        <div className="rounded-xl border border-dashed border-slate-200 bg-white p-8 text-center">
          <p className="text-sm font-bold text-[#102d4b]">{submenu}</p>
          <p className="mx-auto mt-2 max-w-xl text-[11px] leading-5 text-slate-500">
            This submenu has no records or engine surface of its own yet. Choose another submenu, or open
            {' '}
            <button onClick={() => onNavigate(GST_MENUS[14]!.view)} className="font-semibold text-primary underline-offset-2 hover:underline">Engine Configuration</button>
            {' '}to see how the module is wired.
          </p>
        </div>
      )}
    </div>
  )
}

/**
 * The 'GST intelligence' entry of the main navigation: a picker of the fifteen
 * modules above the workspace, so every menu of the engine is one click away.
 */
export function GstIntelligenceHub({ initialView, onNotice }: { initialView?: string; onNotice: (message: string) => void }) {
  // initialView is a module ("Automatic Legal Updates") or a module and submenu ("Automatic Legal Updates|Update queue").
  const [initialModule, initialSubmenu] = (initialView ?? '').split('|')
  const [view, setView] = useState<string>(initialModule && isGstIntelligenceView(initialModule) ? initialModule : GST_MENUS[1]!.view)
  return (
    <div>
      <nav aria-label="GST Intelligence modules" className="sticky top-[72px] z-10 border-b border-slate-200 bg-white/95 px-4 py-2 backdrop-blur sm:px-7 lg:px-9">
        <div className="mx-auto flex max-w-[1500px] gap-1 overflow-x-auto">
          {GST_MENUS.map((menu) => (
            <button
              key={menu.id}
              data-gst-module={menu.view}
              onClick={() => setView(menu.view)}
              aria-current={menu.view === view ? 'page' : undefined}
              className={`shrink-0 rounded-lg px-2.5 py-1.5 text-[11px] font-semibold transition ${menu.view === view ? 'bg-cyan-50 text-[#007f9b]' : 'text-slate-500 hover:bg-slate-50 hover:text-[#102d4b]'}`}
            >
              <span className="mr-1 text-[9px] text-slate-400">{menu.id}</span>{menu.view}
            </button>
          ))}
        </div>
      </nav>
      <GstIntelligenceWorkspace view={view} initialSubmenu={view === initialModule ? initialSubmenu : undefined} onNavigate={(label) => { if (isGstIntelligenceView(label)) setView(label) }} onNotice={onNotice} />
    </div>
  )
}
