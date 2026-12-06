'use client'

import { useCallback, useEffect, useState } from 'react'
import { useAccount } from '@/components/account/account-provider'
import { MyProfilePage } from '@/components/account/my-profile'
import { api, Badge, Button, Card, Field, fmtMoney, inputClass, Message, Table, Td } from './ui'

type Profile = Record<string, string | number | boolean | null>
type Data = {
  organization: Profile
  canEdit: boolean
  usage: { users: { used: number; limit: number | null }; companies: number; maxCompanies: number | null; storage: string | null; storageMb: number | null; storageBytes: number }
  invoices: Array<{ invoiceNumber: string; total: number; status: string; dueAt: string; periodStart: string; periodEnd: string }>
}

const FIELDS: Array<[string, string]> = [['name', 'Organisation name'], ['registrationNumber', 'Registration number'], ['gstin', 'GSTIN'], ['pan', 'PAN'], ['contactPerson', 'Contact person'], ['email', 'Email'], ['mobile', 'Mobile'], ['website', 'Website'], ['address', 'Address'], ['city', 'City'], ['state', 'State'], ['pinCode', 'PIN code'], ['country', 'Country']]

/** Settings of the signed-in user's organisation: profile, subscription, usage, own password. */
export function OrganizationSettings() {
  const { t, menu } = useAccount()
  const [data, setData] = useState<Data | null>(null)
  const [form, setForm] = useState<Profile>({})
  const [message, setMessage] = useState<{ tone: 'error' | 'ok'; text: string } | null>(null)
  const load = useCallback(async () => {
    const result = await api<Data>('/api/organization/profile')
    if (!result.ok) { setMessage({ tone: 'error', text: result.data.error ?? 'Could not load.' }); return }
    setData(result.data)
    setForm(result.data.organization)
  }, [])
  useEffect(() => { void load() }, [load])
  const save = async () => {
    const json = Object.fromEntries(FIELDS.map(([key]) => [key, form[key] ?? '']))
    const result = await api('/api/organization/profile', { method: 'PATCH', json })
    setMessage(result.ok ? { tone: 'ok', text: 'Profile saved.' } : { tone: 'error', text: result.data.error ?? 'Could not save.' })
    if (result.ok) await load()
  }
  if (!data) return <div className="p-7">{message ? <Message tone={message.tone}>{message.text}</Message> : 'Loading…'}</div>
  const o = data.organization
  const storageUsedMb = Math.round(data.usage.storageBytes / 1048576)
  return (
    <div className="mx-auto flex max-w-[1200px] flex-col gap-5 px-4 py-7 sm:px-7">
      <div><h1 className="text-2xl font-semibold text-[#102d4b]">{menu('Settings')}</h1><p className="text-sm text-slate-500">Organisation #{String(o.orgNumber)} · {String(o.code)}</p></div>
      <section aria-labelledby="my-profile-heading" className="flex flex-col gap-3">
        <div><h2 id="my-profile-heading" className="text-lg font-semibold text-[#102d4b]">{t('profile.title')}</h2><p className="text-xs text-slate-500">{t('profile.intro')}</p></div>
        <MyProfilePage compact />
      </section>
      <h2 className="mt-2 text-lg font-semibold text-[#102d4b]">Organisation</h2>
      <div className="grid gap-5 lg:grid-cols-2">
        <Card title="Subscription">
          <div className="flex flex-col gap-1 text-sm">
            <div>Plan: <b>{String(o.plan ?? '—')}</b> {o.isFree ? '(free)' : `· ${String(o.billingCycle)}`}</div>
            <div>Status: <Badge value={String(o.status)} /></div>
            <div>From {String(o.subscriptionStart ?? '—')} {o.isFree ? '' : `to ${String(o.subscriptionExpiry ?? '—')}`}</div>
            <p className="mt-2 text-xs text-slate-500">To change the plan or renew, contact the platform administrator.</p>
          </div>
        </Card>
        <Card title="Usage">
          <div className="flex flex-col gap-2 text-sm">
            <div>Active users: <b>{data.usage.users.used}</b> / {data.usage.users.limit ?? 'unlimited'}</div>
            <div>Companies: <b>{data.usage.companies}</b> / {data.usage.maxCompanies ?? 'unlimited'}</div>
            <div>Database: <b>{data.usage.storage ?? '—'}</b>{data.usage.storageMb ? ` of ${data.usage.storageMb} MB` : ''}</div>
            {data.usage.storageMb && storageUsedMb > data.usage.storageMb * 0.8 && <Message tone="error">Storage is above 80% of the plan limit.</Message>}
          </div>
        </Card>
      </div>
      <Card title="Organisation profile" actions={data.canEdit && <Button onClick={save}>Save profile</Button>}>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {FIELDS.map(([key, label]) => <Field key={key} label={label}><input className={inputClass} disabled={!data.canEdit} value={String(form[key] ?? '')} onChange={(e) => setForm({ ...form, [key]: e.target.value })} /></Field>)}
        </div>
        {!data.canEdit && <p className="mt-3 text-xs text-slate-500">Only the Organisation Administrator (or a user with Manage settings) can change the profile.</p>}
        {message && <div className="mt-3"><Message tone={message.tone}>{message.text}</Message></div>}
      </Card>
      <Card title="Subscription invoices">
        <Table head={['Invoice', 'Period', 'Total', 'Status', 'Due']} empty={!data.invoices.length}>
          {data.invoices.map((i) => <tr key={i.invoiceNumber}><Td>{i.invoiceNumber}</Td><Td>{i.periodStart} → {i.periodEnd}</Td><Td>{fmtMoney(i.total)}</Td><Td><Badge value={i.status} /></Td><Td>{i.dueAt}</Td></tr>)}
        </Table>
      </Card>
    </div>
  )
}
