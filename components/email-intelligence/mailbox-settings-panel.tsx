'use client'

import { useState, type FormEvent } from 'react'
import useSWR from 'swr'
import { Inbox, LoaderCircle, Mail, Save, Star } from 'lucide-react'
import {
  Badge, Button, Card, CardHeader, Empty, ErrorNotice, Field, Loading, inputClass, statusTone, titleCase,
} from './primitives'
import { apiFetch, apiSend, formatRelative, type MailboxAccount } from './types'

export type AccountsSettingsResponse = {
  accounts: MailboxAccount[]
  canConfigure: boolean
  oauth: Record<'google' | 'microsoft', { configured: boolean; missing: string[] }>
}

export const ACCOUNTS_KEY = '/api/email-intelligence/accounts'

export const SYNC_FREQUENCIES = [
  { value: 5, label: 'Every 5 minutes' },
  { value: 15, label: 'Every 15 minutes' },
  { value: 30, label: 'Every 30 minutes' },
  { value: 60, label: 'Hourly' },
  { value: 240, label: 'Every 4 hours' },
  { value: 1440, label: 'Daily' },
]

const PERMISSION_MODES = ['owner_only', 'department', 'company', 'admin']

/**
 * Per-mailbox preferences: identity, sync cadence, folders, visibility and the
 * default sender. Connecting and testing a mailbox stays in the Mailboxes view;
 * this panel only edits mailboxes that already exist.
 */
export function MailboxSettingsPanel({ onNotice, providerFilter, emptyBody }: {
  onNotice: (message: string) => void
  providerFilter?: (account: MailboxAccount) => boolean
  emptyBody?: string
}) {
  const { data, error, isLoading, mutate } = useSWR<AccountsSettingsResponse>(ACCOUNTS_KEY, apiFetch)
  const accounts = (data?.accounts ?? []).filter(providerFilter ?? (() => true))
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const selected = accounts.find((a) => a.id === selectedId) ?? accounts[0]

  if (isLoading) return <Card><Loading label="Loading mailboxes" /></Card>
  if (error) return <ErrorNotice message={error.message} onRetry={() => mutate()} />
  if (!selected) {
    return (
      <Card>
        <Empty icon={Inbox} title="No mailboxes to configure" body={emptyBody ?? 'Connect a mailbox from the Mailboxes view first, then its settings appear here.'} />
      </Card>
    )
  }

  return (
    <div className="flex flex-col gap-5 lg:flex-row">
      <Card className="lg:w-72 lg:shrink-0">
        <CardHeader title="Mailboxes" subtitle={`${accounts.length} configured`} icon={Mail} />
        <ul className="flex flex-col p-2" role="list">
          {accounts.map((account) => {
            const active = account.id === selected.id
            return (
              <li key={account.id}>
                <button
                  type="button"
                  onClick={() => setSelectedId(account.id)}
                  aria-current={active ? 'true' : undefined}
                  className={`flex w-full flex-col gap-1 rounded-lg px-3 py-2.5 text-left transition ${active ? 'bg-cyan-50 ring-1 ring-cyan-200' : 'hover:bg-slate-50'}`}
                >
                  <span className="flex items-center gap-1.5 truncate text-xs font-semibold text-[#102d4b]">
                    {account.isDefault && <Star className="size-3 shrink-0 fill-amber-400 text-amber-400" aria-label="Default sender" />}
                    <span className="truncate">{account.emailAddress}</span>
                  </span>
                  <span className="flex items-center gap-1.5">
                    <Badge tone={statusTone(account.connectionStatus)}>{titleCase(account.connectionStatus)}</Badge>
                    <span className="text-[10px] text-slate-400">{account.provider}</span>
                  </span>
                </button>
              </li>
            )
          })}
        </ul>
      </Card>

      <MailboxSettingsForm
        key={selected.id}
        account={selected}
        canConfigure={Boolean(data?.canConfigure)}
        onNotice={onNotice}
        onSaved={() => mutate()}
      />
    </div>
  )
}

function MailboxSettingsForm({ account, canConfigure, onNotice, onSaved }: {
  account: MailboxAccount
  canConfigure: boolean
  onNotice: (message: string) => void
  onSaved: () => void
}) {
  const [folders, setFolders] = useState<string[]>(account.syncFolders?.length ? account.syncFolders : ['INBOX'])
  const [newFolder, setNewFolder] = useState('')
  const [saving, setSaving] = useState(false)
  const [settingDefault, setSettingDefault] = useState(false)
  const availableFolders = Array.from(new Set([...(account.diagnostics?.folders ?? []), ...folders]))

  function toggleFolder(folder: string) {
    setFolders((current) => current.includes(folder) ? current.filter((f) => f !== folder) : [...current, folder])
  }

  function addFolder() {
    const value = newFolder.trim()
    if (!value || folders.includes(value)) return
    setFolders((current) => [...current, value])
    setNewFolder('')
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!folders.length) { onNotice('Select at least one folder to sync.'); return }
    const form = new FormData(event.currentTarget)
    setSaving(true)
    const result = await apiSend(`/api/email-intelligence/accounts/${account.id}`, 'PATCH', {
      displayName: String(form.get('displayName') ?? ''),
      syncFrequencyMinutes: Number(form.get('syncFrequencyMinutes')),
      permissionMode: String(form.get('permissionMode')),
      isActive: form.get('isActive') === 'on',
      syncFolders: folders,
    })
    setSaving(false)
    if (!result.ok) { onNotice(result.error ?? 'Unable to save mailbox settings.'); return }
    onNotice(`Settings saved for ${account.emailAddress}.`)
    onSaved()
  }

  async function makeDefault() {
    setSettingDefault(true)
    const result = await apiSend(`/api/email-intelligence/accounts/${account.id}/default`, 'POST')
    setSettingDefault(false)
    if (!result.ok) { onNotice(result.error ?? 'Unable to set the default mailbox.'); return }
    onNotice(`${account.emailAddress} is now the default sender.`)
    onSaved()
  }

  return (
    <Card className="min-w-0 flex-1">
      <CardHeader
        title={account.displayName || account.emailAddress}
        subtitle={`${account.provider} · ${titleCase(account.authMode)} · last sync ${account.lastSyncedAt ? formatRelative(account.lastSyncedAt) : 'never'}`}
        icon={Mail}
        action={account.isDefault
          ? <Badge tone="success"><Star className="size-3" />Default sender</Badge>
          : (
            <Button onClick={makeDefault} disabled={!canConfigure || settingDefault}>
              {settingDefault ? <LoaderCircle className="size-3.5 animate-spin" /> : <Star className="size-3.5" />}Make default
            </Button>
          )}
      />

      <form onSubmit={save} className="flex flex-col gap-6 p-5">
        <fieldset disabled={!canConfigure} className="flex flex-col gap-6">
          <section className="flex flex-col gap-4">
            <h3 className="text-[11px] font-semibold tracking-wide text-slate-400 uppercase">Identity</h3>
            <div className="grid gap-4 md:grid-cols-2">
              <Field label="Display name" hint="Shown as the sender name on outgoing mail">
                <input name="displayName" defaultValue={account.displayName} maxLength={160} className={inputClass} />
              </Field>
              <Field label="Email address" hint="Change the address by reconnecting the mailbox">
                <input value={account.emailAddress} readOnly className={`${inputClass} bg-slate-50`} />
              </Field>
            </div>
          </section>

          <section className="flex flex-col gap-4">
            <h3 className="text-[11px] font-semibold tracking-wide text-slate-400 uppercase">Sync & visibility</h3>
            <div className="grid gap-4 md:grid-cols-2">
              <Field label="Sync frequency">
                <select name="syncFrequencyMinutes" defaultValue={account.syncFrequencyMinutes} className={inputClass}>
                  {SYNC_FREQUENCIES.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
                </select>
              </Field>
              <Field label="Who can read this mailbox">
                <select name="permissionMode" defaultValue={account.permissionMode} className={inputClass}>
                  {PERMISSION_MODES.map((mode) => <option key={mode} value={mode}>{titleCase(mode)}</option>)}
                </select>
              </Field>
            </div>
            <label className="flex items-center gap-2.5 text-xs text-slate-600">
              <input type="checkbox" name="isActive" defaultChecked={account.isActive} className="size-4 accent-[#08233f]" />
              Sync enabled — clear this to pause sync without disconnecting
            </label>
          </section>

          <section className="flex flex-col gap-3">
            <div className="flex flex-col gap-1">
              <h3 className="text-[11px] font-semibold tracking-wide text-slate-400 uppercase">Folders to sync</h3>
              <p className="text-xs leading-5 text-slate-500">
                {account.diagnostics?.folders?.length
                  ? 'Folders found on the server during the last connection test.'
                  : 'Run a connection test in Mailboxes to list the server folders, or add one by name.'}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              {availableFolders.map((folder) => {
                const checked = folders.includes(folder)
                return (
                  <label key={folder} className={`flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-1.5 text-[11px] font-medium transition ${checked ? 'border-cyan-300 bg-cyan-50 text-[#102d4b]' : 'border-slate-200 text-slate-500 hover:bg-slate-50'}`}>
                    <input type="checkbox" checked={checked} onChange={() => toggleFolder(folder)} className="size-3.5 accent-[#08233f]" />
                    {folder}
                  </label>
                )
              })}
            </div>
            <div className="flex gap-2">
              <input
                value={newFolder}
                onChange={(e) => setNewFolder(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key !== 'Enter' || e.nativeEvent.isComposing || e.keyCode === 229) return
                  e.preventDefault()
                  addFolder()
                }}
                placeholder="Add folder by name, e.g. Archive"
                aria-label="Folder name"
                className={`${inputClass} min-w-0 flex-1`}
              />
              <Button onClick={addFolder}>Add</Button>
            </div>
          </section>
        </fieldset>

        <div className="flex items-center justify-end gap-3 border-t border-slate-100 pt-4">
          {!canConfigure && <span className="text-[11px] text-slate-400">Read-only for your role</span>}
          <Button type="submit" variant="primary" disabled={!canConfigure || saving}>
            {saving ? <LoaderCircle className="size-3.5 animate-spin" /> : <Save className="size-3.5" />}Save mailbox settings
          </Button>
        </div>
      </form>
    </Card>
  )
}
