'use client'

import { useCallback, useEffect, useState } from 'react'
import { X } from 'lucide-react'
import { AnalyticsView } from './analytics-view'
import { AssistantView } from './assistant-view'
import { AutomationView } from './automation-view'
import { CompanyView } from './company-view'
import { GovernanceView } from './governance-view'
import { InboxView } from './inbox-view'
import { MailboxesView } from './mailboxes-view'
import { OverviewView } from './overview-view'
import { SearchView } from './search-view'
import { SecurityView } from './security-view'

/**
 * Every nav label the command center already declares for V-INTEL MAIL, mapped to
 * exactly one view. The list is exported so the shell and the router in
 * `netfix-command-center` cannot drift apart.
 */
export const EMAIL_INTELLIGENCE_VIEWS = [
  'V-INTEL MAIL',
  'Unified inbox',
  'Mailboxes',
  'Important',
  'Company intelligence',
  'Department view',
  'AI assistant',
  'Search & discovery',
  'Security & DLP',
  'Automation',
  'Analytics',
  'Mail settings',
] as const

export type EmailIntelligenceView = (typeof EMAIL_INTELLIGENCE_VIEWS)[number]

export function isEmailIntelligenceView(label: string): label is EmailIntelligenceView {
  return (EMAIL_INTELLIGENCE_VIEWS as readonly string[]).includes(label)
}

/**
 * Email Intelligence 360 workspace.
 *
 * This replaces the earlier single-file V-INTEL MAIL screen. The nav labels are
 * unchanged, so existing links and the sidebar keep working, but each label now
 * resolves to a purpose-built view backed by the `/api/email-intelligence/*`
 * routes instead of one component re-filtering a single payload.
 */
export function EmailIntelligenceWorkspace({ view, onNavigate }: {
  view: string
  onNavigate: (view: string) => void
}) {
  const [notice, setNotice] = useState('')

  // Notices are transient feedback, not a log; clear them so a stale message
  // never sits over an unrelated action.
  useEffect(() => {
    if (!notice) return
    const timer = window.setTimeout(() => setNotice(''), 6000)
    return () => window.clearTimeout(timer)
  }, [notice])

  const notify = useCallback((message: string) => setNotice(message), [])
  const resolved = isEmailIntelligenceView(view) ? view : 'V-INTEL MAIL'

  return (
    <>
      {resolved === 'V-INTEL MAIL' && <OverviewView onNavigate={onNavigate} onNotice={notify} />}
      {resolved === 'Unified inbox' && <InboxView view="Unified inbox" onNotice={notify} />}
      {resolved === 'Important' && <InboxView view="Important" onNotice={notify} />}
      {resolved === 'Department view' && <InboxView view="Department view" onNotice={notify} />}
      {resolved === 'Mailboxes' && <MailboxesView onNotice={notify} />}
      {resolved === 'Company intelligence' && <CompanyView />}
      {resolved === 'AI assistant' && <AssistantView onNotice={notify} />}
      {resolved === 'Search & discovery' && <SearchView onNotice={notify} />}
      {resolved === 'Security & DLP' && <SecurityView onNotice={notify} />}
      {resolved === 'Automation' && <AutomationView onNotice={notify} />}
      {resolved === 'Analytics' && <AnalyticsView />}
      {resolved === 'Mail settings' && <GovernanceView onNotice={notify} />}

      {notice && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-5 left-1/2 z-[60] flex max-w-[min(560px,calc(100vw-2rem))] -translate-x-1/2 items-center gap-3 rounded-lg border border-slate-200 bg-white px-4 py-3 text-xs font-medium text-[#173a5b] shadow-lg"
        >
          <span className="min-w-0">{notice}</span>
          <button onClick={() => setNotice('')} aria-label="Dismiss notification" className="shrink-0 rounded p-1 text-slate-400 transition hover:bg-slate-100 hover:text-slate-600">
            <X className="size-3.5" />
          </button>
        </div>
      )}
    </>
  )
}
