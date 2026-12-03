'use client'

import { useCallback, useMemo, useState } from 'react'
import useSWR from 'swr'
import {
  AlertTriangle, Building2, ChevronLeft, ChevronRight, Inbox, Mail, Paperclip,
  RefreshCw, Search, ShieldAlert, Star, UsersRound, X,
} from 'lucide-react'
import { MessageDetail } from './message-detail'
import {
  Badge, Button, Card, Empty, ErrorNotice, Loading, ViewHeader, inputClass, priorityTone, statusTone, titleCase,
} from './primitives'
import { apiFetch, apiSend, buildQuery, formatRelative, type EmailMessage } from './types'

type InboxResponse = {
  messages: EmailMessage[]
  total: number
  limit: number
  offset: number
  role: string
  categoryScope: string[] | '*'
}

type Vocabulary = { folders: string[]; categories: string[]; departments: string[]; priorities: string[] }

const PAGE_SIZE = 40

/**
 * Unified inbox. One list component serves the "Unified inbox", "Important" and
 * "Department view" nav entries — they differ only in the query they send, which
 * keeps the filtering logic in one place instead of three near-duplicate screens.
 */
export function InboxView({ view, onNotice }: { view: string; onNotice: (message: string) => void }) {
  const [filters, setFilters] = useState({
    folder: '', category: '', department: '', priority: '', securityStatus: '', q: '',
  })
  const [unreadOnly, setUnreadOnly] = useState(false)
  const [offset, setOffset] = useState(0)
  const [openId, setOpenId] = useState<string | null>(null)

  const { data: vocabulary } = useSWR<{ vocabulary: Vocabulary }>('/api/email-intelligence/settings', apiFetch)

  const query = useMemo(() => {
    const params: Record<string, string | number | boolean> = { limit: PAGE_SIZE, offset }
    if (view === 'Important') params.starredOnly = true
    if (view === 'Department view' && filters.department) params.department = filters.department
    else if (filters.department) params.department = filters.department
    if (view !== 'Department view' && filters.folder) params.folder = filters.folder
    if (filters.category) params.category = filters.category
    if (filters.priority) params.priority = filters.priority
    if (filters.securityStatus) params.securityStatus = filters.securityStatus
    if (filters.q) params.q = filters.q
    if (unreadOnly) params.unreadOnly = true
    return buildQuery(params)
  }, [view, filters, unreadOnly, offset])

  const { data, error, isLoading, isValidating, mutate } = useSWR<InboxResponse>(
    `/api/email-intelligence/messages${query}`, apiFetch, { keepPreviousData: true },
  )

  const messages = data?.messages ?? []
  const total = data?.total ?? 0
  const unread = messages.filter((message) => !message.isRead).length
  const risky = messages.filter((message) => ['suspicious', 'quarantined', 'high_risk'].includes(message.securityStatus)).length

  const updateFilter = useCallback((key: keyof typeof filters, value: string) => {
    setOffset(0)
    setFilters((current) => ({ ...current, [key]: value }))
  }, [])

  async function toggleStar(message: EmailMessage) {
    const result = await apiSend(`/api/email-intelligence/messages/${message.id}`, 'PATCH', { isStarred: !message.isStarred })
    if (!result.ok) { onNotice(result.error ?? 'Unable to update this email.'); return }
    await mutate()
  }

  const heading = view === 'Important' ? 'Important' : view === 'Department view' ? 'Department view' : 'Unified inbox'
  const description = view === 'Important'
    ? 'Every starred email across all connected mailboxes, regardless of company or department.'
    : view === 'Department view'
      ? 'Mail grouped by the department that owns it, so each team sees only its own correspondence.'
      : 'All connected mailboxes in one governed list, classified by company, department, category and risk.'

  return (
    <div className="mx-auto max-w-[1440px] px-4 py-6 sm:px-7 lg:px-9">
      <ViewHeader eyebrow="V-INTEL MAIL · EMAIL INTELLIGENCE 360" title={heading} description={description}>
        <Button onClick={() => void mutate()} disabled={isValidating}>
          <RefreshCw className={isValidating ? 'size-3.5 animate-spin' : 'size-3.5'} />Refresh
        </Button>
      </ViewHeader>

      {data && (
        <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Stat label="Matching emails" value={total} icon={Inbox} />
          <Stat label="Unread on page" value={unread} icon={Mail} />
          <Stat label="Security review" value={risky} icon={ShieldAlert} tone={risky > 0 ? 'danger' : 'neutral'} />
          <Stat label="Access scope" value={data.categoryScope === '*' ? 'All categories' : `${data.categoryScope.length} categories`} icon={UsersRound} detail={data.role} />
        </div>
      )}

      <Card className="mb-5">
        <div className="flex flex-wrap items-end gap-3 p-4">
          <label className="flex min-w-[220px] flex-1 flex-col gap-1.5">
            <span className="text-[11px] font-semibold text-slate-600">Search</span>
            <span className="relative flex items-center">
              <Search className="pointer-events-none absolute left-3 size-3.5 text-slate-400" />
              <input
                value={filters.q}
                onChange={(event) => updateFilter('q', event.target.value)}
                placeholder="Sender, subject or preview"
                aria-label="Search emails"
                className={`${inputClass} w-full pl-9`}
              />
              {filters.q && (
                <button onClick={() => updateFilter('q', '')} aria-label="Clear search" className="absolute right-2.5 rounded p-1 text-slate-400 hover:text-slate-600">
                  <X className="size-3" />
                </button>
              )}
            </span>
          </label>

          {view !== 'Department view' && (
            <FilterSelect label="Folder" value={filters.folder} onChange={(value) => updateFilter('folder', value)} options={vocabulary?.vocabulary.folders ?? []} />
          )}
          <FilterSelect label="Category" value={filters.category} onChange={(value) => updateFilter('category', value)} options={vocabulary?.vocabulary.categories ?? []} />
          <FilterSelect label="Department" value={filters.department} onChange={(value) => updateFilter('department', value)} options={vocabulary?.vocabulary.departments ?? []} />
          <FilterSelect label="Priority" value={filters.priority} onChange={(value) => updateFilter('priority', value)} options={vocabulary?.vocabulary.priorities ?? []} />
          <FilterSelect
            label="Security"
            value={filters.securityStatus}
            onChange={(value) => updateFilter('securityStatus', value)}
            options={['safe', 'suspicious', 'quarantined', 'high_risk']}
          />

          <label className="flex h-10 cursor-pointer items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 text-[11px] font-semibold text-slate-600">
            <input
              type="checkbox"
              checked={unreadOnly}
              onChange={(event) => { setOffset(0); setUnreadOnly(event.target.checked) }}
              className="size-3.5 accent-cyan-600"
            />
            Unread only
          </label>
        </div>
      </Card>

      {error && <ErrorNotice message={error.message} onRetry={() => void mutate()} />}

      <Card>
        {isLoading ? (
          <Loading label="Loading emails" />
        ) : messages.length === 0 ? (
          <Empty
            title="No emails match this view"
            body="Connect a mailbox and run a sync, or import an .eml export, to populate the workspace. Filters may also be narrowing the list to nothing."
          />
        ) : (
          <>
            <ul className="divide-y divide-slate-100">
              {messages.map((message) => (
                <li key={message.id}>
                  <div className={`group flex cursor-pointer items-start gap-3 px-4 py-3.5 transition hover:bg-slate-50 ${message.isRead ? '' : 'bg-cyan-50/30'}`}>
                    <button
                      onClick={(event) => { event.stopPropagation(); void toggleStar(message) }}
                      aria-label={message.isStarred ? `Unstar ${message.subject}` : `Star ${message.subject}`}
                      className="mt-0.5 shrink-0 rounded p-1 text-slate-300 transition hover:text-amber-400"
                    >
                      <Star className={message.isStarred ? 'size-4 fill-amber-400 text-amber-400' : 'size-4'} />
                    </button>

                    <div className="min-w-0 flex-1" onClick={() => setOpenId(message.id)} role="button" tabIndex={0}
                      onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); setOpenId(message.id) } }}>
                      <div className="flex items-baseline justify-between gap-3">
                        <p className={`truncate text-[13px] ${message.isRead ? 'font-medium text-slate-600' : 'font-bold text-[#102d4b]'}`}>
                          {message.senderName || message.sender}
                        </p>
                        <span className="shrink-0 text-[10px] whitespace-nowrap text-slate-400">{formatRelative(message.receivedAt)}</span>
                      </div>
                      <p className={`mt-0.5 truncate text-xs ${message.isRead ? 'text-slate-500' : 'font-semibold text-[#173a5b]'}`}>
                        {message.subject || '(no subject)'}
                      </p>
                      <p className="mt-0.5 truncate text-[11px] leading-4 text-slate-400">{message.preview}</p>
                      <div className="mt-2 flex flex-wrap items-center gap-1.5">
                        <Badge tone={priorityTone(message.priority)}>{message.priority}</Badge>
                        <Badge tone="info">{message.category}</Badge>
                        <Badge>{message.department}</Badge>
                        {message.companyName && <Badge tone="muted"><Building2 className="size-2.5" />{message.companyName}</Badge>}
                        {message.hasAttachments && <Badge tone="muted"><Paperclip className="size-2.5" />{message.attachmentCount}</Badge>}
                        {message.needsReview && <Badge tone="warning"><AlertTriangle className="size-2.5" />Review</Badge>}
                        {message.legalHold && <Badge tone="warning">Hold</Badge>}
                        {message.securityStatus !== 'safe' && (
                          <Badge tone={statusTone(message.securityStatus)}><ShieldAlert className="size-2.5" />{titleCase(message.securityStatus)}</Badge>
                        )}
                      </div>
                    </div>
                  </div>
                </li>
              ))}
            </ul>

            <div className="flex items-center justify-between border-t border-slate-100 px-4 py-3">
              <p className="text-[11px] text-slate-400">
                Showing {offset + 1}–{Math.min(offset + PAGE_SIZE, total)} of {total}
              </p>
              <div className="flex items-center gap-2">
                <Button onClick={() => setOffset(Math.max(0, offset - PAGE_SIZE))} disabled={offset === 0}>
                  <ChevronLeft className="size-3.5" />Previous
                </Button>
                <Button onClick={() => setOffset(offset + PAGE_SIZE)} disabled={offset + PAGE_SIZE >= total}>
                  Next<ChevronRight className="size-3.5" />
                </Button>
              </div>
            </div>
          </>
        )}
      </Card>

      {openId && (
        <MessageDetail
          messageId={openId}
          onClose={() => setOpenId(null)}
          onChanged={() => void mutate()}
          onNotice={onNotice}
        />
      )}
    </div>
  )
}

function Stat({ label, value, icon: Icon, tone = 'neutral', detail }: {
  label: string; value: string | number; icon: typeof Mail; tone?: 'neutral' | 'danger'; detail?: string
}) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4">
      <div className="flex items-center justify-between">
        <span className="text-[11px] font-medium text-slate-500">{label}</span>
        <Icon className={tone === 'danger' ? 'size-4 text-rose-500' : 'size-4 text-slate-400'} />
      </div>
      <div className="mt-2 truncate text-lg font-semibold tracking-tight text-[#102d4b]">{value}</div>
      {detail && <p className="mt-0.5 text-[10px] text-slate-400">{titleCase(detail)}</p>}
    </div>
  )
}

function FilterSelect({ label, value, onChange, options }: {
  label: string; value: string; onChange: (value: string) => void; options: string[]
}) {
  return (
    <label className="flex flex-col gap-1.5">
      <span className="text-[11px] font-semibold text-slate-600">{label}</span>
      <select value={value} onChange={(event) => onChange(event.target.value)} className={`${inputClass} min-w-[130px]`}>
        <option value="">All</option>
        {options.map((option) => <option key={option} value={option}>{titleCase(option)}</option>)}
      </select>
    </label>
  )
}
