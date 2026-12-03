'use client'

import { useState, type FormEvent } from 'react'
import useSWR from 'swr'
import {
  Bell, CheckCircle2, Clock, LoaderCircle, Plus, RefreshCw, RotateCcw, Trash2,
  Wand2, X, Zap,
} from 'lucide-react'
import { MessageDetail } from './message-detail'
import { N8nPanel } from './n8n-panel'
import {
  Badge, Button, Card, CardHeader, Empty, ErrorNotice, Field, Loading, Metric, ViewHeader,
  inputClass, priorityTone, statusTone, titleCase,
} from './primitives'
import {
  apiFetch, apiSend, buildQuery, formatDateTime, formatRelative,
  type ActionItem, type AutomationRule, type Notification,
} from './types'

type RulesResponse = {
  rules: AutomationRule[]
  canConfigure: boolean
  vocabulary: {
    ruleTypes: string[]; matchFields: string[]; matchOperators: string[]
    departments: string[]; categories: string[]; priorities: string[]; actionTokens: string[]
  }
}

type TasksResponse = {
  tasks: ActionItem[]
  stats: { total: number; open: number; inProgress: number; completed: number; overdue: number; dueSoon: number }
  byDepartment: { department: string; count: number }[]
  statuses: string[]
}

type NotificationsResponse = {
  notifications: Notification[]
  stats: { total: number; unread: number; pending: number; delivered: number; failed: number }
  privileged: boolean
}

const TABS = ['Rules', 'Action items', 'Notifications', 'n8n workflows'] as const
type Tab = (typeof TABS)[number]

/**
 * Automation. Three cooperating surfaces in one screen: the rule engine that
 * classifies and routes mail, the action items it and the AI produce, and the
 * notifications raised from both.
 */
export function AutomationView({ onNotice }: { onNotice: (message: string) => void }) {
  const [tab, setTab] = useState<Tab>('Rules')

  return (
    <div className="mx-auto max-w-[1440px] px-4 py-6 sm:px-7 lg:px-9">
      <ViewHeader
        eyebrow="V-INTEL MAIL · AUTOMATION"
        title="Automation"
        description="Deterministic rules run before the AI, so routing, tagging and escalation stay predictable and auditable."
      />

      <nav aria-label="Automation sections" className="mb-5 flex gap-1 overflow-x-auto rounded-xl border border-slate-200 bg-white p-1.5">
        {TABS.map((item) => (
          <button
            key={item}
            type="button"
            onClick={() => setTab(item)}
            aria-current={tab === item ? 'page' : undefined}
            className={`shrink-0 rounded-lg px-3.5 py-2 text-[11px] font-semibold transition ${tab === item ? 'bg-[#08233f] text-white' : 'text-slate-500 hover:bg-slate-50 hover:text-[#102d4b]'}`}
          >
            {item}
          </button>
        ))}
      </nav>

      {tab === 'Rules' && <RulesPanel onNotice={onNotice} />}
      {tab === 'Action items' && <TasksPanel onNotice={onNotice} />}
      {tab === 'Notifications' && <NotificationsPanel onNotice={onNotice} />}
      {tab === 'n8n workflows' && <N8nPanel onNotice={onNotice} />}
    </div>
  )
}

function RulesPanel({ onNotice }: { onNotice: (message: string) => void }) {
  const { data, error, isLoading, mutate } = useSWR<RulesResponse>('/api/email-intelligence/rules', apiFetch)
  const [showEditor, setShowEditor] = useState(false)
  const [busyId, setBusyId] = useState<string | null>(null)

  const rules = data?.rules ?? []
  const canConfigure = data?.canConfigure ?? false
  const vocabulary = data?.vocabulary

  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const payload = {
      name: form.get('name'),
      description: form.get('description'),
      ruleType: form.get('ruleType'),
      matchField: form.get('matchField'),
      matchOperator: form.get('matchOperator'),
      matchValues: String(form.get('matchValues') ?? '').split(',').map((value) => value.trim()).filter(Boolean),
      actions: String(form.get('actions') ?? '').split(',').map((value) => value.trim()).filter(Boolean),
      targetDepartment: form.get('targetDepartment') || undefined,
      targetCategory: form.get('targetCategory') || undefined,
      targetPriority: form.get('targetPriority') || undefined,
      priorityOrder: Number(form.get('priorityOrder')) || 50,
      enabled: form.get('enabled') === 'on',
    }
    const result = await apiSend('/api/email-intelligence/rules', 'POST', payload)
    if (!result.ok) { onNotice(result.error ?? 'Unable to create this rule.'); return }
    setShowEditor(false)
    onNotice('Rule created. It applies to newly ingested mail.')
    await mutate()
  }

  async function seedDefaults() {
    const result = await apiSend<{ seeded: number }>('/api/email-intelligence/rules', 'POST', { seed: true })
    if (!result.ok) { onNotice(result.error ?? 'Unable to seed default rules.'); return }
    onNotice(`${result.data?.seeded ?? 0} default rule(s) created.`)
    await mutate()
  }

  async function toggle(rule: AutomationRule) {
    setBusyId(rule.id)
    const result = await apiSend(`/api/email-intelligence/rules`, 'PATCH', { ruleId: rule.id, enabled: !rule.enabled })
    setBusyId(null)
    if (!result.ok) { onNotice(result.error ?? 'Unable to update this rule.'); return }
    onNotice(rule.enabled ? 'Rule disabled.' : 'Rule enabled.')
    await mutate()
  }

  async function remove(rule: AutomationRule) {
    if (!window.confirm(`Delete the rule "${rule.name}"?`)) return
    setBusyId(rule.id)
    const result = await apiSend('/api/email-intelligence/rules', 'PATCH', { ruleId: rule.id, delete: true })
    setBusyId(null)
    if (!result.ok) { onNotice(result.error ?? 'Unable to delete this rule.'); return }
    onNotice('Rule deleted.')
    await mutate()
  }

  return (
    <>
      {error && <ErrorNotice message={error.message} onRetry={() => void mutate()} />}

      <Card className="mb-5">
        <CardHeader
          title="Automation rules"
          subtitle="Evaluated in priority order; the first matching rule wins for routing actions."
          icon={Wand2}
          action={
            canConfigure ? (
              <>
                <Button onClick={() => void seedDefaults()}><Zap className="size-3.5" />Seed defaults</Button>
                <Button variant="primary" onClick={() => setShowEditor(!showEditor)}><Plus className="size-3.5" />New rule</Button>
              </>
            ) : <Button onClick={() => void mutate()}><RefreshCw className="size-3.5" />Refresh</Button>
          }
        />

        {canConfigure && showEditor && vocabulary && (
          <form onSubmit={create} className="grid gap-4 border-b border-slate-100 bg-cyan-50/30 p-5 md:grid-cols-3">
            <Field label="Rule name" className="md:col-span-2">
              <input name="name" required maxLength={160} placeholder="Route GST notices to Tax" className={inputClass} />
            </Field>
            <Field label="Priority order" hint="1 runs first">
              <input name="priorityOrder" type="number" defaultValue={50} min={1} max={999} className={inputClass} />
            </Field>
            <Field label="Description" className="md:col-span-3">
              <input name="description" maxLength={600} placeholder="What this rule is for" className={inputClass} />
            </Field>
            <Field label="Rule type">
              <select name="ruleType" required className={inputClass}>
                {vocabulary.ruleTypes.map((type) => <option key={type} value={type}>{titleCase(type)}</option>)}
              </select>
            </Field>
            <Field label="Match field">
              <select name="matchField" required className={inputClass}>
                {vocabulary.matchFields.map((field) => <option key={field} value={field}>{titleCase(field)}</option>)}
              </select>
            </Field>
            <Field label="Match operator">
              <select name="matchOperator" defaultValue="contains_any" className={inputClass}>
                {vocabulary.matchOperators.map((operator) => <option key={operator} value={operator}>{titleCase(operator)}</option>)}
              </select>
            </Field>
            <Field label="Match values" hint="Comma-separated" className="md:col-span-2">
              <input name="matchValues" required placeholder="GST, notice, assessment" className={inputClass} />
            </Field>
            <Field label="Actions" hint={vocabulary.actionTokens.join(' · ')}>
              <input name="actions" placeholder="set_department, create_task" className={inputClass} />
            </Field>
            <Field label="Target department">
              <select name="targetDepartment" defaultValue="" className={inputClass}>
                <option value="">None</option>
                {vocabulary.departments.map((department) => <option key={department} value={department}>{department}</option>)}
              </select>
            </Field>
            <Field label="Target category">
              <select name="targetCategory" defaultValue="" className={inputClass}>
                <option value="">None</option>
                {vocabulary.categories.map((category) => <option key={category} value={category}>{category}</option>)}
              </select>
            </Field>
            <Field label="Target priority">
              <select name="targetPriority" defaultValue="" className={inputClass}>
                <option value="">None</option>
                {vocabulary.priorities.map((priority) => <option key={priority} value={priority}>{priority}</option>)}
              </select>
            </Field>
            <label className="flex h-10 cursor-pointer items-center gap-2 self-end text-[11px] font-semibold text-slate-600">
              <input name="enabled" type="checkbox" defaultChecked className="size-3.5 accent-cyan-600" />Enabled
            </label>
            <div className="flex items-center gap-2 md:col-span-3">
              <Button type="submit" variant="primary"><CheckCircle2 className="size-3.5" />Create rule</Button>
              <Button variant="ghost" onClick={() => setShowEditor(false)}><X className="size-3.5" />Cancel</Button>
            </div>
          </form>
        )}

        {isLoading ? (
          <Loading label="Loading rules" />
        ) : rules.length === 0 ? (
          <Empty
            title="No automation rules"
            body={canConfigure ? 'Seed the defaults to get a working baseline, then add rules specific to your mailboxes.' : 'An administrator has not configured any rules yet.'}
            icon={Wand2}
          />
        ) : (
          <ul className="divide-y divide-slate-100">
            {rules.map((rule) => {
              const busy = busyId === rule.id
              return (
                <li key={rule.id} className="p-5">
                  <div className="flex flex-col justify-between gap-3 lg:flex-row lg:items-start">
                    <div className="min-w-0 flex-1">
                      <div className="mb-1.5 flex flex-wrap items-center gap-1.5">
                        <Badge tone={rule.enabled ? 'success' : 'muted'}>{rule.enabled ? 'Enabled' : 'Disabled'}</Badge>
                        <Badge tone="info">{titleCase(rule.ruleType)}</Badge>
                        <Badge tone="muted">Order {rule.priorityOrder}</Badge>
                        <Badge tone="muted">{titleCase(rule.scope)}</Badge>
                      </div>
                      <h3 className="text-sm font-semibold text-[#102d4b]">{rule.name}</h3>
                      {rule.description && <p className="mt-0.5 text-[11px] leading-4 text-slate-500">{rule.description}</p>}
                      <p className="mt-2 text-[11px] text-slate-600">
                        <span className="font-semibold">When</span> {titleCase(rule.matchField)} {titleCase(rule.matchOperator)}{' '}
                        <span className="font-mono text-[10px] text-primary">{rule.matchValues.join(', ')}</span>
                      </p>
                      {rule.actions.length > 0 && (
                        <p className="mt-1 text-[11px] text-slate-600">
                          <span className="font-semibold">Then</span>{' '}
                          <span className="font-mono text-[10px] text-primary">{rule.actions.join(', ')}</span>
                        </p>
                      )}
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {rule.targetDepartment && <Badge>{rule.targetDepartment}</Badge>}
                        {rule.targetCategory && <Badge tone="info">{rule.targetCategory}</Badge>}
                        {rule.targetPriority && <Badge tone={priorityTone(rule.targetPriority)}>{rule.targetPriority}</Badge>}
                      </div>
                      <p className="mt-2 text-[10px] text-slate-400">
                        Matched {rule.matchCount} time(s)
                        {rule.lastTriggeredAt ? ` · last ${formatRelative(rule.lastTriggeredAt)}` : ' · never triggered'}
                      </p>
                    </div>

                    {canConfigure && (
                      <div className="flex shrink-0 items-center gap-2">
                        <Button onClick={() => void toggle(rule)} disabled={busy}>
                          {busy ? <LoaderCircle className="size-3.5 animate-spin" /> : <Zap className="size-3.5" />}
                          {rule.enabled ? 'Disable' : 'Enable'}
                        </Button>
                        <Button variant="danger" onClick={() => void remove(rule)} disabled={busy}>
                          <Trash2 className="size-3.5" />Delete
                        </Button>
                      </div>
                    )}
                  </div>
                </li>
              )
            })}
          </ul>
        )}
      </Card>
    </>
  )
}

function TasksPanel({ onNotice }: { onNotice: (message: string) => void }) {
  const [filter, setFilter] = useState({ status: '', openOnly: false, overdueOnly: false, dueSoon: false })
  const [busyId, setBusyId] = useState<string | null>(null)
  const [openMessageId, setOpenMessageId] = useState<string | null>(null)

  const query = buildQuery({ limit: 150, ...filter })
  const { data, error, isLoading, mutate } = useSWR<TasksResponse>(
    `/api/email-intelligence/tasks${query}`, apiFetch, { keepPreviousData: true },
  )

  const tasks = data?.tasks ?? []
  const stats = data?.stats

  async function update(task: ActionItem, changes: Record<string, unknown>, message: string) {
    setBusyId(task.id)
    const result = await apiSend('/api/email-intelligence/tasks', 'PATCH', { taskId: task.id, ...changes })
    setBusyId(null)
    if (!result.ok) { onNotice(result.error ?? 'Unable to update this action item.'); return }
    onNotice(message)
    await mutate()
  }

  return (
    <>
      {stats && (
        <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Metric label="Action items" value={stats.total} icon={Clock} />
          <Metric label="Open" value={stats.open + stats.inProgress} icon={Clock} tone={stats.open + stats.inProgress > 0 ? 'warning' : 'neutral'} detail={`${stats.open} open · ${stats.inProgress} in progress`} />
          <Metric label="Overdue" value={stats.overdue} icon={Clock} tone={stats.overdue > 0 ? 'danger' : 'neutral'} detail={`${stats.dueSoon} due within 7 days`} />
          <Metric label="Completed" value={stats.completed} icon={CheckCircle2} tone="success" />
        </div>
      )}

      <Card className="mb-5">
        <div className="flex flex-wrap items-end gap-3 p-4">
          <label className="flex flex-col gap-1.5">
            <span className="text-[11px] font-semibold text-slate-600">Status</span>
            <select value={filter.status} onChange={(event) => setFilter((current) => ({ ...current, status: event.target.value }))} className={`${inputClass} min-w-[150px]`}>
              <option value="">All</option>
              {(data?.statuses ?? []).map((status) => <option key={status} value={status}>{titleCase(status)}</option>)}
            </select>
          </label>
          {([['openOnly', 'Open only'], ['overdueOnly', 'Overdue only'], ['dueSoon', 'Due within 7 days']] as const).map(([key, label]) => (
            <label key={key} className="flex h-10 cursor-pointer items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 text-[11px] font-semibold text-slate-600">
              <input type="checkbox" checked={filter[key]} onChange={(event) => setFilter((current) => ({ ...current, [key]: event.target.checked }))} className="size-3.5 accent-cyan-600" />
              {label}
            </label>
          ))}
          <Button onClick={() => void mutate()}><RefreshCw className="size-3.5" />Refresh</Button>
        </div>
      </Card>

      {error && <ErrorNotice message={error.message} onRetry={() => void mutate()} />}

      <Card>
        <CardHeader title="Action items" subtitle="Extracted from mail by the AI and created by automation rules" icon={Clock} />
        {isLoading ? (
          <Loading label="Loading action items" />
        ) : tasks.length === 0 ? (
          <Empty
            title="No action items"
            body="Action items are created when the AI detects a commitment or deadline in an email, or when a rule carries a create_task action."
            icon={Clock}
          />
        ) : (
          <ul className="divide-y divide-slate-100">
            {tasks.map((task) => {
              const busy = busyId === task.id
              const overdue = task.dueAt && ['open', 'in_progress'].includes(task.status) && new Date(task.dueAt) < new Date()
              return (
                <li key={task.id} className="p-5">
                  <div className="flex flex-col justify-between gap-3 lg:flex-row lg:items-start">
                    <div className="min-w-0 flex-1">
                      <div className="mb-1.5 flex flex-wrap items-center gap-1.5">
                        <Badge tone={priorityTone(task.priority)}>{task.priority}</Badge>
                        <Badge tone={statusTone(task.status)}>{titleCase(task.status)}</Badge>
                        <Badge tone="muted">{titleCase(task.origin)}</Badge>
                        <Badge>{task.department}</Badge>
                        {overdue && <Badge tone="danger">Overdue</Badge>}
                      </div>
                      <h3 className="text-sm font-semibold text-[#102d4b]">{task.title}</h3>
                      {task.description && <p className="mt-1 text-[11px] leading-5 text-slate-500">{task.description}</p>}
                      <p className="mt-2 text-[10px] text-slate-400">
                        {task.subject ? `From "${task.subject}"` : 'No source email'}
                        {task.sender ? ` · ${task.sender}` : ''}
                        {task.assignedTo ? ` · assigned to ${task.assignedTo}` : ''}
                        {task.dueAt ? ` · due ${formatDateTime(task.dueAt)}` : ''}
                      </p>
                    </div>

                    <div className="flex shrink-0 flex-wrap items-center gap-2">
                      {task.messageId && (
                        <Button onClick={() => setOpenMessageId(task.messageId)} disabled={busy}>View email</Button>
                      )}
                      {task.status !== 'completed' && (
                        <Button variant="primary" onClick={() => void update(task, { status: 'completed' }, 'Action item completed.')} disabled={busy}>
                          {busy ? <LoaderCircle className="size-3.5 animate-spin" /> : <CheckCircle2 className="size-3.5" />}Complete
                        </Button>
                      )}
                      {task.status === 'completed' && (
                        <Button onClick={() => void update(task, { status: 'open' }, 'Action item reopened.')} disabled={busy}>
                          <RotateCcw className="size-3.5" />Reopen
                        </Button>
                      )}
                      <Button variant="danger" onClick={() => {
                        if (window.confirm(`Delete "${task.title}"?`)) void update(task, { delete: true }, 'Action item deleted.')
                      }} disabled={busy}>
                        <Trash2 className="size-3.5" />
                      </Button>
                    </div>
                  </div>
                </li>
              )
            })}
          </ul>
        )}
      </Card>

      {openMessageId && (
        <MessageDetail
          messageId={openMessageId}
          onClose={() => setOpenMessageId(null)}
          onChanged={() => void mutate()}
          onNotice={onNotice}
        />
      )}
    </>
  )
}

function NotificationsPanel({ onNotice }: { onNotice: (message: string) => void }) {
  const [unreadOnly, setUnreadOnly] = useState(false)
  const [showAll, setShowAll] = useState(false)
  const [busyId, setBusyId] = useState<string | null>(null)

  const query = buildQuery({ limit: 100, unreadOnly, all: showAll })
  const { data, error, isLoading, mutate } = useSWR<NotificationsResponse>(
    `/api/email-intelligence/notifications${query}`, apiFetch, { keepPreviousData: true },
  )

  const notifications = data?.notifications ?? []
  const stats = data?.stats
  const privileged = data?.privileged ?? false

  async function act(notification: Notification, changes: Record<string, unknown>, message: string) {
    setBusyId(notification.id)
    const result = await apiSend('/api/email-intelligence/notifications', 'PATCH', { notificationId: notification.id, ...changes })
    setBusyId(null)
    if (!result.ok) { onNotice(result.error ?? 'Unable to update this notification.'); return }
    onNotice(message)
    await mutate()
  }

  return (
    <>
      {stats && (
        <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Metric label="Notifications" value={stats.total} icon={Bell} />
          <Metric label="Unread" value={stats.unread} icon={Bell} tone={stats.unread > 0 ? 'warning' : 'neutral'} />
          <Metric label="Delivered" value={stats.delivered} icon={CheckCircle2} tone="success" detail={`${stats.pending} pending`} />
          <Metric label="Failed" value={stats.failed} icon={Bell} tone={stats.failed > 0 ? 'danger' : 'neutral'} />
        </div>
      )}

      <Card className="mb-5">
        <div className="flex flex-wrap items-center gap-3 p-4">
          <label className="flex h-10 cursor-pointer items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 text-[11px] font-semibold text-slate-600">
            <input type="checkbox" checked={unreadOnly} onChange={(event) => setUnreadOnly(event.target.checked)} className="size-3.5 accent-cyan-600" />
            Unread only
          </label>
          {privileged && (
            <label className="flex h-10 cursor-pointer items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 text-[11px] font-semibold text-slate-600">
              <input type="checkbox" checked={showAll} onChange={(event) => setShowAll(event.target.checked)} className="size-3.5 accent-cyan-600" />
              Show all recipients
            </label>
          )}
          <Button onClick={() => void mutate()}><RefreshCw className="size-3.5" />Refresh</Button>
        </div>
      </Card>

      {error && <ErrorNotice message={error.message} onRetry={() => void mutate()} />}

      <Card>
        <CardHeader title="Notifications" subtitle="Raised by security findings, P0 mail, deadlines and system events" icon={Bell} />
        {isLoading ? (
          <Loading label="Loading notifications" />
        ) : notifications.length === 0 ? (
          <Empty
            title="No notifications"
            body="Notifications are raised when a rule carries a notify action, a security alert fires, or a P0 email arrives."
            icon={Bell}
          />
        ) : (
          <ul className="divide-y divide-slate-100">
            {notifications.map((notification) => {
              const busy = busyId === notification.id
              return (
                <li key={notification.id} className={`p-5 ${notification.readAt ? '' : 'bg-cyan-50/30'}`}>
                  <div className="flex flex-col justify-between gap-3 lg:flex-row lg:items-start">
                    <div className="min-w-0 flex-1">
                      <div className="mb-1.5 flex flex-wrap items-center gap-1.5">
                        <Badge tone={priorityTone(notification.priority)}>{notification.priority}</Badge>
                        <Badge tone="info">{titleCase(notification.type)}</Badge>
                        <Badge tone={statusTone(notification.deliveryStatus)}>{titleCase(notification.deliveryStatus)}</Badge>
                        {notification.roleTarget && <Badge tone="muted">To: {titleCase(notification.roleTarget)}</Badge>}
                        {!notification.readAt && <Badge tone="warning">Unread</Badge>}
                        {notification.acknowledgedAt && <Badge tone="success">Acknowledged</Badge>}
                      </div>
                      <h3 className="text-sm font-semibold text-[#102d4b]">{notification.title}</h3>
                      <p className="mt-1 text-xs leading-5 text-slate-600">{notification.body}</p>
                      <p className="mt-2 text-[10px] text-slate-400">
                        {formatDateTime(notification.createdAt)}
                        {notification.channels?.length ? ` · channels: ${notification.channels.join(', ')}` : ''}
                        {notification.retryCount > 0 ? ` · retried ${notification.retryCount} time(s)` : ''}
                        {notification.subject ? ` · re: ${notification.subject}` : ''}
                      </p>
                      {notification.lastError && (
                        <p className="mt-1.5 rounded-lg bg-rose-50 px-3 py-2 text-[11px] leading-4 text-rose-700">{notification.lastError}</p>
                      )}
                    </div>

                    <div className="flex shrink-0 flex-wrap items-center gap-2">
                      {!notification.readAt && (
                        <Button onClick={() => void act(notification, { read: true }, 'Marked as read.')} disabled={busy}>Mark read</Button>
                      )}
                      {!notification.acknowledgedAt && (
                        <Button variant="primary" onClick={() => void act(notification, { acknowledge: true }, 'Notification acknowledged.')} disabled={busy}>
                          {busy ? <LoaderCircle className="size-3.5 animate-spin" /> : <CheckCircle2 className="size-3.5" />}Acknowledge
                        </Button>
                      )}
                      {notification.deliveryStatus === 'failed' && (
                        <Button onClick={() => void act(notification, { retry: true }, 'Delivery queued for retry.')} disabled={busy}>
                          <RotateCcw className="size-3.5" />Retry
                        </Button>
                      )}
                    </div>
                  </div>
                </li>
              )
            })}
          </ul>
        )}
      </Card>
    </>
  )
}
