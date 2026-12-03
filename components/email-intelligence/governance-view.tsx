'use client'

import { useState, type FormEvent } from 'react'
import useSWR from 'swr'
import {
  Archive, BookOpen, Database, Download, FileText, History, LoaderCircle, Lock,
  Paperclip, RefreshCw, RotateCcw, ScrollText, Settings2, ShieldCheck,
} from 'lucide-react'
import {
  Badge, BarRow, Button, Card, CardHeader, Empty, ErrorNotice, Field, Loading, Metric,
  ViewHeader, inputClass, statusTone, titleCase,
} from './primitives'
import {
  apiFetch, apiSend, buildQuery, formatBytes, formatDateTime, formatRelative,
  type AttachmentRow, type AuditEntry, type BackupJob,
} from './types'
import { GmailSettingsPanel } from './gmail-settings-panel'
import { MailboxSettingsPanel } from './mailbox-settings-panel'

type Settings = Record<string, unknown> & {
  aiEnabled: boolean; aiProvider: string; aiModel: string; autoProcess: boolean
  autoClassify: boolean; autoRoute: boolean; autoTag: boolean; autoTask: boolean
  autoArchive: boolean; autoDraft: boolean; autoNotify: boolean
  summarizationEnabled: boolean; extractionEnabled: boolean; sentimentEnabled: boolean
  ragIndexingEnabled: boolean; attachmentAnalysisEnabled: boolean; confidenceThreshold: number
  notificationChannels: string[]; digestMode: string; escalationEnabled: boolean
  threatScanningEnabled: boolean; attachmentScanningEnabled: boolean; urlAnalysisEnabled: boolean
  senderVerificationEnabled: boolean; quarantineEnabled: boolean
  backupFrequency: string; backupRetentionDays: number; backupEncrypted: boolean
  recoveryWindowDays: number; restoreRequiresApproval: boolean
}

type SettingsResponse = { settings: Settings; canConfigure: boolean; vocabulary: Record<string, string[]> }

type BackupsResponse = {
  backups: BackupJob[]
  settings: { backupFrequency: string; backupRetentionDays: number; backupEncrypted: boolean; recoveryWindowDays: number; restoreRequiresApproval: boolean }
  currentCounts: Record<string, number>
}

type AuditResponse = {
  entries: AuditEntry[]; total: number
  byAction: { action: string; count: number }[]
  byActor: { actorEmail: string | null; count: number; lastAt: string | null }[]
  actions: string[]
}

type KnowledgeResponse = {
  stats: { chunks: number; embedded: number; messages: number }
  bySection: { sectionLabel: string; count: number }[]
  byCategory: { category: string; count: number }[]
  unindexedMessages: number
  roleScope: string[] | '*'
  testQuery: string | null
  testHits: { messageId: string; subject: string; sectionLabel: string; similarity: number; chunkText: string }[]
  canConfigure: boolean
}

type AttachmentsResponse = {
  attachments: AttachmentRow[]
  stats: { total: number; bytes: number; stored: number }
  byType: { typeFamily: string; count: number }[]
}

const PANELS = [
  'Mailbox settings', 'Gmail settings', 'Configuration', 'Backups & recovery', 'Audit trail', 'Knowledge index', 'Attachments',
] as const
type Panel = (typeof PANELS)[number]

/**
 * Mail settings. One governance screen holding configuration, backup and
 * recovery, the audit trail, the RAG index and attachment processing — the
 * surfaces an administrator needs together when answering "what is this system
 * doing with our mail, and can I prove it".
 */
export function GovernanceView({ onNotice }: { onNotice: (message: string) => void }) {
  const [panel, setPanel] = useState<Panel>('Mailbox settings')

  return (
    <div className="mx-auto max-w-[1440px] px-4 py-6 sm:px-7 lg:px-9">
      <ViewHeader
        eyebrow="V-INTEL MAIL · GOVERNANCE"
        title="Mail settings"
        description="Per-mailbox and Gmail settings, processing configuration, backup and recovery, the immutable audit trail, the knowledge index and attachment handling."
      />

      <nav aria-label="Governance sections" className="mb-5 flex gap-1 overflow-x-auto rounded-xl border border-slate-200 bg-white p-1.5">
        {PANELS.map((item) => (
          <button
            key={item}
            type="button"
            onClick={() => setPanel(item)}
            aria-current={panel === item ? 'page' : undefined}
            className={`shrink-0 rounded-lg px-3.5 py-2 text-[11px] font-semibold transition ${panel === item ? 'bg-[#08233f] text-white' : 'text-slate-500 hover:bg-slate-50 hover:text-[#102d4b]'}`}
          >
            {item}
          </button>
        ))}
      </nav>

      {panel === 'Mailbox settings' && <MailboxSettingsPanel onNotice={onNotice} />}
      {panel === 'Gmail settings' && <GmailSettingsPanel onNotice={onNotice} />}
      {panel === 'Configuration' && <ConfigurationPanel onNotice={onNotice} />}
      {panel === 'Backups & recovery' && <BackupsPanel onNotice={onNotice} />}
      {panel === 'Audit trail' && <AuditPanel />}
      {panel === 'Knowledge index' && <KnowledgePanel onNotice={onNotice} />}
      {panel === 'Attachments' && <AttachmentsPanel onNotice={onNotice} />}
    </div>
  )
}

const TOGGLE_GROUPS: { title: string; subtitle: string; icon: typeof Settings2; keys: [keyof Settings, string][] }[] = [
  {
    title: 'AI processing', subtitle: 'Controls whether mail is analysed by the model at all', icon: ShieldCheck,
    keys: [
      ['aiEnabled', 'AI analysis enabled'], ['autoProcess', 'Process new mail automatically'],
      ['summarizationEnabled', 'Generate summaries'], ['extractionEnabled', 'Extract entities, amounts and dates'],
      ['sentimentEnabled', 'Analyse sentiment and intent'], ['autoDraft', 'Auto-draft replies'],
    ],
  },
  {
    title: 'Classification & routing', subtitle: 'Deterministic behaviour applied before and alongside the AI', icon: Settings2,
    keys: [
      ['autoClassify', 'Auto-classify category'], ['autoRoute', 'Auto-route to department'],
      ['autoTag', 'Auto-apply labels'], ['autoTask', 'Auto-create action items'],
      ['autoArchive', 'Auto-archive low-value mail'], ['autoNotify', 'Auto-raise notifications'],
    ],
  },
  {
    title: 'Security scanning', subtitle: 'Threat detection applied on ingest', icon: ShieldCheck,
    keys: [
      ['threatScanningEnabled', 'Threat scanning'], ['attachmentScanningEnabled', 'Attachment scanning'],
      ['urlAnalysisEnabled', 'URL analysis'], ['senderVerificationEnabled', 'Sender authentication checks'],
      ['quarantineEnabled', 'Auto-quarantine high risk'],
    ],
  },
  {
    title: 'Knowledge & retention', subtitle: 'RAG indexing and backup policy', icon: Database,
    keys: [
      ['ragIndexingEnabled', 'RAG indexing'], ['attachmentAnalysisEnabled', 'Attachment text analysis'],
      ['backupEncrypted', 'Encrypt backups'], ['restoreRequiresApproval', 'Require approval to restore'],
      ['escalationEnabled', 'Escalation rules'],
    ],
  },
]

function ConfigurationPanel({ onNotice }: { onNotice: (message: string) => void }) {
  const { data, error, isLoading, mutate } = useSWR<SettingsResponse>('/api/email-intelligence/settings', apiFetch)
  const [saving, setSaving] = useState(false)
  const settings = data?.settings
  const canConfigure = data?.canConfigure ?? false

  async function toggle(key: keyof Settings, value: boolean) {
    setSaving(true)
    const result = await apiSend('/api/email-intelligence/settings', 'PATCH', { [key]: value })
    setSaving(false)
    if (!result.ok) { onNotice(result.error ?? 'Unable to update this setting.'); return }
    onNotice(`${String(key)} set to ${value ? 'on' : 'off'}.`)
    await mutate()
  }

  async function saveNumbers(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    setSaving(true)
    const result = await apiSend('/api/email-intelligence/settings', 'PATCH', {
      aiProvider: form.get('aiProvider'),
      aiModel: form.get('aiModel'),
      confidenceThreshold: Number(form.get('confidenceThreshold')),
      digestMode: form.get('digestMode'),
      backupFrequency: form.get('backupFrequency'),
      backupRetentionDays: Number(form.get('backupRetentionDays')),
      recoveryWindowDays: Number(form.get('recoveryWindowDays')),
    })
    setSaving(false)
    if (!result.ok) { onNotice(result.error ?? 'Unable to save these settings.'); return }
    onNotice('Settings saved and audited.')
    await mutate()
  }

  if (isLoading) return <Card><Loading label="Loading settings" /></Card>
  if (error) return <ErrorNotice message={error.message} onRetry={() => void mutate()} />
  if (!settings) return null

  return (
    <>
      {!canConfigure && (
        <div className="mb-5 rounded-xl border border-amber-200 bg-amber-50/60 p-4 text-[11px] leading-5 text-amber-800">
          Your role can view this configuration but cannot change it. Only Super Admin, Admin, CEO or IT Administrator may edit Email Intelligence settings.
        </div>
      )}

      <Card className="mb-5">
        <CardHeader title="Model & thresholds" subtitle="Every change here is written to the audit trail" icon={Settings2} />
        <form onSubmit={saveNumbers} className="grid gap-4 p-5 md:grid-cols-3">
          <Field label="AI provider">
            <input name="aiProvider" defaultValue={settings.aiProvider} disabled={!canConfigure} className={inputClass} />
          </Field>
          <Field label="AI model" hint="Blank uses the gateway default">
            <input name="aiModel" defaultValue={settings.aiModel} placeholder="openai/gpt-4o-mini" disabled={!canConfigure} className={inputClass} />
          </Field>
          <Field label="Confidence threshold" hint={`Currently ${Math.round(settings.confidenceThreshold * 100)}% — below this, mail is flagged for review`}>
            <input name="confidenceThreshold" type="number" step={0.05} min={0} max={1} defaultValue={settings.confidenceThreshold} disabled={!canConfigure} className={inputClass} />
          </Field>
          <Field label="Digest mode">
            <select name="digestMode" defaultValue={settings.digestMode} disabled={!canConfigure} className={inputClass}>
              {['off', 'daily', 'weekly'].map((mode) => <option key={mode} value={mode}>{titleCase(mode)}</option>)}
            </select>
          </Field>
          <Field label="Backup frequency">
            <select name="backupFrequency" defaultValue={settings.backupFrequency} disabled={!canConfigure} className={inputClass}>
              {(data?.vocabulary.backupFrequencies ?? ['hourly', 'daily', 'weekly', 'monthly', 'manual']).map((frequency) => (
                <option key={frequency} value={frequency}>{titleCase(frequency)}</option>
              ))}
            </select>
          </Field>
          <Field label="Notification channels" hint={settings.notificationChannels.join(', ') || 'none'}>
            <input value={settings.notificationChannels.join(', ')} readOnly className={`${inputClass} bg-slate-50`} />
          </Field>
          <Field label="Backup retention (days)">
            <input name="backupRetentionDays" type="number" min={1} max={3650} defaultValue={settings.backupRetentionDays} disabled={!canConfigure} className={inputClass} />
          </Field>
          <Field label="Recovery window (days)">
            <input name="recoveryWindowDays" type="number" min={1} max={365} defaultValue={settings.recoveryWindowDays} disabled={!canConfigure} className={inputClass} />
          </Field>
          <div className="flex items-end">
            <Button type="submit" variant="primary" disabled={!canConfigure || saving}>
              {saving ? <LoaderCircle className="size-3.5 animate-spin" /> : <ShieldCheck className="size-3.5" />}Save settings
            </Button>
          </div>
        </form>
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        {TOGGLE_GROUPS.map((group) => (
          <Card key={group.title}>
            <CardHeader title={group.title} subtitle={group.subtitle} icon={group.icon} />
            <ul className="divide-y divide-slate-100">
              {group.keys.map(([key, label]) => {
                const value = Boolean(settings[key])
                return (
                  <li key={String(key)} className="flex items-center justify-between gap-3 px-5 py-3">
                    <span className="text-xs font-medium text-[#173a5b]">{label}</span>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={value}
                      aria-label={label}
                      disabled={!canConfigure || saving}
                      onClick={() => void toggle(key, !value)}
                      className={`relative h-5 w-9 shrink-0 rounded-full transition disabled:cursor-not-allowed disabled:opacity-50 ${value ? 'bg-primary' : 'bg-slate-200'}`}
                    >
                      <span className={`absolute top-0.5 size-4 rounded-full bg-white shadow transition-all ${value ? 'left-4.5' : 'left-0.5'}`} />
                    </button>
                  </li>
                )
              })}
            </ul>
          </Card>
        ))}
      </div>
    </>
  )
}

function BackupsPanel({ onNotice }: { onNotice: (message: string) => void }) {
  const { data, error, isLoading, mutate } = useSWR<BackupsResponse>('/api/email-intelligence/backups?limit=30', apiFetch)
  const [busy, setBusy] = useState(false)
  const [label, setLabel] = useState('')
  const [scope, setScope] = useState('full')

  const backups = data?.backups ?? []
  const counts = data?.currentCounts ?? {}
  const totalRecords = Object.values(counts).reduce((sum, value) => sum + value, 0)

  async function createBackup() {
    setBusy(true)
    const result = await apiSend<{ backup: BackupJob; counts: Record<string, number>; pruned: number }>(
      '/api/email-intelligence/backups', 'POST', { label: label || undefined, scope },
    )
    setBusy(false)
    if (!result.ok) { onNotice(result.error ?? 'Unable to create the backup.'); return }
    const recordCount = Object.values(result.data?.counts ?? {}).reduce((sum, value) => sum + value, 0)
    onNotice(`Backup created — ${recordCount} record(s), ${formatBytes(result.data?.backup.sizeBytes ?? 0)}${result.data?.pruned ? `, ${result.data.pruned} expired backup(s) pruned` : ''}.`)
    setLabel('')
    await mutate()
  }

  async function restore(backup: BackupJob) {
    const requiresApproval = data?.settings.restoreRequiresApproval ?? true
    const ageDays = Math.round((Date.now() - new Date(backup.createdAt).getTime()) / 86_400_000)
    const windowDays = data?.settings.recoveryWindowDays ?? 30

    if (ageDays > windowDays) {
      onNotice(`That backup is ${ageDays} days old, outside the ${windowDays}-day recovery window.`)
      return
    }
    if (requiresApproval && !window.confirm(
      `Restore "${backup.label}"?\n\nThis overwrites live email records with the contents of this backup (${backup.recordCount} records, ${ageDays} day(s) old). This cannot be undone.`,
    )) return

    setBusy(true)
    const result = await apiSend<{ restored: boolean; counts: Record<string, number>; requiresApproval?: boolean }>(
      '/api/email-intelligence/backups', 'POST', { restoreBackupId: backup.id, approved: true },
    )
    setBusy(false)
    if (!result.ok) { onNotice(result.error ?? 'Unable to restore the backup.'); return }
    const restored = Object.values(result.data?.counts ?? {}).reduce((sum, value) => sum + value, 0)
    onNotice(`Backup restored — ${restored} record(s) written.`)
    await mutate()
  }

  return (
    <>
      {error && <ErrorNotice message={error.message} onRetry={() => void mutate()} />}

      {data && (
        <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Metric label="Backups held" value={backups.length} icon={Archive} />
          <Metric label="Records now" value={totalRecords} icon={Database} detail={`${counts.messages ?? 0} messages · ${counts.intelligence ?? 0} intelligence`} />
          <Metric label="Retention" value={`${data.settings.backupRetentionDays}d`} icon={History} detail={`Recovery window ${data.settings.recoveryWindowDays}d`} />
          <Metric
            label="Encryption"
            value={data.settings.backupEncrypted ? 'AES-256-GCM' : 'Disabled'}
            icon={Lock}
            tone={data.settings.backupEncrypted ? 'success' : 'danger'}
            detail={data.settings.restoreRequiresApproval ? 'Restore requires approval' : 'Restore is unrestricted'}
          />
        </div>
      )}

      <Card className="mb-5">
        <CardHeader title="Create a backup" subtitle="Exports to private Blob storage with a SHA-256 checksum recorded against the job" icon={Download} />
        <div className="grid gap-4 p-5 md:grid-cols-3">
          <Field label="Label" className="md:col-span-2">
            <input value={label} onChange={(event) => setLabel(event.target.value)} maxLength={200} placeholder={`Manual backup ${new Date().toISOString().slice(0, 10)}`} className={inputClass} />
          </Field>
          <Field label="Scope" hint="Metadata excludes attachment text and knowledge chunks">
            <select value={scope} onChange={(event) => setScope(event.target.value)} className={inputClass}>
              <option value="full">Full</option>
              <option value="metadata">Metadata only</option>
            </select>
          </Field>
          <div className="md:col-span-3">
            <Button variant="primary" onClick={() => void createBackup()} disabled={busy}>
              {busy ? <LoaderCircle className="size-3.5 animate-spin" /> : <Download className="size-3.5" />}Create backup
            </Button>
          </div>
        </div>
      </Card>

      <Card>
        <CardHeader
          title="Backup history"
          subtitle="Stored as jobs of type backup, sharing one timeline with import and sync jobs"
          icon={Archive}
          action={<Button onClick={() => void mutate()}><RefreshCw className="size-3.5" />Refresh</Button>}
        />
        {isLoading ? (
          <Loading label="Loading backups" />
        ) : backups.length === 0 ? (
          <Empty title="No backups yet" body="Create a backup to snapshot the mailbox. Backups are verified by checksum before they can be restored." icon={Archive} />
        ) : (
          <ul className="divide-y divide-slate-100">
            {backups.map((backup) => {
              const ageDays = Math.round((Date.now() - new Date(backup.createdAt).getTime()) / 86_400_000)
              const restorable = backup.status === 'completed' && Boolean(backup.blobPathname) && ageDays <= (data?.settings.recoveryWindowDays ?? 30)
              return (
                <li key={backup.id} className="flex flex-col justify-between gap-3 p-5 lg:flex-row lg:items-center">
                  <div className="min-w-0">
                    <div className="mb-1.5 flex flex-wrap items-center gap-1.5">
                      <Badge tone={statusTone(backup.status)}>{titleCase(backup.status)}</Badge>
                      <Badge tone="muted">{titleCase(backup.source ?? 'full')}</Badge>
                      {backup.encryption !== 'none' && <Badge tone="success"><Lock className="size-2.5" />{backup.encryption}</Badge>}
                      {backup.verifiedAt && <Badge tone="success">Checksum verified</Badge>}
                    </div>
                    <h3 className="truncate text-sm font-semibold text-[#102d4b]">{backup.label}</h3>
                    <p className="mt-1 text-[11px] text-slate-500">
                      {backup.recordCount} record(s) · {formatBytes(backup.sizeBytes)} · {formatDateTime(backup.createdAt)} ({formatRelative(backup.createdAt)})
                    </p>
                    {backup.checksum && <p className="mt-0.5 font-mono text-[10px] text-slate-400">sha256 {backup.checksum.slice(0, 24)}…</p>}
                    {backup.retentionExpiresAt && (
                      <p className="mt-0.5 text-[10px] text-slate-400">Retention expires {formatDateTime(backup.retentionExpiresAt)}</p>
                    )}
                  </div>
                  <Button
                    variant={restorable ? 'primary' : 'secondary'}
                    onClick={() => void restore(backup)}
                    disabled={busy || !restorable}
                    title={restorable ? undefined : 'Only completed backups inside the recovery window can be restored'}
                  >
                    <RotateCcw className="size-3.5" />{restorable ? 'Restore' : 'Not restorable'}
                  </Button>
                </li>
              )
            })}
          </ul>
        )}
      </Card>
    </>
  )
}

/** Read-only by design: the audit trail is append-only, so there is nothing to mutate here. */
function AuditPanel() {
  const [action, setAction] = useState('')
  const query = buildQuery({ limit: 200, action })
  const { data, error, isLoading, mutate } = useSWR<AuditResponse>(
    `/api/email-intelligence/audit${query}`, apiFetch, { keepPreviousData: true },
  )

  const entries = data?.entries ?? []
  const actionTotal = (data?.byAction ?? []).reduce((sum, row) => sum + row.count, 0)

  return (
    <>
      {error && <ErrorNotice message={error.message} onRetry={() => void mutate()} />}

      <div className="mb-5 grid gap-4 lg:grid-cols-3">
        <Card>
          <CardHeader title="Actions recorded" subtitle="Immutable log of every privileged change" icon={ScrollText} />
          <div className="max-h-[280px] space-y-2.5 overflow-y-auto p-4">
            {(data?.byAction ?? []).length === 0
              ? <p className="py-6 text-center text-[11px] text-slate-400">No audit entries yet.</p>
              : (data?.byAction ?? []).map((row) => (
                <BarRow key={row.action} label={titleCase(row.action)} value={row.count} total={data!.byAction[0]?.count ?? 1} />
              ))}
            {actionTotal > 0 && <p className="pt-1 text-[10px] text-slate-400">{actionTotal} total entry(ies).</p>}
          </div>
        </Card>

        <Card className="lg:col-span-2">
          <CardHeader title="Actors" subtitle="Who changed what, and when they were last active" icon={History} />
          {(data?.byActor ?? []).length === 0 ? (
            <Empty title="No actors recorded" body="Actor activity appears once privileged changes are made." icon={History} />
          ) : (
            <ul className="max-h-[280px] divide-y divide-slate-100 overflow-y-auto">
              {(data?.byActor ?? []).map((actor) => (
                <li key={actor.actorEmail ?? 'system'} className="flex items-center justify-between gap-3 px-4 py-2.5">
                  <div className="min-w-0">
                    <p className="truncate text-xs font-semibold text-[#173a5b]">{actor.actorEmail || 'system'}</p>
                    <p className="text-[10px] text-slate-400">Last active {formatDateTime(actor.lastAt)}</p>
                  </div>
                  <Badge tone="info">{actor.count}</Badge>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      <Card>
        <CardHeader
          title="Audit trail"
          subtitle={`${data?.total ?? 0} entry(ies) matching the current filter`}
          icon={ScrollText}
          action={
            <div className="flex items-center gap-2">
              <select value={action} onChange={(event) => setAction(event.target.value)} className={`${inputClass} h-9 min-w-[180px]`}>
                <option value="">All actions</option>
                {(data?.actions ?? []).map((item) => <option key={item} value={item}>{titleCase(item)}</option>)}
              </select>
              <Button onClick={() => void mutate()}><RefreshCw className="size-3.5" />Refresh</Button>
            </div>
          }
        />
        {isLoading ? (
          <Loading label="Loading the audit trail" />
        ) : entries.length === 0 ? (
          <Empty title="No audit entries" body="Privileged actions — settings changes, security resolutions, backups, restores and imports — are recorded here with before and after state." icon={ScrollText} />
        ) : (
          <ul className="divide-y divide-slate-100">
            {entries.map((entry) => (
              <li key={entry.id} className="px-5 py-3.5">
                <div className="flex flex-wrap items-center gap-1.5">
                  <Badge tone="info">{titleCase(entry.action)}</Badge>
                  <Badge tone="muted">{titleCase(entry.entityType)}</Badge>
                  <span className="ml-auto text-[10px] text-slate-400">{formatDateTime(entry.createdAt)}</span>
                </div>
                <p className="mt-1.5 text-xs leading-5 text-slate-600">{entry.summary}</p>
                <p className="mt-1 text-[10px] text-slate-400">
                  {entry.actorEmail || 'system'}{entry.actorRole ? ` · ${titleCase(entry.actorRole)}` : ''}
                  {entry.ipAddress ? ` · ${entry.ipAddress}` : ''}
                  {entry.entityId ? ` · ${entry.entityId.slice(0, 8)}` : ''}
                </p>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </>
  )
}

function KnowledgePanel({ onNotice }: { onNotice: (message: string) => void }) {
  const [testQuery, setTestQuery] = useState('')
  const [submitted, setSubmitted] = useState('')
  const [busy, setBusy] = useState(false)

  const query = buildQuery({ q: submitted })
  const { data, error, isLoading, mutate } = useSWR<KnowledgeResponse>(
    `/api/email-intelligence/knowledge${query}`, apiFetch, { keepPreviousData: true },
  )

  async function reindex() {
    setBusy(true)
    const result = await apiSend<{ indexed?: number; created?: number }>('/api/email-intelligence/knowledge', 'POST', { reindex: true })
    setBusy(false)
    if (!result.ok) { onNotice(result.error ?? 'Unable to reindex the knowledge base.'); return }
    onNotice('Reindex queued for messages without chunks.')
    await mutate()
  }

  const stats = data?.stats
  const sectionTotal = (data?.bySection ?? []).reduce((sum, row) => sum + row.count, 0)

  return (
    <>
      {error && <ErrorNotice message={error.message} onRetry={() => void mutate()} />}

      {stats && (
        <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Metric label="Chunks" value={stats.chunks} icon={BookOpen} />
          <Metric label="Embedded" value={stats.embedded} icon={Database} tone={stats.embedded === 0 && stats.chunks > 0 ? 'warning' : 'neutral'} detail={stats.chunks > 0 ? `${Math.round((stats.embedded / stats.chunks) * 100)}% of chunks` : undefined} />
          <Metric label="Messages indexed" value={stats.messages} icon={FileText} />
          <Metric label="Not indexed" value={data?.unindexedMessages ?? 0} icon={FileText} tone={(data?.unindexedMessages ?? 0) > 0 ? 'warning' : 'success'} />
        </div>
      )}

      <div className="mb-5 grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader title="Chunks by section" subtitle="How each email was split for retrieval" icon={BookOpen} />
          <div className="space-y-2.5 p-4">
            {sectionTotal === 0
              ? <p className="py-6 text-center text-[11px] text-slate-400">No chunks indexed yet.</p>
              : (data?.bySection ?? []).map((row) => (
                <BarRow key={row.sectionLabel} label={titleCase(row.sectionLabel)} value={row.count} total={data!.bySection[0]?.count ?? 1} />
              ))}
          </div>
        </Card>

        <Card>
          <CardHeader
            title="Index maintenance"
            subtitle="Rebuild chunks for messages that were ingested before indexing was enabled"
            icon={Database}
            action={data?.canConfigure ? <Button variant="primary" onClick={() => void reindex()} disabled={busy}>{busy ? <LoaderCircle className="size-3.5 animate-spin" /> : <RefreshCw className="size-3.5" />}Reindex</Button> : undefined}
          />
          <div className="p-5">
            <p className="text-xs leading-5 text-slate-600">
              Retrieval runs over chunk embeddings. When embeddings are missing, search falls back to keyword matching, so semantic quality drops rather than failing.
            </p>
            <p className="mt-3 text-[11px] text-slate-500">
              Role scope: {data?.roleScope === '*' ? 'all categories' : `${data?.roleScope?.length ?? 0} categories`}
            </p>
          </div>
        </Card>
      </div>

      <Card>
        <CardHeader title="Retrieval test" subtitle="Run a query against the index and inspect the chunks it returns" icon={BookOpen} />
        <form
          onSubmit={(event) => { event.preventDefault(); setSubmitted(testQuery) }}
          className="flex flex-col gap-2 border-b border-slate-100 p-4 sm:flex-row"
        >
          <input
            value={testQuery}
            onChange={(event) => setTestQuery(event.target.value)}
            placeholder="GST assessment deadline"
            aria-label="Test retrieval query"
            className={`${inputClass} flex-1`}
          />
          <Button type="submit" variant="primary" disabled={!testQuery.trim()}>Test retrieval</Button>
        </form>
        {isLoading ? (
          <Loading label="Testing retrieval" />
        ) : (data?.testHits.length ?? 0) === 0 ? (
          <Empty
            title={data?.testQuery ? 'No chunks matched' : 'Run a retrieval test'}
            body={data?.testQuery ? 'Nothing in the index matched that query within your category scope.' : 'Enter a phrase to see which chunks retrieval would return, with similarity scores.'}
            icon={BookOpen}
          />
        ) : (
          <ul className="divide-y divide-slate-100">
            {data!.testHits.map((hit) => (
              <li key={`${hit.messageId}-${hit.sectionLabel}`} className="px-5 py-3.5">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="truncate text-xs font-semibold text-[#173a5b]">{hit.subject}</p>
                    <p className="mt-0.5 text-[10px] text-slate-400">{titleCase(hit.sectionLabel)}</p>
                  </div>
                  <Badge tone="info">{Math.round(hit.similarity * 100)}%</Badge>
                </div>
                <p className="mt-1.5 text-[11px] leading-5 text-slate-500">{hit.chunkText.slice(0, 300)}</p>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </>
  )
}

function AttachmentsPanel({ onNotice }: { onNotice: (message: string) => void }) {
  const { data, error, isLoading, mutate } = useSWR<AttachmentsResponse>('/api/email-intelligence/attachments?limit=100', apiFetch)
  const [busyId, setBusyId] = useState<string | null>(null)

  const attachments = data?.attachments ?? []
  const stats = data?.stats
  const typeTotal = (data?.byType ?? []).reduce((sum, row) => sum + row.count, 0)

  async function rescan(attachment: AttachmentRow) {
    setBusyId(attachment.id)
    const result = await apiSend('/api/email-intelligence/attachments', 'POST', { attachmentId: attachment.id })
    setBusyId(null)
    if (!result.ok) { onNotice(result.error ?? 'Unable to rescan this attachment.'); return }
    onNotice(`Rescanned ${attachment.filename}.`)
    await mutate()
  }

  return (
    <>
      {error && <ErrorNotice message={error.message} onRetry={() => void mutate()} />}

      {stats && (
        <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-3">
          <Metric label="Attachments" value={stats.total} icon={Paperclip} />
          <Metric label="Total size" value={formatBytes(stats.bytes)} icon={Database} />
          <Metric label="Stored in Blob" value={stats.stored} icon={Archive} detail={`${stats.total - stats.stored} metadata only`} />
        </div>
      )}

      <div className="mb-5 grid gap-4 lg:grid-cols-3">
        <Card>
          <CardHeader title="By type family" subtitle="How attachments were classified on ingest" icon={Paperclip} />
          <div className="space-y-2.5 p-4">
            {typeTotal === 0
              ? <p className="py-6 text-center text-[11px] text-slate-400">No attachments yet.</p>
              : (data?.byType ?? []).map((row) => (
                <BarRow key={row.typeFamily || 'unknown'} label={titleCase(row.typeFamily || 'unknown')} value={row.count} total={data!.byType[0]?.count ?? 1} />
              ))}
          </div>
        </Card>

        <Card className="lg:col-span-2">
          <CardHeader
            title="Attachment register"
            subtitle="Scan status, extracted text and risk for every file received"
            icon={FileText}
            action={<Button onClick={() => void mutate()}><RefreshCw className="size-3.5" />Refresh</Button>}
          />
          {isLoading ? (
            <Loading label="Loading attachments" />
          ) : attachments.length === 0 ? (
            <Empty title="No attachments" body="Files are scanned on ingest for dangerous types, archives and password protection, then text-extracted for the knowledge index." icon={Paperclip} />
          ) : (
            <ul className="max-h-[520px] divide-y divide-slate-100 overflow-y-auto">
              {attachments.map((attachment) => {
                const busy = busyId === attachment.id
                return (
                  <li key={attachment.id} className="flex items-center justify-between gap-3 px-4 py-3">
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-xs font-semibold text-[#173a5b]">{attachment.filename}</p>
                      <p className="mt-0.5 truncate text-[10px] text-slate-400">
                        {attachment.subject ?? 'unknown email'} · {attachment.sender ?? 'unknown sender'} · {formatBytes(attachment.sizeBytes)}
                        {attachment.pageCount ? ` · ${attachment.pageCount} page(s)` : ''}
                        {attachment.hasExtractedText ? ` · ${attachment.extractedTextLength.toLocaleString()} chars extracted` : ' · no text'}
                      </p>
                      <div className="mt-1.5 flex flex-wrap gap-1.5">
                        <Badge tone={attachment.riskLevel === 'critical' || attachment.riskLevel === 'high' ? 'danger' : attachment.riskLevel === 'medium' ? 'warning' : 'success'}>
                          {titleCase(attachment.riskLevel)}
                        </Badge>
                        <Badge tone={statusTone(attachment.scanStatus)}>{titleCase(attachment.scanStatus)}</Badge>
                        <Badge tone="muted">{titleCase(attachment.typeFamily ?? 'unknown')}</Badge>
                        {attachment.isArchive && <Badge tone="muted">Archive</Badge>}
                        {attachment.isPasswordProtected && <Badge tone="warning">Password protected</Badge>}
                        {attachment.ocrStatus === 'required' && <Badge tone="warning">OCR required</Badge>}
                      </div>
                    </div>
                    <Button onClick={() => void rescan(attachment)} disabled={busy} className="shrink-0">
                      {busy ? <LoaderCircle className="size-3.5 animate-spin" /> : <RefreshCw className="size-3.5" />}Rescan
                    </Button>
                  </li>
                )
              })}
            </ul>
          )}
        </Card>
      </div>
    </>
  )
}
