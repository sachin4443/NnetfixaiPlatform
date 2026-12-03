'use client'

import { useEffect, useState } from 'react'
import useSWR from 'swr'
import { AlertTriangle, CheckCircle2, Copy, ExternalLink, KeyRound, LoaderCircle, Mail, RefreshCw, Tags, XCircle } from 'lucide-react'
import { Badge, Button, Card, CardHeader, Empty, ErrorNotice, Loading, statusTone, titleCase } from './primitives'
import { ACCOUNTS_KEY, type AccountsSettingsResponse } from './mailbox-settings-panel'
import { apiFetch, apiSend, buildQuery, formatRelative, type MailboxAccount } from './types'

const GMAIL_PROVIDERS = ['gmail', 'google workspace']
const isGmail = (account: MailboxAccount) =>
  GMAIL_PROVIDERS.includes(account.provider.toLowerCase()) || account.imapHost === 'imap.gmail.com'

/** Gmail exposes labels as IMAP folders; these are the system ones every account has. */
const GMAIL_LABELS = [
  { path: 'INBOX', label: 'Inbox', note: 'New incoming mail' },
  { path: '[Gmail]/Sent Mail', label: 'Sent', note: 'Needed for full threads' },
  { path: '[Gmail]/Important', label: 'Important', note: 'Gmail priority marker' },
  { path: '[Gmail]/Starred', label: 'Starred', note: '' },
  { path: '[Gmail]/Drafts', label: 'Drafts', note: '' },
  { path: '[Gmail]/Spam', label: 'Spam', note: 'Useful for threat review' },
  { path: '[Gmail]/All Mail', label: 'All Mail', note: 'Contains every label' },
]

const ALL_MAIL = '[Gmail]/All Mail'

const SETUP_STEPS = [
  { title: 'Turn on IMAP in Gmail', body: 'Gmail → Settings → See all settings → Forwarding and POP/IMAP → Enable IMAP.', href: 'https://mail.google.com/mail/u/0/#settings/fwdandpop' },
  { title: 'Use Google sign-in, or an app password', body: 'Google sign-in needs no password. For an app password, turn on 2-Step Verification first.', href: 'https://myaccount.google.com/apppasswords' },
  { title: 'Workspace: allow the OAuth app', body: 'In the Admin console, trust the OAuth client and allow IMAP for the organisational unit.', href: 'https://admin.google.com/ac/owl/list?tab=configuredApps' },
]

/**
 * Gmail- and Google Workspace-specific settings: Google sign-in readiness, the
 * labels each Gmail mailbox syncs, and the setup checklist. Generic mailbox
 * preferences live in Mailbox settings so nothing is edited in two places.
 */
export function GmailSettingsPanel({ onNotice }: { onNotice: (message: string) => void }) {
  const { data, error, isLoading, mutate } = useSWR<AccountsSettingsResponse>(ACCOUNTS_KEY, apiFetch)
  const [origin, setOrigin] = useState('')
  useEffect(() => setOrigin(window.location.origin), [])

  if (isLoading) return <Card><Loading label="Loading Gmail settings" /></Card>
  if (error) return <ErrorNotice message={error.message} onRetry={() => mutate()} />

  const google = data?.oauth.google ?? { configured: false, missing: [] }
  const canConfigure = Boolean(data?.canConfigure)
  const gmailAccounts = (data?.accounts ?? []).filter(isGmail)
  const redirectUri = `${origin}/api/email-intelligence/oauth/callback`

  function connectGoogle() {
    window.location.href = `/api/email-intelligence/oauth/start${buildQuery({ provider: 'google', preset: 'gmail' })}`
  }

  async function copyRedirect() {
    await navigator.clipboard.writeText(redirectUri).catch(() => null)
    onNotice('Redirect URI copied.')
  }

  return (
    <div className="flex flex-col gap-5">
      <Card>
        <CardHeader
          title="Google sign-in"
          subtitle="Sign in with Google so no Gmail password is stored"
          icon={KeyRound}
          action={google.configured
            ? <Badge tone="success"><CheckCircle2 className="size-3" />Configured</Badge>
            : <Badge tone="warning"><AlertTriangle className="size-3" />Not configured</Badge>}
        />
        <div className="flex flex-col gap-4 p-5">
          {!google.configured && google.missing.length > 0 && (
            <div className="flex flex-col gap-2 rounded-lg border border-amber-200 bg-amber-50/60 p-3.5">
              <p className="text-xs font-semibold text-amber-900">Add these environment variables in Vars to turn on Google sign-in:</p>
              <div className="flex flex-wrap gap-1.5">
                {google.missing.map((name) => <code key={name} className="rounded bg-white px-2 py-0.5 font-mono text-[11px] text-amber-900 ring-1 ring-amber-200">{name}</code>)}
              </div>
            </div>
          )}
          <div className="flex flex-col gap-1.5">
            <span className="text-[11px] font-semibold text-slate-600">Authorised redirect URI</span>
            <div className="flex gap-2">
              <code className="flex h-10 min-w-0 flex-1 items-center truncate rounded-lg border border-slate-200 bg-slate-50 px-3 font-mono text-[11px] text-[#173a5b]">{redirectUri}</code>
              <Button onClick={copyRedirect} title="Copy redirect URI"><Copy className="size-3.5" /><span className="sr-only sm:not-sr-only">Copy</span></Button>
            </div>
            <span className="text-[11px] text-slate-400">Add this to the OAuth client in Google Cloud Console → APIs & Services → Credentials.</span>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <Button variant="primary" onClick={connectGoogle} disabled={!canConfigure || !google.configured}>
              <Mail className="size-3.5" />Connect a Gmail account
            </Button>
            <span className="text-[11px] text-slate-400">Requests the https://mail.google.com/ scope for IMAP and SMTP.</span>
          </div>
        </div>
      </Card>

      <Card>
        <CardHeader title="Gmail mailboxes" subtitle="Choose which Gmail labels each mailbox syncs" icon={Tags} />
        {gmailAccounts.length === 0
          ? <Empty icon={Mail} title="No Gmail mailboxes yet" body="Connect a Gmail or Google Workspace account and its label settings appear here." />
          : (
            <ul className="flex flex-col divide-y divide-slate-100" role="list">
              {gmailAccounts.map((account) => (
                <GmailAccountRow
                  key={`${account.id}:${account.updatedAt}`}
                  account={account}
                  canConfigure={canConfigure}
                  googleConfigured={google.configured}
                  onNotice={onNotice}
                  onSaved={() => mutate()}
                />
              ))}
            </ul>
          )}
      </Card>

      <Card>
        <CardHeader title="Setup checklist" subtitle="What Gmail needs before a mailbox can connect" icon={CheckCircle2} />
        <ol className="flex flex-col divide-y divide-slate-100">
          {SETUP_STEPS.map((step, index) => (
            <li key={step.title} className="flex items-start gap-3 px-5 py-4">
              <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-[#08233f] text-[10px] font-semibold text-white">{index + 1}</span>
              <div className="flex min-w-0 flex-1 flex-col gap-1">
                <span className="text-xs font-semibold text-[#102d4b]">{step.title}</span>
                <span className="text-xs leading-5 text-slate-500">{step.body}</span>
              </div>
              <a href={step.href} target="_blank" rel="noreferrer" className="flex shrink-0 items-center gap-1 text-[11px] font-semibold text-primary hover:underline">
                Open<ExternalLink className="size-3" /><span className="sr-only">{step.title} (opens in a new tab)</span>
              </a>
            </li>
          ))}
        </ol>
      </Card>
    </div>
  )
}

function GmailAccountRow({ account, canConfigure, googleConfigured, onNotice, onSaved }: {
  account: MailboxAccount
  canConfigure: boolean
  googleConfigured: boolean
  onNotice: (message: string) => void
  onSaved: () => void
}) {
  const [labels, setLabels] = useState<string[]>(account.syncFolders?.length ? account.syncFolders : ['INBOX'])
  const [saving, setSaving] = useState(false)
  const usesOAuth = account.authMode.startsWith('oauth')
  const dirty = [...labels].sort().join('|') !== [...(account.syncFolders?.length ? account.syncFolders : ['INBOX'])].sort().join('|')
  const overlapsAllMail = labels.includes(ALL_MAIL) && labels.length > 1

  function toggle(path: string) {
    setLabels((current) => current.includes(path) ? current.filter((l) => l !== path) : [...current, path])
  }

  async function save() {
    if (!labels.length) { onNotice('Select at least one label.'); return }
    setSaving(true)
    const result = await apiSend(`/api/email-intelligence/accounts/${account.id}`, 'PATCH', { syncFolders: labels })
    setSaving(false)
    if (!result.ok) { onNotice(result.error ?? 'Unable to save Gmail labels.'); return }
    onNotice(`Gmail labels saved for ${account.emailAddress}.`)
    onSaved()
  }

  function reauthorize() {
    window.location.href = `/api/email-intelligence/oauth/start${buildQuery({ provider: 'google', accountId: account.id })}`
  }

  return (
    <li className="flex flex-col gap-4 px-5 py-4">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div className="flex min-w-0 flex-col gap-1">
          <span className="truncate text-sm font-semibold text-[#102d4b]">{account.emailAddress}</span>
          <span className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-400">
            <Badge tone={statusTone(account.connectionStatus)}>{titleCase(account.connectionStatus)}</Badge>
            <Badge tone={usesOAuth ? 'success' : 'neutral'}>{usesOAuth ? 'Google sign-in' : 'App password'}</Badge>
            <span>{account.provider} · last sync {account.lastSyncedAt ? formatRelative(account.lastSyncedAt) : 'never'}</span>
          </span>
        </div>
        <Button onClick={reauthorize} disabled={!canConfigure || !googleConfigured} title={googleConfigured ? undefined : 'Google sign-in is not configured'}>
          <RefreshCw className="size-3.5" />{usesOAuth ? 'Re-authorize' : 'Switch to Google sign-in'}
        </Button>
      </div>

      {account.syncError && (
        <p className="flex items-start gap-2 rounded-lg bg-rose-50 px-3 py-2 text-[11px] leading-5 text-rose-800">
          <XCircle className="mt-0.5 size-3.5 shrink-0" />{account.syncError}
        </p>
      )}

      <fieldset disabled={!canConfigure} className="flex flex-col gap-3">
        <legend className="sr-only">Gmail labels to sync for {account.emailAddress}</legend>
        <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
          {GMAIL_LABELS.map((item) => {
            const checked = labels.includes(item.path)
            return (
              <label key={item.path} className={`flex cursor-pointer items-start gap-2.5 rounded-lg border px-3 py-2.5 transition ${checked ? 'border-cyan-300 bg-cyan-50' : 'border-slate-200 hover:bg-slate-50'}`}>
                <input type="checkbox" checked={checked} onChange={() => toggle(item.path)} className="mt-0.5 size-3.5 accent-[#08233f]" />
                <span className="flex flex-col gap-0.5">
                  <span className="text-xs font-semibold text-[#102d4b]">{item.label}</span>
                  <span className="text-[10px] text-slate-400">{item.note || item.path}</span>
                </span>
              </label>
            )
          })}
        </div>

        {overlapsAllMail && (
          <p className="flex items-start gap-2 rounded-lg bg-amber-50 px-3 py-2 text-[11px] leading-5 text-amber-900">
            <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
            All Mail already contains every other label. Syncing it alongside other labels downloads the same messages twice; duplicates are skipped, but sync takes longer. Choose All Mail on its own, or the specific labels.
          </p>
        )}

        <div className="flex justify-end">
          <Button variant="primary" onClick={save} disabled={!dirty || saving}>
            {saving && <LoaderCircle className="size-3.5 animate-spin" />}Save labels
          </Button>
        </div>
      </fieldset>
    </li>
  )
}
