'use client'

import { useEffect, useState } from 'react'
import useSWR from 'swr'
import { Database, FileStack, Layers, Network, Save, ShieldCheck, SlidersHorizontal } from 'lucide-react'
import {
  ARCHITECTURE_RULES, DOCUMENT_TAXONOMY, GOVERNMENT_SOURCES, JURISDICTION_LEVELS,
  ENGINE_CONFIG_DEFAULTS,
} from '@/lib/property-intelligence/constants'
import type { ViewContext } from '../workspace'
import { Badge, BarRow, Button, Card, CardHeader, Empty, ErrorNotice, Field, Loading, Metric, inputClass, titleCase } from '../primitives'

const fetcher = (url: string) => fetch(url).then((response) => response.json().then((body) => {
  if (!response.ok) throw new Error(body?.error ?? 'Request failed')
  return body
}))

type ConfigResponse = {
  config: Record<string, string | number | boolean>
  enabledSpecialChecks: string[]
  enabledAgents: string[]
  specialChecks: { key: string; label: string; detail: string }[]
  agents: { key: string; name: string; responsibility: string }[]
  updatedBy: string | null
  updatedAt: string | null
}

type RequirementRow = {
  id: string
  requirement_id: string | null
  main_menu: string | null
  submenu: string | null
  heading: string | null
  parameter: string | null
  database_table: string | null
  api_endpoint: string | null
  validation_rule: string | null
  ai_integration: string | null
  test_case: string | null
  priority: string | null
  status: string | null
  reviewer: string | null
  evidence: string | null
  blocked_reason: string | null
}

const NUMBER_KEYS = ['extentTolerancePercent', 'titleChainLookbackYears', 'ecLookbackYears', 'guidelineValueLookbackYears']
const BOOLEAN_KEYS = Object.keys(ENGINE_CONFIG_DEFAULTS).filter((key) => typeof ENGINE_CONFIG_DEFAULTS[key as keyof typeof ENGINE_CONFIG_DEFAULTS] === 'boolean')
const TEXT_KEYS = Object.keys(ENGINE_CONFIG_DEFAULTS).filter((key) => !NUMBER_KEYS.includes(key) && !BOOLEAN_KEYS.includes(key))

const BOOLEAN_LABELS: Record<string, string> = {
  autoRunRulesEngine: 'Run the compliance rules engine automatically',
  autoRunDimensionAnalysis: 'Run the 100-dimensional analysis automatically',
  requireProfessionalApprovalForReports: 'Require professional approval before a report is issued',
  treatOcrAsVerifiedEvidence: 'Treat OCR output as verified evidence',
  treatPattaAsConclusiveOwnership: 'Treat a patta as conclusive proof of ownership',
  treatEcAsClearTitle: 'Treat an encumbrance certificate as clear title',
  treatSatelliteImageryAsCadastralBoundary: 'Treat satellite imagery as a cadastral boundary',
  companyLevelAccessIsolation: 'Isolate access at company level',
  immutableAudit: 'Keep the audit log immutable',
  bitemporalOwnership: 'Track ownership bitemporally',
}

const BOOLEAN_WARNINGS = new Set(['treatOcrAsVerifiedEvidence', 'treatPattaAsConclusiveOwnership', 'treatEcAsClearTitle', 'treatSatelliteImageryAsCadastralBoundary'])

/**
 * Menu 22 · Property engine configuration.
 *
 * The settings here change how every engine concludes: the extent tolerance the
 * reconciliation applies, the lookback the title chain and EC cover, and the four
 * switches that decide whether a single record may be treated as conclusive
 * proof. Those four are off by default and the UI explains why turning them on
 * would weaken every conclusion downstream.
 */
export function ConfigView({ context, onSaved }: { context: ViewContext; onSaved: () => void }) {
  const { panel, onNotice } = context
  const { data, error, isLoading, mutate } = useSWR<ConfigResponse>('/api/property-intelligence/config', fetcher)
  const requirements = useSWR<{ rows: RequirementRow[]; total: number }>('/api/property-intelligence/records?entity=requirement&pageSize=300', fetcher, { keepPreviousData: true })

  const [config, setConfig] = useState<Record<string, string | number | boolean>>({})
  const [checks, setChecks] = useState<string[]>([])
  const [agents, setAgents] = useState<string[]>([])
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)

  useEffect(() => {
    if (!data) return
    setConfig(data.config)
    setChecks(data.enabledSpecialChecks)
    setAgents(data.enabledAgents)
  }, [data])

  async function save() {
    setSaving(true)
    setSaveError(null)
    const response = await fetch('/api/property-intelligence/config', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ...config, enabledSpecialChecks: checks, enabledAgents: agents }),
    })
    const body = await response.json().catch(() => null)
    setSaving(false)
    if (!response.ok) {
      setSaveError(body?.error ?? 'Could not save the configuration')
      return
    }
    onNotice('Engine configuration saved. Every subsequent evaluation uses these settings.')
    void mutate()
    onSaved()
  }

  if (error) return <ErrorNotice message={error.message} onRetry={() => void mutate()} />
  if (isLoading && !data) return <Loading label="Loading the engine configuration" />
  if (!data) return null

  const rows = requirements.data?.rows ?? []
  const byStatus = rows.reduce<Record<string, number>>((accumulator, row) => {
    const key = row.status ?? 'Pending'
    accumulator[key] = (accumulator[key] ?? 0) + 1
    return accumulator
  }, {})
  const taxonomyTypes = DOCUMENT_TAXONOMY.reduce((total, group) => total + group.types.length, 0)
  const riskySwitches = BOOLEAN_KEYS.filter((key) => BOOLEAN_WARNINGS.has(key) && config[key] === true)

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <Metric label="Engine settings" value={Object.keys(ENGINE_CONFIG_DEFAULTS).length} detail={data.updatedAt ? `Updated ${String(data.updatedAt).slice(0, 10)}` : 'Using defaults'} icon={SlidersHorizontal} />
        <Metric label="Document types" value={taxonomyTypes} detail={`${DOCUMENT_TAXONOMY.length} categories`} icon={FileStack} />
        <Metric label="Special checks" value={`${checks.length}/${data.specialChecks.length}`} detail="Enabled for evaluation" icon={ShieldCheck} />
        <Metric label="Traceability rows" value={requirements.data?.total ?? 0} detail="Requirement to evidence" icon={Layers} />
      </div>

      {riskySwitches.length > 0 && (
        <div className="rounded-xl border border-rose-200 bg-rose-50/60 p-4">
          <p className="text-xs font-bold text-rose-900">{riskySwitches.length} conclusive-proof switch{riskySwitches.length === 1 ? '' : 'es'} turned on</p>
          <p className="mt-1 text-[11px] leading-5 text-rose-800">
            {riskySwitches.map((key) => BOOLEAN_LABELS[key]).join('; ')}. With this on, the engine stops demanding corroborating evidence and every downstream conclusion — title search, risk assessment and due diligence report — inherits the weaker standard.
          </p>
        </div>
      )}

      <Card>
        <CardHeader
          title="Engine settings"
          subtitle={`Panel · ${panel}. These values drive the reconciliation tolerance, the title and EC lookback, and what the engine is allowed to treat as proof.`}
          icon={SlidersHorizontal}
          action={
            <>
              {data.updatedBy && <Badge tone="neutral">Last saved by {data.updatedBy}</Badge>}
              <Button variant="primary" onClick={() => void save()} disabled={saving}><Save className="size-3.5" />{saving ? 'Saving…' : 'Save configuration'}</Button>
            </>
          }
        />
        {saveError && <div className="px-5 pb-4"><ErrorNotice message={saveError} /></div>}

        <div className="grid gap-5 p-5 lg:grid-cols-2">
          <fieldset>
            <legend className="mb-3 text-[10px] font-bold uppercase tracking-[0.16em] text-primary">Thresholds and lookback</legend>
            <div className="grid gap-4 sm:grid-cols-2">
              {NUMBER_KEYS.map((key) => (
                <Field key={key} label={titleCase(key)} hint={key === 'extentTolerancePercent' ? 'Variance above this fails reconciliation' : 'How far back the engine searches'}>
                  <input
                    type="number"
                    step="any"
                    value={String(config[key] ?? '')}
                    onChange={(event) => setConfig((previous) => ({ ...previous, [key]: event.target.value === '' ? '' : Number(event.target.value) }))}
                    className={inputClass}
                    aria-label={titleCase(key)}
                  />
                </Field>
              ))}
              {TEXT_KEYS.map((key) => (
                <Field key={key} label={titleCase(key)}>
                  <input value={String(config[key] ?? '')} onChange={(event) => setConfig((previous) => ({ ...previous, [key]: event.target.value }))} className={inputClass} aria-label={titleCase(key)} />
                </Field>
              ))}
            </div>
          </fieldset>

          <fieldset>
            <legend className="mb-3 text-[10px] font-bold uppercase tracking-[0.16em] text-primary">Engine behaviour</legend>
            <ul className="space-y-2">
              {BOOLEAN_KEYS.map((key) => {
                const risky = BOOLEAN_WARNINGS.has(key)
                return (
                  <li key={key}>
                    <label className={`flex cursor-pointer items-start gap-3 rounded-lg border p-3 transition ${config[key] ? (risky ? 'border-rose-200 bg-rose-50/50' : 'border-cyan-200 bg-cyan-50/50') : 'border-slate-200 bg-white hover:bg-slate-50'}`}>
                      <input
                        type="checkbox"
                        checked={config[key] === true}
                        onChange={(event) => setConfig((previous) => ({ ...previous, [key]: event.target.checked }))}
                        className="mt-0.5 size-4 shrink-0 accent-[#08aac8]"
                      />
                      <span className="min-w-0">
                        <span className="block text-[11.5px] font-semibold text-[#173a5b]">{BOOLEAN_LABELS[key] ?? titleCase(key)}</span>
                        <span className="mt-0.5 block text-[10px] leading-4 text-slate-500">
                          {risky
                            ? 'Off by default. A single record is never conclusive proof on its own.'
                            : `Default: ${String(ENGINE_CONFIG_DEFAULTS[key as keyof typeof ENGINE_CONFIG_DEFAULTS])}`}
                        </span>
                      </span>
                    </label>
                  </li>
                )
              })}
            </ul>
          </fieldset>
        </div>

        <div className="grid gap-5 border-t border-slate-100 p-5 lg:grid-cols-2">
          <div>
            <p className="mb-3 text-[10px] font-bold uppercase tracking-[0.16em] text-slate-400">Special checks ({checks.length}/{data.specialChecks.length} enabled)</p>
            <ul className="grid max-h-[300px] gap-1.5 overflow-y-auto sm:grid-cols-2">
              {data.specialChecks.map((check) => (
                <li key={check.key}>
                  <label className="flex cursor-pointer items-start gap-2 rounded-lg border border-slate-200 bg-white p-2.5 transition hover:bg-slate-50">
                    <input
                      type="checkbox"
                      checked={checks.includes(check.key)}
                      onChange={(event) => setChecks((previous) => event.target.checked ? [...previous, check.key] : previous.filter((key) => key !== check.key))}
                      className="mt-0.5 size-3.5 shrink-0 accent-[#08aac8]"
                    />
                    <span className="min-w-0">
                      <span className="block text-[11px] font-semibold text-[#173a5b]">{check.label}</span>
                      <span className="mt-0.5 block text-[10px] leading-4 text-slate-500">{check.detail}</span>
                    </span>
                  </label>
                </li>
              ))}
            </ul>
          </div>
          <div>
            <p className="mb-3 text-[10px] font-bold uppercase tracking-[0.16em] text-slate-400">AI agents ({agents.length}/{data.agents.length} enabled)</p>
            <ul className="grid max-h-[300px] gap-1.5 overflow-y-auto sm:grid-cols-2">
              {data.agents.map((agent) => (
                <li key={agent.key}>
                  <label className="flex cursor-pointer items-start gap-2 rounded-lg border border-slate-200 bg-white p-2.5 transition hover:bg-slate-50">
                    <input
                      type="checkbox"
                      checked={agents.includes(agent.key)}
                      onChange={(event) => setAgents((previous) => event.target.checked ? [...previous, agent.key] : previous.filter((key) => key !== agent.key))}
                      className="mt-0.5 size-3.5 shrink-0 accent-[#08aac8]"
                    />
                    <span className="min-w-0">
                      <span className="block text-[11px] font-semibold text-[#173a5b]">{agent.name}</span>
                      <span className="mt-0.5 block text-[10px] leading-4 text-slate-500">{agent.responsibility}</span>
                    </span>
                  </label>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </Card>

      <div className="grid gap-5 xl:grid-cols-2">
        <Card>
          <CardHeader title="Jurisdiction hierarchy" subtitle="The six levels a regulation is scoped to, from central law down to the property itself" icon={Network} action={<Badge tone="info">{JURISDICTION_LEVELS.length} levels</Badge>} />
          <ol className="p-5">
            {JURISDICTION_LEVELS.map((level, index) => (
              <li key={level} className="flex items-center gap-3 pb-3 last:pb-0" style={{ paddingLeft: `${index * 16}px` }}>
                <span className="flex size-6 shrink-0 items-center justify-center rounded-md bg-[#08233f] text-[10px] font-bold text-cyan-300">{index + 1}</span>
                <span className="text-xs font-semibold text-[#102d4b]">{level}</span>
                {index < JURISDICTION_LEVELS.length - 1 && <span className="ml-auto text-[10px] text-slate-400">narrows to</span>}
              </li>
            ))}
          </ol>
          <p className="border-t border-slate-100 px-5 py-3 text-[11px] leading-5 text-slate-500">
            Every rule version carries its jurisdiction and effective date, so the engine evaluates a 1998 layout against the regulation that applied in 1998 — not against today&apos;s.
          </p>
        </Card>

        <Card>
          <CardHeader title="Document taxonomy" subtitle={`${DOCUMENT_TAXONOMY.length} categories, ${taxonomyTypes} governed document types`} icon={FileStack} action={<Badge tone="info">{taxonomyTypes} types</Badge>} />
          <div className="space-y-3 p-5">
            {DOCUMENT_TAXONOMY.map((group) => (
              <div key={group.category}>
                <div className="mb-1.5 flex items-center justify-between gap-2">
                  <p className="text-[11px] font-bold text-[#102d4b]">{group.category}. {group.label}</p>
                  <span className="text-[10px] tabular-nums text-slate-400">{group.types.length}</span>
                </div>
                <p className="text-[10.5px] leading-5 text-slate-500">{group.types.slice(0, 8).join(' · ')}{group.types.length > 8 ? ` · +${group.types.length - 8} more` : ''}</p>
              </div>
            ))}
          </div>
        </Card>
      </div>

      <Card>
        <CardHeader
          title="Requirement traceability matrix"
          subtitle="Every requirement from the source documents, traced to its table, endpoint, validation rule and evidence."
          icon={Layers}
          action={<Badge tone={rows.length > 0 ? 'info' : 'muted'}>{requirements.data?.total ?? 0} rows</Badge>}
        />
        {rows.length === 0 ? (
          <Empty
            title="No traceability rows recorded"
            body="Add a requirement per menu, submenu and heading, then record the database table, API endpoint, validation rule, test case and evidence that satisfy it. This is the matrix that proves nothing in the specification was skipped."
            icon={Layers}
          />
        ) : (
          <>
            <div className="grid gap-4 border-b border-slate-100 p-5 md:grid-cols-2">
              <div className="space-y-2.5">
                {Object.entries(byStatus).sort((a, b) => b[1] - a[1]).map(([status, count]) => (
                  <BarRow key={status} label={status} value={count} total={rows.length} tone={status === 'Complete' ? 'success' : status === 'Blocked' ? 'danger' : 'info'} />
                ))}
              </div>
              <div className="space-y-2.5">
                {['Critical', 'High', 'Medium'].map((priority) => {
                  const count = rows.filter((row) => row.priority === priority).length
                  if (count === 0) return null
                  return <BarRow key={priority} label={`${priority} priority`} value={count} total={rows.length} tone={priority === 'Critical' ? 'danger' : priority === 'High' ? 'warning' : 'info'} />
                })}
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[1000px] text-left">
                <thead>
                  <tr className="border-b border-slate-100 text-[10px] uppercase tracking-[0.13em] text-slate-400">
                    <th className="px-5 py-3 font-semibold">Req</th>
                    <th className="px-3 py-3 font-semibold">Menu / submenu</th>
                    <th className="px-3 py-3 font-semibold">Table</th>
                    <th className="px-3 py-3 font-semibold">Endpoint</th>
                    <th className="px-3 py-3 font-semibold">Validation</th>
                    <th className="px-3 py-3 font-semibold">Priority</th>
                    <th className="px-5 py-3 font-semibold">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => (
                    <tr key={row.id} className="border-b border-slate-50 text-xs text-[#173a5b] last:border-0 hover:bg-slate-50/70">
                      <td className="px-5 py-3 font-semibold">{row.requirement_id || row.id.slice(0, 8)}</td>
                      <td className="px-3 py-3 text-slate-600">
                        <span className="block max-w-[220px] truncate">{row.main_menu || '—'}</span>
                        <span className="mt-0.5 block max-w-[220px] truncate text-[10px] text-slate-400">{row.submenu || ''}{row.heading ? ` · ${row.heading}` : ''}</span>
                      </td>
                      <td className="px-3 py-3"><code className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] text-slate-600">{row.database_table || '—'}</code></td>
                      <td className="px-3 py-3"><code className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] text-slate-600">{row.api_endpoint || '—'}</code></td>
                      <td className="px-3 py-3 text-slate-600"><span className="block max-w-[200px] truncate" title={row.validation_rule ?? ''}>{row.validation_rule || '—'}</span></td>
                      <td className="px-3 py-3"><Badge tone={row.priority === 'Critical' ? 'danger' : row.priority === 'High' ? 'warning' : 'neutral'}>{row.priority ?? '—'}</Badge></td>
                      <td className="px-5 py-3">
                        <Badge tone={row.status === 'Complete' ? 'success' : row.status === 'Blocked' ? 'danger' : 'info'}>{row.status ?? 'Pending'}</Badge>
                        {row.blocked_reason && <span className="mt-1 block max-w-[180px] truncate text-[10px] text-rose-600" title={row.blocked_reason}>{row.blocked_reason}</span>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </Card>

      <div className="grid gap-5 xl:grid-cols-2">
        <Card>
          <CardHeader title="Data sources" subtitle="The official portals each government record is verified against" icon={Database} action={<Badge tone="info">{GOVERNMENT_SOURCES.length} sources</Badge>} />
          <ul className="divide-y divide-slate-50">
            {GOVERNMENT_SOURCES.map((source) => (
              <li key={source.key} className="px-5 py-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-[#102d4b]">{source.name}</p>
                    <p className="mt-0.5 text-[11px] leading-4 text-slate-500">{source.records}</p>
                  </div>
                  <a href={source.url} target="_blank" rel="noopener noreferrer" className="shrink-0 rounded-lg border border-slate-200 px-2.5 py-1 text-[10px] font-semibold text-slate-600 transition hover:border-cyan-200 hover:text-primary">Open portal</a>
                </div>
              </li>
            ))}
          </ul>
          <p className="border-t border-slate-100 px-5 py-3 text-[11px] leading-5 text-slate-500">
            Verification is recorded by the user against these portals. The engine never fetches from them directly, so a result always carries the reference number, date and verifier who obtained it.
          </p>
        </Card>

        <Card>
          <CardHeader title="Access, roles and architecture rules" subtitle="The non-negotiable constraints this module is built on" icon={ShieldCheck} action={<Badge tone="info">{ARCHITECTURE_RULES.length} rules</Badge>} />
          <ul className="divide-y divide-slate-50">
            {ARCHITECTURE_RULES.map((rule) => (
              <li key={rule} className="flex items-start gap-2.5 px-5 py-3">
                <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-cyan-500" />
                <p className="text-[11.5px] leading-5 text-slate-600">{rule}</p>
              </li>
            ))}
          </ul>
          <div className="border-t border-slate-100 px-5 py-4">
            <p className="mb-2 text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">Role separation in the approval workflow</p>
            <ul className="space-y-1.5">
              {[
                ['Document Verification Officer', 'Validates documents against originals and official sources. Cannot issue a legal opinion.'],
                ['Property Legal Analyst', 'Reviews title, discrepancies and legal provisions. Cannot sign the final report.'],
                ['Advocate / Legal Professional', 'Records the professional opinion and its limitations. The only role that can turn a preliminary assessment into an opinion.'],
                ['Authorised Reviewer', 'Signs off and issues. The report stays marked as AI preliminary until then.'],
              ].map(([role, detail]) => (
                <li key={role} className="text-[11px] leading-4 text-slate-600">
                  <strong className="font-semibold text-[#173a5b]">{role}</strong> — {detail}
                </li>
              ))}
            </ul>
          </div>
        </Card>
      </div>
    </div>
  )
}
