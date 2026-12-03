'use client'

import { useEffect, useRef, useState, type FormEvent } from 'react'
import useSWR from 'swr'
import {
  Building2, CheckCircle2, KeyRound, LoaderCircle, Mail, Plug, Plus, RefreshCw,
  Send, ShieldCheck, Star, Upload, X, XCircle,
} from 'lucide-react'
import {
  Badge, Button, Card, CardHeader, Empty, ErrorNotice, Field, Loading, ViewHeader, inputClass, statusTone, titleCase,
} from './primitives'
import {
  apiFetch, apiSend, buildQuery, formatDateTime, formatRelative,
  type DiagnosticCheck, type MailboxAccount, type MailboxDiagnostics,
} from './types'

type ServerPreset = { host: string; port: number; secure: boolean }
type ProviderPreset = {
  id: string; label: string; provider: string; imap: ServerPreset | null; smtp: ServerPreset | null
  authMethods: ('oauth_google' | 'oauth_microsoft' | 'app_password' | 'password')[]
  recommended: string; help: string; appPasswordUrl?: string
}
type OAuthStatus = Record<'google' | 'microsoft', { configured: boolean; missing: string[] }>

type AccountMapping = {
  id: string
  accountId: string
  companyId: string
  department: string
  accessPolicy: string
  legalName: string
}

type AccountsResponse = {
  accounts: MailboxAccount[]
  mappings: AccountMapping[]
  canConfigure: boolean
  providers: string[]
  presets: ProviderPreset[]
  oauth: OAuthStatus
  vault: 'ready' | 'missing_blob_token' | 'missing_encryption_secret'
}

type TestResponse = Pick<MailboxDiagnostics, 'checks' | 'folders'> & { ok: boolean; checkedAt: string; error?: string | null }

const CHECK_LABELS: Record<keyof MailboxDiagnostics['checks'], string> = {
  credential: 'Credential', imap: 'IMAP (receive)', smtp: 'SMTP (send)',
}

type CompanyOption = { id: string; legalName: string; companyCode: string | null }

const ACCESS_POLICIES = ['owner_only', 'department', 'company', 'admin']

type SyncResult = {
  ok: boolean; fetched: number; inserted: number; duplicates: number; failed: number
  error?: string | null; folders?: string[]
}

const VAULT_COPY: Record<AccountsResponse['vault'], { tone: 'success' | 'warning' | 'danger'; text: string }> = {
  ready: { tone: 'success', text: 'Credential vault ready — passwords are encrypted at rest and never returned to the browser.' },
  missing_blob_token: { tone: 'warning', text: 'BLOB_READ_WRITE_TOKEN is not set, so mailbox passwords cannot be stored. Use the .eml / .mbox import path instead.' },
  missing_encryption_secret: { tone: 'danger', text: 'The credential encryption secret is not set. Passwords cannot be stored safely — use the import path instead.' },
}

/**
 * Mailbox administration: connect an IMAP account, verify the connection, run a
 * sync, or import .eml / .mbox files when live credentials are unavailable.
 *
 * The import path is deliberately first-class rather than a fallback, because a
 * vault that cannot store secrets still needs a way to populate the workspace.
 */
export function MailboxesView({ onNotice }: { onNotice: (message: string) => void }) {
  const { data, error, isLoading, mutate } = useSWR<AccountsResponse>('/api/email-intelligence/accounts', apiFetch)
  // Company options come from the organisation master, so a mapping can only
  // ever point at an entity this workspace actually owns.
  const { data: companyData } = useSWR<{ companies: CompanyOption[] }>(
    '/api/email-intelligence/companies?limit=200', apiFetch,
  )
  const { data: vocabulary } = useSWR<{ vocabulary: { departments: string[] } }>('/api/email-intelligence/settings', apiFetch)
  const [showConnect, setShowConnect] = useState(false)
  const [showImport, setShowImport] = useState(false)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [mappingFor, setMappingFor] = useState<string | null>(null)
  const [testResult, setTestResult] = useState<Record<string, TestResponse>>({})
  const [presetId, setPresetId] = useState('gmail')
  const fileInput = useRef<HTMLInputElement>(null)

  useEffect(() => {
    const url = new URL(window.location.href)
    const outcome = url.searchParams.get('mailOAuth')
    if (!outcome) return
    onNotice(url.searchParams.get('mailOAuthMessage') ?? (outcome === 'success' ? 'Mailbox connected.' : 'OAuth sign-in failed.'))
    for (const key of ['view', 'mailOAuth', 'mailOAuthMessage']) url.searchParams.delete(key)
    window.history.replaceState(null, '', url.pathname + url.search)
  }, [onNotice])

  const presets = data?.presets ?? []
  const preset = presets.find((item) => item.id === presetId) ?? presets[0]
  const oauth = data?.oauth
  const oauthProvider = preset?.authMethods.includes('oauth_google') ? 'google'
    : preset?.authMethods.includes('oauth_microsoft') ? 'microsoft' : null
  const oauthReady = oauthProvider ? oauth?.[oauthProvider].configured ?? false : false

  const accounts = data?.accounts ?? []
  const mappings = data?.mappings ?? []
  const companies = companyData?.companies ?? []
  const departments = vocabulary?.vocabulary.departments ?? []
  const canConfigure = data?.canConfigure ?? false
  const vault = data?.vault ?? 'ready'

  async function saveMapping(event: FormEvent<HTMLFormElement>, accountId: string) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const companyId = String(form.get('companyId') ?? '')
    if (!companyId) { onNotice('Choose a company to map.'); return }

    setBusyId(accountId)
    const result = await apiSend<{ created: boolean }>(
      `/api/email-intelligence/accounts/${accountId}/mappings`, 'POST',
      { companyId, department: form.get('department') ?? '', accessPolicy: form.get('accessPolicy') ?? 'owner_only' },
    )
    setBusyId(null)
    if (!result.ok) { onNotice(result.error ?? 'Unable to map this mailbox.'); return }
    onNotice(result.data?.created ? 'Company mapping created.' : 'Company mapping updated.')
    setMappingFor(null)
    await mutate()
  }

  async function removeMapping(accountId: string, mapping: AccountMapping) {
    if (!window.confirm(`Remove the mapping to ${mapping.legalName}?`)) return
    setBusyId(accountId)
    const result = await apiSend(
      `/api/email-intelligence/accounts/${accountId}/mappings${buildQuery({ companyId: mapping.companyId })}`,
      'DELETE',
    )
    setBusyId(null)
    if (!result.ok) { onNotice(result.error ?? 'Unable to remove this mapping.'); return }
    onNotice('Company mapping removed.')
    await mutate()
  }

  async function connect(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const payload: Record<string, unknown> = {
      provider: preset?.provider ?? 'IMAP',
      presetId: preset?.id,
      smtpSecure: form.get('smtpSecure') === 'on',
      emailAddress: form.get('emailAddress'),
      displayName: form.get('displayName'),
      permissionMode: form.get('permissionMode'),
      imapHost: form.get('imapHost'),
      imapPort: Number(form.get('imapPort')) || 993,
      imapSecure: form.get('imapSecure') === 'on',
      smtpHost: form.get('smtpHost'),
      smtpPort: Number(form.get('smtpPort')) || 587,
      username: form.get('username'),
      syncFrequencyMinutes: Number(form.get('syncFrequencyMinutes')) || 15,
    }
    // Only send a password when one was typed; an empty string would overwrite a
    // stored credential with nothing.
    const password = form.get('password')
    if (typeof password === 'string' && password.trim()) payload.password = password

    const result = await apiSend<{ vaultWarning?: string | null }>('/api/email-intelligence/accounts', 'POST', payload)
    if (!result.ok) { onNotice(result.error ?? 'Unable to connect this mailbox.'); return }
    setShowConnect(false)
    onNotice(result.data?.vaultWarning
      ? `Mailbox registered, but ${result.data.vaultWarning}`
      : 'Mailbox connected. Run a test, then sync to pull messages.')
    await mutate()
  }

  async function testConnection(account: MailboxAccount) {
    setBusyId(account.id)
    // A failed diagnostic returns 502 with the check breakdown, so read the body either way.
    const response = await fetch(`/api/email-intelligence/accounts/${account.id}/test`, { method: 'POST' })
    const body = await response.json().catch(() => null) as (TestResponse & { error?: string }) | null
    setBusyId(null)
    await mutate()
    if (!body?.checks) { onNotice(body?.error ?? 'Connection test failed.'); return }
    setTestResult((current) => ({ ...current, [account.id]: body }))
    onNotice(body.ok
      ? `All checks passed — ${body.folders?.length ?? 0} folder(s) reachable.`
      : `Diagnostics found a problem: ${body.error ?? 'see the check breakdown'}`)
  }

  async function makeDefault(account: MailboxAccount) {
    setBusyId(account.id)
    const result = await apiSend(`/api/email-intelligence/accounts/${account.id}/default`, 'POST')
    setBusyId(null)
    if (!result.ok) { onNotice(result.error ?? 'Unable to set the default mailbox.'); return }
    onNotice(`${account.emailAddress} is now the default sending mailbox.`)
    await mutate()
  }

  async function sendTest(account: MailboxAccount) {
    setBusyId(account.id)
    const result = await apiSend<{ ok: boolean; to: string; error?: string }>(`/api/email-intelligence/accounts/${account.id}/send-test`, 'POST', {})
    setBusyId(null)
    onNotice(result.ok && result.data?.ok
      ? `Test email sent to ${result.data.to}.`
      : `Send failed: ${result.data?.error ?? result.error ?? 'unknown error'}`)
  }

  function startOAuth(form: HTMLFormElement | null) {
    if (!oauthProvider || !preset) return
    const fields = form ? new FormData(form) : null
    window.location.href = `/api/email-intelligence/oauth/start${buildQuery({
      provider: oauthProvider,
      preset: preset.id,
      loginHint: String(fields?.get('emailAddress') ?? '') || undefined,
      permissionMode: String(fields?.get('permissionMode') ?? 'owner_only'),
    })}`
  }

  function reauthorize(account: MailboxAccount) {
    const provider = account.authMode === 'oauth_google' ? 'google' : 'microsoft'
    window.location.href = `/api/email-intelligence/oauth/start${buildQuery({ provider, accountId: account.id, loginHint: account.emailAddress })}`
  }

  async function sync(account: MailboxAccount) {
    setBusyId(account.id)
    const result = await apiSend<{ result: SyncResult }>(
      `/api/email-intelligence/accounts/${account.id}/sync`, 'POST', { maxMessages: 200 },
    )
    setBusyId(null)
    await mutate()
    if (!result.ok) { onNotice(result.error ?? 'Sync failed.'); return }
    const syncResult = result.data?.result
    onNotice(syncResult?.ok
      ? `Sync complete — ${syncResult.inserted} new, ${syncResult.duplicates} duplicate, ${syncResult.failed} failed.`
      : `Sync failed: ${syncResult?.error ?? 'unknown error'}`)
  }

  async function toggleActive(account: MailboxAccount) {
    const result = await apiSend(`/api/email-intelligence/accounts/${account.id}`, 'PATCH', { isActive: !account.isActive })
    if (!result.ok) { onNotice(result.error ?? 'Unable to update this mailbox.'); return }
    onNotice(account.isActive ? 'Mailbox paused.' : 'Mailbox activated.')
    await mutate()
  }

  async function importFiles(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const files = fileInput.current?.files
    if (!files?.length) { onNotice('Choose at least one .eml or .mbox file.'); return }

    const upload = new FormData()
    for (const file of Array.from(files)) upload.append('files', file)
    const accountId = form.get('accountId')
    if (typeof accountId === 'string' && accountId) upload.append('accountId', accountId)

    const response = await fetch('/api/email-intelligence/import', { method: 'POST', body: upload })
    const payload = await response.json().catch(() => null)
    if (!response.ok) {
      onNotice((payload as { error?: string } | null)?.error ?? 'Import failed.')
      return
    }
    const summary = payload as { received: number; inserted: number; duplicates: number; failed: number; ragIndexed: number; actionItemsCreated: number }
    setShowImport(false)
    if (fileInput.current) fileInput.current.value = ''
    onNotice(`Imported ${summary.inserted} of ${summary.received} email(s) — ${summary.duplicates} duplicate, ${summary.failed} failed, ${summary.ragIndexed} indexed, ${summary.actionItemsCreated} action item(s) created.`)
    await mutate()
  }

  return (
    <div className="mx-auto max-w-[1440px] px-4 py-6 sm:px-7 lg:px-9">
      <ViewHeader
        eyebrow="V-INTEL MAIL · CONNECTIONS"
        title="Mailboxes"
        description="Connect, verify and synchronise the mailboxes this workspace reads from. Credentials are encrypted at rest and never returned to the browser."
      >
        {canConfigure && (
          <>
            <Button onClick={() => setShowImport(!showImport)}><Upload className="size-3.5" />Import .eml / .mbox</Button>
            <Button variant="primary" onClick={() => setShowConnect(!showConnect)}><Plus className="size-3.5" />Connect mailbox</Button>
          </>
        )}
        <Button onClick={() => void mutate()}><RefreshCw className="size-3.5" />Refresh</Button>
      </ViewHeader>

      <div className="mb-5 flex items-start gap-2.5 rounded-xl border border-slate-200 bg-[#f8fbfd] p-4">
        {vault === 'ready' ? <ShieldCheck className="mt-0.5 size-4 shrink-0 text-emerald-600" /> : <KeyRound className="mt-0.5 size-4 shrink-0 text-amber-600" />}
        <p className="text-[11px] leading-5 text-slate-600">{VAULT_COPY[vault].text}</p>
      </div>

      {error && <ErrorNotice message={error.message} onRetry={() => void mutate()} />}

      {canConfigure && showConnect && (
        <Card className="mb-5 border-cyan-200">
          <CardHeader
            title="Connect a mailbox"
            subtitle="IMAP credentials are stored encrypted. Leave the password blank to register the mailbox without a credential."
            icon={Plug}
            action={<Button variant="ghost" onClick={() => setShowConnect(false)}><X className="size-3.5" />Close</Button>}
          />
          <div className="flex flex-col gap-3 border-b border-slate-100 p-5">
            <span className="text-[11px] font-semibold text-slate-600" id="provider-label">Provider</span>
            <div role="radiogroup" aria-labelledby="provider-label" className="flex flex-wrap gap-2">
              {presets.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  role="radio"
                  aria-checked={item.id === preset?.id}
                  onClick={() => setPresetId(item.id)}
                  className={`h-9 rounded-lg border px-3 text-xs font-semibold transition ${item.id === preset?.id ? 'border-cyan-400 bg-cyan-50 text-[#102d4b]' : 'border-slate-200 bg-white text-slate-500 hover:bg-slate-50'}`}
                >
                  {item.label}
                </button>
              ))}
            </div>
            {preset && (
              <p className="text-[11px] leading-5 text-slate-500">
                {preset.help}
                {preset.appPasswordUrl && (
                  <> {' '}<a href={preset.appPasswordUrl} target="_blank" rel="noreferrer" className="font-semibold text-primary underline-offset-2 hover:underline">Create an app password</a></>
                )}
              </p>
            )}
          </div>
          <form id="connect-mailbox" key={preset?.id} onSubmit={connect} className="grid gap-4 p-5 md:grid-cols-3">
            {oauthProvider && (
              <div className="flex flex-col gap-2 rounded-lg border border-cyan-200 bg-cyan-50/50 p-3.5 md:col-span-3 sm:flex-row sm:items-center sm:justify-between">
                <p className="text-[11px] leading-5 text-slate-600">
                  {oauthReady
                    ? `Recommended: sign in with ${oauthProvider === 'google' ? 'Google' : 'Microsoft'}. No password is stored — a refresh token is sealed in the vault.`
                    : `OAuth sign-in needs ${oauth?.[oauthProvider].missing.join(', ')}. Use an app password below until it is configured.`}
                </p>
                <Button
                  variant="primary"
                  disabled={!oauthReady}
                  onClick={() => startOAuth(document.getElementById('connect-mailbox') as HTMLFormElement | null)}
                >
                  <KeyRound className="size-3.5" />Sign in with {oauthProvider === 'google' ? 'Google' : 'Microsoft'}
                </Button>
              </div>
            )}
            <Field label="Mailbox email" className="md:col-span-2">
              <input name="emailAddress" type="email" required maxLength={254} placeholder="legal@company.com" className={inputClass} />
            </Field>
            <Field label="Display name">
              <input name="displayName" maxLength={160} placeholder="Legal team" className={inputClass} />
            </Field>
            <Field label="IMAP host">
              <input name="imapHost" defaultValue={preset?.imap?.host ?? ''} placeholder="imap.example.com" className={inputClass} />
            </Field>
            <Field label="IMAP port">
              <input name="imapPort" type="number" defaultValue={preset?.imap?.port ?? 993} min={1} max={65535} className={inputClass} />
            </Field>
            <Field label="Username" hint="Defaults to the mailbox email">
              <input name="username" placeholder="legal@company.com" className={inputClass} />
            </Field>
            <Field label="Password / app password" hint={vault === 'ready' ? 'Encrypted at rest, never returned' : 'Vault unavailable — leave blank and use import'}>
              <input name="password" type="password" autoComplete="new-password" className={inputClass} disabled={vault !== 'ready'} />
            </Field>
            <Field label="SMTP host" hint="Used for sending and test emails">
              <input name="smtpHost" defaultValue={preset?.smtp?.host ?? ''} placeholder="smtp.example.com" className={inputClass} />
            </Field>
            <Field label="SMTP port" hint="465 = implicit TLS, 587 = STARTTLS">
              <input name="smtpPort" type="number" defaultValue={preset?.smtp?.port ?? 587} min={1} max={65535} className={inputClass} />
            </Field>
            <Field label="Permission mode" hint="Who may read this mailbox">
              <select name="permissionMode" defaultValue="owner_only" className={inputClass}>
                <option value="owner_only">Owner only</option>
                <option value="department">Department members</option>
                <option value="company">Company members</option>
                <option value="admin">Administrators</option>
              </select>
            </Field>
            <Field label="Sync frequency (minutes)">
              <input name="syncFrequencyMinutes" type="number" defaultValue={15} min={5} max={1440} className={inputClass} />
            </Field>
            <label className="flex h-10 cursor-pointer items-center gap-2 self-end text-[11px] font-semibold text-slate-600">
              <input name="imapSecure" type="checkbox" defaultChecked={preset?.imap?.secure ?? true} className="size-3.5 accent-cyan-600" />
              Use TLS (IMAP)
            </label>
            <label className="flex h-10 cursor-pointer items-center gap-2 self-end text-[11px] font-semibold text-slate-600">
              <input name="smtpSecure" type="checkbox" defaultChecked={preset?.smtp?.secure ?? false} className="size-3.5 accent-cyan-600" />
              Implicit TLS (SMTP 465)
            </label>
            <div className="md:col-span-3">
              <Button type="submit" variant="primary"><CheckCircle2 className="size-3.5" />Connect mailbox</Button>
            </div>
          </form>
        </Card>
      )}

      {canConfigure && showImport && (
        <Card className="mb-5 border-cyan-200">
          <CardHeader
            title="Import emails"
            subtitle="Upload .eml files or an .mbox export. Each message runs the full pipeline: classification, security scan, RAG indexing and action-item extraction."
            icon={Upload}
            action={<Button variant="ghost" onClick={() => setShowImport(false)}><X className="size-3.5" />Close</Button>}
          />
          <form onSubmit={importFiles} className="space-y-4 p-5">
            <Field label="Attribute to mailbox" hint="Optional — imports are still owned by your workspace without it">
              <select name="accountId" defaultValue="" className={inputClass}>
                <option value="">No specific mailbox</option>
                {accounts.map((account) => (
                  <option key={account.id} value={account.id}>{account.displayName || account.emailAddress}</option>
                ))}
              </select>
            </Field>
            <Field label="Files" hint=".eml or .mbox, up to 25 MB total">
              <input
                ref={fileInput}
                type="file"
                multiple
                accept=".eml,.mbox,.txt,message/rfc822"
                className="block w-full text-xs text-slate-600 file:mr-3 file:rounded-lg file:border-0 file:bg-primary file:px-3 file:py-2 file:text-xs file:font-semibold file:text-primary-foreground hover:file:opacity-90"
              />
            </Field>
            <Button type="submit" variant="primary"><Upload className="size-3.5" />Import and process</Button>
          </form>
        </Card>
      )}

      <Card>
        <CardHeader title="Connected mailboxes" subtitle="Connection health, sync state and per-mailbox volume" icon={Mail} />
        {isLoading ? (
          <Loading label="Loading mailboxes" />
        ) : accounts.length === 0 ? (
          <Empty
            title="No mailboxes connected"
            body="Connect an IMAP mailbox to sync live mail, or import .eml / .mbox files to populate the workspace without credentials."
            icon={Mail}
          />
        ) : (
          <ul className="divide-y divide-slate-100">
              {accounts.map((account) => {
                const busy = busyId === account.id
                const test = testResult[account.id]
                const accountMappings = mappings.filter((mapping) => mapping.accountId === account.id)
                return (
                <li key={account.id} className="p-5">
                  <div className="flex flex-col justify-between gap-3 lg:flex-row lg:items-start">
                    <div className="flex min-w-0 items-start gap-3">
                      <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-cyan-50 text-primary">
                        <Mail className="size-5" />
                      </span>
                      <div className="min-w-0">
                        <h3 className="truncate text-sm font-semibold text-[#102d4b]">{account.displayName || account.emailAddress}</h3>
                        <p className="mt-0.5 truncate text-xs text-slate-500">{account.emailAddress} · {account.provider}</p>
                        <div className="mt-2 flex flex-wrap items-center gap-1.5">
                          <Badge tone={statusTone(account.connectionStatus)}>{titleCase(account.connectionStatus)}</Badge>
                          <Badge tone={statusTone(account.syncStatus)}>{titleCase(account.syncStatus)}</Badge>
                          <Badge tone={account.isActive ? 'success' : 'muted'}>{account.isActive ? 'Active' : 'Paused'}</Badge>
                          <Badge tone="muted">{titleCase(account.permissionMode)}</Badge>
                          <Badge tone="info">{account.authMode.startsWith('oauth') ? 'OAuth' : account.authMode === 'imap_password' ? 'App password' : 'No credential'}</Badge>
                          {account.isDefault && <Badge tone="success"><Star className="size-3" />Default sender</Badge>}
                        </div>
                      </div>
                    </div>

                    {canConfigure && (
                      <div className="flex shrink-0 flex-wrap items-center gap-2">
                        <Button onClick={() => void testConnection(account)} disabled={busy}>
                          {busy ? <LoaderCircle className="size-3.5 animate-spin" /> : <Plug className="size-3.5" />}Test
                        </Button>
                        <Button variant="primary" onClick={() => void sync(account)} disabled={busy}>
                          {busy ? <LoaderCircle className="size-3.5 animate-spin" /> : <RefreshCw className="size-3.5" />}Sync now
                        </Button>
                        <Button onClick={() => void sendTest(account)} disabled={busy || !account.smtpHost} title={account.smtpHost ? 'Send a test email to yourself' : 'Add an SMTP host first'}>
                          <Send className="size-3.5" />Send test
                        </Button>
                        {!account.isDefault && (
                          <Button variant="ghost" onClick={() => void makeDefault(account)} disabled={busy}>
                            <Star className="size-3.5" />Make default
                          </Button>
                        )}
                        {account.authMode.startsWith('oauth') && account.connectionStatus !== 'connected' && (
                          <Button variant="ghost" onClick={() => reauthorize(account)} disabled={busy}>
                            <KeyRound className="size-3.5" />Re-authorize
                          </Button>
                        )}
                        <Button onClick={() => void toggleActive(account)} disabled={busy}>
                          {account.isActive ? 'Pause' : 'Activate'}
                        </Button>
                      </div>
                    )}
                  </div>

                  <dl className="mt-4 grid grid-cols-2 gap-3 rounded-lg bg-slate-50 p-3.5 sm:grid-cols-3 lg:grid-cols-6">
                    <Stat label="Messages" value={account.totalMessages} />
                    <Stat label="Unread" value={account.unreadMessages} />
                    <Stat label="AI processed" value={account.aiProcessed} />
                    <Stat label="Pending" value={account.pendingProcessing} />
                    <Stat label="Alerts" value={account.securityAlerts} tone={account.securityAlerts > 0 ? 'danger' : undefined} />
                    <Stat label="Every" value={`${account.syncFrequencyMinutes}m`} />
                  </dl>

                  <p className="mt-3 text-[11px] text-slate-500">
                    Last sync {account.lastSyncedAt ? `${formatDateTime(account.lastSyncedAt)} (${formatRelative(account.lastSyncedAt)})` : 'never'}
                    {account.imapHost ? ` · ${account.imapHost}:${account.imapPort}` : ''}
                  </p>

                  {account.syncError && (
                    <p className="mt-2 flex items-start gap-1.5 text-[11px] leading-4 text-rose-600">
                      <XCircle className="mt-0.5 size-3 shrink-0" />{account.syncError}
                    </p>
                  )}

                  {(() => {
                    const checks = test?.checks ?? account.diagnostics?.checks
                    if (!checks) return null
                    const checkedAt = test?.checkedAt ?? account.diagnostics?.checkedAt
                    return (
                      <div className="mt-3 flex flex-col gap-2">
                        <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                          Diagnostics{checkedAt ? ` · ${formatRelative(checkedAt)}` : ''}
                        </p>
                        <ul className="grid gap-2 sm:grid-cols-3">
                          {(Object.keys(CHECK_LABELS) as (keyof typeof CHECK_LABELS)[]).map((key) => (
                            <CheckRow key={key} label={CHECK_LABELS[key]} check={checks[key]} />
                          ))}
                        </ul>
                      </div>
                    )
                  })()}

                  <div className="mt-4 border-t border-slate-100 pt-3.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                        <Building2 className="size-3" />Company mappings
                      </p>
                      {canConfigure && (
                        <Button variant="ghost" onClick={() => setMappingFor(mappingFor === account.id ? null : account.id)} disabled={busy}>
                          {mappingFor === account.id ? <X className="size-3.5" /> : <Plus className="size-3.5" />}
                          {mappingFor === account.id ? 'Close' : 'Map a company'}
                        </Button>
                      )}
                    </div>

                    {accountMappings.length === 0 ? (
                      <p className="mt-2 text-[11px] leading-4 text-slate-400">
                        No explicit mapping. Mail from this mailbox is attributed to companies by sender-domain matching.
                      </p>
                    ) : (
                      <ul className="mt-2 flex flex-wrap gap-1.5">
                        {accountMappings.map((mapping) => (
                          <li key={mapping.id} className="flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 py-1 pr-1 pl-2.5">
                            <span className="text-[11px] font-semibold text-[#173a5b]">{mapping.legalName}</span>
                            {mapping.department && <Badge tone="muted">{mapping.department}</Badge>}
                            <Badge tone="info">{titleCase(mapping.accessPolicy)}</Badge>
                            {canConfigure && (
                              <button
                                onClick={() => void removeMapping(account.id, mapping)}
                                disabled={busy}
                                aria-label={`Remove mapping to ${mapping.legalName}`}
                                className="rounded p-1 text-slate-400 transition hover:bg-white hover:text-rose-600 disabled:opacity-50"
                              >
                                <X className="size-3" />
                              </button>
                            )}
                          </li>
                        ))}
                      </ul>
                    )}

                    {mappingFor === account.id && canConfigure && (
                      <form onSubmit={(event) => void saveMapping(event, account.id)} className="mt-3 grid gap-3 rounded-lg bg-slate-50 p-3.5 sm:grid-cols-4">
                        <label className="flex flex-col gap-1.5 sm:col-span-2">
                          <span className="text-[10px] font-semibold text-slate-500">Company</span>
                          <select name="companyId" required defaultValue="" className="h-9 rounded-md border border-slate-200 bg-white px-2.5 text-xs">
                            <option value="">Select a company</option>
                            {companies.map((company) => (
                              <option key={company.id} value={company.id}>
                                {company.legalName}{company.companyCode ? ` (${company.companyCode})` : ''}
                              </option>
                            ))}
                          </select>
                        </label>
                        <label className="flex flex-col gap-1.5">
                          <span className="text-[10px] font-semibold text-slate-500">Department</span>
                          <select name="department" defaultValue="" className="h-9 rounded-md border border-slate-200 bg-white px-2.5 text-xs">
                            <option value="">None</option>
                            {departments.map((department) => <option key={department} value={department}>{department}</option>)}
                          </select>
                        </label>
                        <label className="flex flex-col gap-1.5">
                          <span className="text-[10px] font-semibold text-slate-500">Access policy</span>
                          <select name="accessPolicy" defaultValue="owner_only" className="h-9 rounded-md border border-slate-200 bg-white px-2.5 text-xs">
                            {ACCESS_POLICIES.map((policy) => <option key={policy} value={policy}>{titleCase(policy)}</option>)}
                          </select>
                        </label>
                        <div className="sm:col-span-4">
                          <Button type="submit" variant="primary" disabled={busy || companies.length === 0}>
                            <CheckCircle2 className="size-3.5" />Save mapping
                          </Button>
                          {companies.length === 0 && (
                            <p className="mt-2 text-[10px] leading-4 text-slate-400">
                              No companies in the organisation master yet. Add companies before mapping a mailbox.
                            </p>
                          )}
                        </div>
                      </form>
                    )}
                  </div>
                </li>
              )
            })}
          </ul>
        )}
      </Card>
    </div>
  )
}

function CheckRow({ label, check }: { label: string; check?: DiagnosticCheck }) {
  const status = check?.status ?? 'skipped'
  const Icon = status === 'pass' ? CheckCircle2 : status === 'fail' ? XCircle : LoaderCircle
  const tone = status === 'pass' ? 'border-emerald-200 bg-emerald-50/60 text-emerald-700'
    : status === 'fail' ? 'border-rose-200 bg-rose-50/60 text-rose-700' : 'border-slate-200 bg-slate-50 text-slate-500'
  return (
    <li className={`flex flex-col gap-1 rounded-lg border p-2.5 ${tone}`}>
      <span className="flex items-center justify-between gap-2 text-[11px] font-semibold">
        <span className="flex items-center gap-1.5">{status === 'skipped' ? <span className="size-3 rounded-full border border-current" aria-hidden /> : <Icon className="size-3" />}{label}</span>
        {check?.latencyMs != null && <span className="font-mono text-[10px] font-normal">{check.latencyMs} ms</span>}
      </span>
      <span className="text-[10px] leading-4 text-slate-600">{check?.detail ?? 'Not checked yet.'}</span>
    </li>
  )
}

function Stat({ label, value, tone }: { label: string; value: string | number; tone?: 'danger' }) {
  return (
    <div>
      <dt className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">{label}</dt>
      <dd className={`mt-1 text-sm font-bold tabular-nums ${tone === 'danger' ? 'text-rose-600' : 'text-[#173a5b]'}`}>{value}</dd>
    </div>
  )
}
