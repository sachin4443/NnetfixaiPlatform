'use client'

import { useMemo, useState } from 'react'
import { ArrowUpRight, LayoutGrid, Search, type LucideIcon } from 'lucide-react'

export type NavItem = { label: string; icon: LucideIcon; badge?: string }
export type NavGroup = { label: string; items: NavItem[] }

/**
 * Plain-language purpose of each module, so the home page is a directory the
 * user can scan rather than a wall of identical labels.
 */
const MODULE_DESCRIPTIONS: Record<string, string> = {
  Home: 'Every module in the workspace, grouped and searchable.',
  'Executive dashboard': 'Group-wide exposure, deadlines and the daily AI brief.',
  'AI chief of staff': 'Ask questions across matters, evidence and deadlines.',
  'Alerts & deadlines': 'Every statutory and internal due date in one queue.',
  'Decision intelligence': 'Compare options with risk, cost and confidence.',
  'Case management': 'Matters from intake to strategy, review and audit.',
  'Advocate workspace': 'Hearings, arguments and counsel instructions.',
  'Client portal': 'What each client can see and approve.',
  'Legal research': 'Verified statutes and judgments with citations.',
  'Drafting studio': 'Citation-ready replies, appeals and notices.',
  'GST intelligence': 'Notices, returns and ITC mismatches by date.',
  'Income tax intelligence': 'Assessments, reassessments and appeals.',
  'Financial intelligence': 'Ledgers, invoices and financial exposure.',
  'Document intelligence': 'Ingest, classify and link every document.',
  'OCR & extraction': 'Turn scans into structured, searchable fields.',
  'Evidence matrix': 'Map each claim to its supporting evidence.',
  'Contradiction analysis': 'Find conflicts between documents and statements.',
  'Chronology': 'Build the timeline of a matter automatically.',
  'Limitation & deadlines': 'Limitation periods and filing windows.',
  'RAG knowledge base': 'Private indexed corpus used for grounded answers.',
  'Adversarial AI': 'Stress-test a position from opposing counsel.',
  'Risk intelligence': 'Legal, procedural and financial risk scoring.',
  'Legal knowledge graph': 'Relationships between entities, laws and matters.',
  'Citation verification': 'Check every citation against its source.',
  'Organisation master': 'Companies, directors, licences and compliance.',
  'Organisation report': 'Governed reports generated from the master.',
  'Company groups': 'Groups of companies, Excel upload and moves.',
  'Vendor directory': 'Vendors, contracts and outstanding balances.',
  'V-INTEL MAIL': 'Email intelligence home: inbox health and AI activity.',
  'Unified inbox': 'All connected mailboxes in one prioritised inbox.',
  'Mailboxes': 'Connect Gmail or another mailbox and run a sync.',
  'Important': 'Mail the AI marked as needing your attention.',
  'Company intelligence': 'Mail grouped by the company it concerns.',
  'Department view': 'Mail routed to each department.',
  'AI assistant': 'Ask questions about your mail and draft replies.',
  'Search & discovery': 'Semantic search across every message and attachment.',
  'Security & DLP': 'Threats, quarantine and data-leak findings.',
  'Automation': 'Rules, escalations and n8n workflows.',
  'Analytics': 'Volume, response time and AI accuracy trends.',
  'Mail settings': 'Mailbox settings, Gmail settings, backups and audit trail.',
  'Integrations & data sources': 'Connected systems feeding the workspace.',
  'User rights': 'Roles, permissions and access grants.',
  'Security & audit': 'Sign-ins, changes and the tamper-evident log.',
  'AI models': 'Models, prompts and confidence thresholds.',
  'Settings': 'Workspace preferences and configuration.',
}

/**
 * Home page: every module in the workspace, grouped exactly as the sidebar
 * groups them, with a filter so a long directory stays usable.
 */
export function HomeView({ groups, firstName, onNavigate }: {
  groups: NavGroup[]
  firstName: string
  onNavigate: (label: string) => void
}) {
  const [filter, setFilter] = useState('')
  const total = groups.reduce((count, group) => count + group.items.length, 0)

  const visible = useMemo(() => {
    const needle = filter.trim().toLowerCase()
    if (!needle) return groups
    return groups
      .map((group) => ({
        ...group,
        items: group.items.filter((item) =>
          `${item.label} ${group.label} ${MODULE_DESCRIPTIONS[item.label] ?? ''}`.toLowerCase().includes(needle)),
      }))
      .filter((group) => group.items.length > 0)
  }, [filter, groups])

  return (
    <div className="mx-auto max-w-[1500px] px-4 py-7 sm:px-7 lg:px-9">
      <div className="mb-6 flex flex-col justify-between gap-4 lg:flex-row lg:items-end">
        <div>
          <div className="mb-2 flex items-center gap-2 text-[10px] font-bold uppercase tracking-[0.18em] text-primary">
            <span className="size-1.5 rounded-full bg-cyan-500" />Home · all modules
          </div>
          <h1 className="text-[28px] font-semibold tracking-[-0.04em] text-[#102d4b] text-balance sm:text-[32px]">
            Welcome back, {firstName}<span className="text-cyan-500">.</span>
          </h1>
          <p className="mt-1 max-w-2xl text-[13px] leading-6 text-slate-500">
            {total} modules across {groups.length} areas of the MARG intelligence workspace. Open any one to go straight to it.
          </p>
        </div>
        <div className="relative w-full max-w-[340px]">
          <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" aria-hidden="true" />
          <input
            value={filter}
            onChange={(event) => setFilter(event.target.value)}
            placeholder="Filter modules"
            aria-label="Filter modules"
            className="h-10 w-full rounded-xl border border-slate-200 bg-[#f8fbfd] pl-9 pr-3 text-xs text-[#102d4b] outline-none transition placeholder:text-slate-400 focus:border-cyan-400 focus:ring-4 focus:ring-cyan-500/10"
          />
        </div>
      </div>

      {visible.length === 0 && (
        <div className="flex flex-col items-center rounded-2xl border border-dashed border-slate-200 bg-white px-6 py-14 text-center">
          <span className="flex size-10 items-center justify-center rounded-xl bg-slate-100 text-slate-400"><LayoutGrid className="size-5" /></span>
          <h2 className="mt-3 text-sm font-semibold text-[#102d4b]">No module matches &quot;{filter}&quot;</h2>
          <p className="mt-1 text-xs text-slate-500">Clear the filter to see all {total} modules.</p>
          <button onClick={() => setFilter('')} className="mt-4 rounded-lg border border-slate-200 px-3 py-2 text-[11px] font-semibold text-slate-600 hover:bg-slate-50">Show all modules</button>
        </div>
      )}

      <div className="flex flex-col gap-7">
        {visible.map((group) => (
          <section key={group.label} aria-labelledby={`group-${group.label}`}>
            <div className="mb-3 flex items-baseline justify-between gap-3">
              <h2 id={`group-${group.label}`} className="text-[11px] font-bold uppercase tracking-[0.18em] text-slate-400">{group.label}</h2>
              <span className="text-[10px] font-medium text-slate-300">{group.items.length} modules</span>
            </div>
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
              {group.items.map((item) => {
                const Icon = item.icon
                return (
                  <button
                    key={item.label}
                    onClick={() => onNavigate(item.label)}
                    className="group flex items-start gap-3 rounded-xl border border-slate-200 bg-white p-4 text-left transition hover:border-cyan-300 hover:shadow-[0_6px_18px_rgba(15,35,60,0.06)]"
                  >
                    <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-cyan-50 text-primary">
                      <Icon className="size-4" aria-hidden="true" />
                    </span>
                    <span className="flex min-w-0 flex-1 flex-col gap-1">
                      <span className="flex items-center gap-2">
                        <span className="truncate text-xs font-semibold text-[#102d4b]">{item.label}</span>
                        {item.badge && (
                          <span className={`shrink-0 rounded-md px-1.5 py-0.5 text-[9px] font-bold ${item.badge === 'AI' || item.badge === 'NEW' || item.badge === 'Private' ? 'bg-cyan-100 text-cyan-700' : 'bg-slate-100 text-slate-500'}`}>
                            {item.badge}
                          </span>
                        )}
                      </span>
                      <span className="text-[11px] leading-5 text-slate-500">
                        {MODULE_DESCRIPTIONS[item.label] ?? `Operational workspace for ${item.label.toLowerCase()}.`}
                      </span>
                    </span>
                    <ArrowUpRight className="mt-0.5 size-4 shrink-0 text-slate-300 transition group-hover:text-cyan-500" aria-hidden="true" />
                  </button>
                )
              })}
            </div>
          </section>
        ))}
      </div>
    </div>
  )
}
