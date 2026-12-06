'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { Activity, Building2, CreditCard, FileClock, LayoutDashboard, Mail, Package, Plus, RefreshCw, Settings2, X } from 'lucide-react'
import { SignOutButton } from '@/components/sign-out-button'
import { useAccount } from '@/components/account/account-provider'
import { MyAvatar } from '@/components/account/avatar'
import { MyProfilePage } from '@/components/account/my-profile'
import { HelpAssistant } from '@/components/help/help-assistant'
import { exportRows } from './export'
import { SmtpForm } from './smtp-form'
import { SystemHealth } from './system-health'
import { api, Badge, Button, Card, Field, fmtDate, fmtMoney, inputClass, Message, Table, Td } from './ui'

type Tab = 'Dashboard' | 'Organisations' | 'Plans' | 'Billing' | 'Email' | 'System health' | 'Audit' | 'Settings'
const TABS: Array<[Tab, typeof LayoutDashboard]> = [['Dashboard', LayoutDashboard], ['Organisations', Building2], ['Plans', Package], ['Billing', CreditCard], ['Email', Mail], ['System health', Activity], ['Audit', FileClock], ['Settings', Settings2]]

type Plan = { id: string; code: string; name: string; description: string; isFree: boolean; priceMonthly: number; priceYearly: number; taxPercent: number; trialDays: number; maxCompanies: number | null; maxUsers: number | null; storageMb: number | null; isActive: boolean; sortOrder: number; organizations: number }
type OrgRow = { id: string; orgNumber: number; code: string; name: string; gstin: string | null; email: string | null; city: string | null; state: string | null; status: string; provisioningStatus: string; provisioningError: string | null; planCode: string | null; planName: string | null; isFree: boolean; billingCycle: string; subscriptionStart: string | null; subscriptionExpiry: string | null; activeUsers: number; maxUsers: number | null; adminEmail: string | null; createdAt: string }

/** Root Administrator console: platform-wide, master database only. */
export function RootConsole({ user }: { user: { name: string; email: string } }) {
  const [tab, setTab] = useState<Tab>('Dashboard')
  const { profile, t, menu } = useAccount()
  const [plans, setPlans] = useState<Plan[]>([])
  const loadPlans = useCallback(async () => {
    const result = await api<{ plans: Plan[] }>('/api/root/plans')
    if (result.ok) setPlans(result.data.plans)
  }, [])
  useEffect(() => { void loadPlans() }, [loadPlans])

  return (
    <div className="min-h-screen bg-[#f5f9fc]">
      <header className="sticky top-0 z-20 flex h-16 items-center gap-4 border-b border-slate-200 bg-white px-5">
        <div className="text-sm font-bold tracking-[0.12em] text-[#08233f]">VANTACORE<span className="text-cyan-500">AI</span> <span className="ml-2 rounded bg-[#08233f] px-2 py-0.5 text-[10px] tracking-normal text-white">Root Admin</span></div>
        <nav className="flex flex-1 flex-wrap gap-1 overflow-x-auto">{TABS.map(([name, Icon]) => <button key={name} data-nav={name} aria-current={tab === name ? 'page' : undefined} onClick={() => setTab(name)} className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold ${tab === name ? 'bg-cyan-50 text-cyan-800' : 'text-slate-500 hover:bg-slate-50'}`}><Icon className="size-3.5" />{menu(name)}</button>)}</nav>
        <button onClick={() => setTab('Settings')} title={t('shell.myProfile')} aria-label={t('shell.myProfile')} className="flex items-center gap-2 rounded-xl px-2 py-1 text-left hover:bg-slate-50">
          <span className="hidden text-right text-xs sm:block"><span className="block font-semibold text-[#102d4b]">{profile.name || user.name}</span><span className="block text-slate-400">{t('role.root')}</span></span>
          <MyAvatar size={34} />
        </button>
        <SignOutButton compact />
      </header>
      <main className="mx-auto max-w-[1500px] p-5">
        {tab === 'Dashboard' && <Dashboard onOpen={() => setTab('Organisations')} />}
        {tab === 'Organisations' && <Organisations plans={plans} />}
        {tab === 'Plans' && <Plans plans={plans} reload={loadPlans} />}
        {tab === 'Billing' && <Billing />}
        {tab === 'Email' && <SmtpForm endpoint="/api/root/smtp" title="Platform email server (default for every organisation)" note="Used for platform mails and by every organisation that has not saved its own SMTP server." />}
        {tab === 'System health' && <SystemHealth />}
        {tab === 'Audit' && <Audit />}
        {tab === 'Settings' && <MyProfilePage />}
      </main>
      <HelpAssistant audience="root" userKey={user.email} />
    </div>
  )
}

// ------------------------------------------------------------------ dashboard

type Overview = {
  organizations: Record<string, number>; users: Record<string, number>; logins: Record<string, number>; billing: Record<string, string | number>
  plans: Array<{ code: string; name: string; organizations: number }>; expiring: Array<{ id: string; name: string; orgNumber: number; expiry: string; plan: string }>
  failedLogins: Array<{ email: string; attempts: number; lastAt: string }>; recent: Array<{ action: string; actor: string; target: string | null; organization: string | null; createdAt: string }>; storage: string | null
}

function Stat({ label, value, detail }: { label: string; value: string | number; detail?: string }) {
  return <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm"><div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">{label}</div><div className="mt-1 text-2xl font-semibold text-[#102d4b]">{value}</div>{detail && <div className="mt-1 text-[11px] text-slate-500">{detail}</div>}</div>
}

function Dashboard({ onOpen }: { onOpen: () => void }) {
  const [data, setData] = useState<Overview | null>(null)
  const [error, setError] = useState('')
  useEffect(() => { void api<Overview>('/api/root/overview').then((r) => r.ok ? setData(r.data) : setError(r.data.error ?? 'Could not load.')) }, [])
  if (error) return <Message tone="error">{error}</Message>
  if (!data) return <p className="text-sm text-slate-500">Loading…</p>
  const o = data.organizations
  return (
    <div className="flex flex-col gap-5">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-6">
        <Stat label="Organisations" value={o.total} detail={`${o.active} active · ${o.pending} pending`} />
        <Stat label="Suspended / inactive" value={o.suspended + o.inactive} />
        <Stat label="Setup failed" value={o.provisioningFailed} />
        <Stat label="Users" value={data.users.total ?? 0} detail={`${data.users.active ?? 0} active`} />
        <Stat label="Logins (24 h)" value={data.logins.ok ?? 0} detail={`${data.logins.failed ?? 0} failed`} />
        <Stat label="Database storage" value={data.storage ?? '—'} />
        <Stat label="Collected" value={fmtMoney(data.billing.collected)} />
        <Stat label="Outstanding" value={fmtMoney(data.billing.outstanding)} detail={`${data.billing.overdue} overdue invoice(s)`} />
        <Stat label="Expired" value={o.expired} />
        <Stat label="Expiring in 30 days" value={o.expiringSoon} />
      </div>
      <div className="grid gap-5 lg:grid-cols-3">
        <Card title="Organisations by plan">{data.plans.map((plan) => <div key={plan.code} className="flex justify-between border-b border-slate-50 py-1.5 text-xs"><span>{plan.name}</span><b>{plan.organizations}</b></div>)}</Card>
        <Card title="Renewals due" actions={<Button variant="secondary" onClick={onOpen}>Organisations</Button>}>{data.expiring.length ? data.expiring.map((row) => <div key={row.id} className="flex justify-between border-b border-slate-50 py-1.5 text-xs"><span>#{row.orgNumber} {row.name} · {row.plan}</span><b>{row.expiry}</b></div>) : <p className="text-xs text-slate-400">None in the next 30 days.</p>}</Card>
        <Card title="Failed logins (24 h)">{data.failedLogins.length ? data.failedLogins.map((row) => <div key={row.email} className="flex justify-between border-b border-slate-50 py-1.5 text-xs"><span>{row.email}</span><b>{row.attempts}</b></div>) : <p className="text-xs text-slate-400">None.</p>}</Card>
      </div>
      <Card title="Recent platform activity">
        <Table head={['When', 'Action', 'By', 'Organisation', 'Target']} empty={!data.recent.length}>
          {data.recent.map((row, i) => <tr key={i}><Td>{fmtDate(row.createdAt)}</Td><Td>{row.action}</Td><Td>{row.actor}</Td><Td>{row.organization ?? '—'}</Td><Td>{row.target ?? ''}</Td></tr>)}
        </Table>
      </Card>
    </div>
  )
}

// ------------------------------------------------------------------ organisations

const ORG_COLUMNS: Array<[string, string]> = [['orgNumber', 'Org #'], ['code', 'Code'], ['name', 'Name'], ['planName', 'Plan'], ['billingCycle', 'Billing'], ['status', 'Status'], ['provisioningStatus', 'Setup'], ['subscriptionExpiry', 'Expiry'], ['activeUsers', 'Active users'], ['maxUsers', 'User limit'], ['adminEmail', 'Administrator'], ['gstin', 'GSTIN'], ['city', 'City'], ['state', 'State']]

function Organisations({ plans }: { plans: Plan[] }) {
  const [rows, setRows] = useState<OrgRow[]>([])
  const [total, setTotal] = useState(0)
  const [filters, setFilters] = useState({ q: '', status: '', plan: '', sort: 'number', dir: 'asc', page: 1 })
  const [creating, setCreating] = useState(false)
  const [openId, setOpenId] = useState<string | null>(null)
  const [error, setError] = useState('')
  const query = useMemo(() => new URLSearchParams(Object.entries({ ...filters, page: String(filters.page), pageSize: '25' }).filter(([, v]) => v !== '')).toString(), [filters])
  const load = useCallback(async () => {
    const result = await api<{ rows: OrgRow[]; total: number }>(`/api/root/organizations?${query}`)
    if (!result.ok) { setError(result.data.error ?? 'Could not load.'); return }
    setRows(result.data.rows); setTotal(result.data.total); setError('')
  }, [query])
  useEffect(() => { void load() }, [load])
  const exportAll = async (kind: 'xlsx' | 'pdf') => {
    const params = new URLSearchParams(query); params.set('pageSize', '500'); params.set('page', '1')
    const result = await api<{ rows: OrgRow[] }>(`/api/root/organizations?${params}`)
    if (result.ok) await exportRows(kind, 'organisations', 'Organisations', ORG_COLUMNS, result.data.rows)
  }
  const sortBy = (sort: string) => setFilters((f) => ({ ...f, sort, dir: f.sort === sort && f.dir === 'asc' ? 'desc' : 'asc', page: 1 }))
  const pages = Math.max(1, Math.ceil(total / 25))
  const SortHead = ({ id, label }: { id: string; label: string }) => <button onClick={() => sortBy(id)} className="uppercase">{label}{filters.sort === id ? (filters.dir === 'asc' ? ' ▲' : ' ▼') : ''}</button>

  return (
    <div className="flex flex-col gap-5">
      <Card title={`Organisations (${total})`} actions={<><Button variant="secondary" onClick={() => exportAll('xlsx')}>Excel</Button><Button variant="secondary" onClick={() => exportAll('pdf')}>PDF</Button><Button onClick={() => setCreating(true)}><Plus className="size-3.5" />New organisation</Button></>}>
        <div className="mb-4 grid gap-3 sm:grid-cols-4">
          <input className={inputClass} placeholder="Search name, code, number, email, GSTIN" value={filters.q} onChange={(e) => setFilters({ ...filters, q: e.target.value, page: 1 })} />
          <select className={inputClass} value={filters.status} onChange={(e) => setFilters({ ...filters, status: e.target.value, page: 1 })}><option value="">All statuses</option>{['Pending activation', 'Active', 'Suspended', 'Inactive', 'Archived'].map((s) => <option key={s}>{s}</option>)}</select>
          <select className={inputClass} value={filters.plan} onChange={(e) => setFilters({ ...filters, plan: e.target.value, page: 1 })}><option value="">All plans</option>{plans.map((p) => <option key={p.code} value={p.code}>{p.name}</option>)}</select>
          <Button variant="secondary" onClick={load}><RefreshCw className="size-3.5" />Refresh</Button>
        </div>
        {error && <Message tone="error">{error}</Message>}
        <Table head={[<SortHead key="n" id="number" label="#" />, <SortHead key="name" id="name" label="Organisation" />, <SortHead key="p" id="plan" label="Plan" />, <SortHead key="s" id="status" label="Status" />, 'Setup', <SortHead key="e" id="expiry" label="Expiry" />, 'Users', 'Administrator', '']} empty={!rows.length}>
          {rows.map((row) => (
            <tr key={row.id} className="hover:bg-slate-50">
              <Td>{row.orgNumber}</Td>
              <Td><b>{row.name}</b><span className="block text-[10px] text-slate-400">{row.code}{row.gstin ? ` · ${row.gstin}` : ''}</span></Td>
              <Td>{row.planName ?? '—'}<span className="block text-[10px] text-slate-400">{row.billingCycle}</span></Td>
              <Td><Badge value={row.status} /></Td>
              <Td><Badge value={row.provisioningStatus} /></Td>
              <Td>{row.isFree ? 'Free' : row.subscriptionExpiry ?? '—'}</Td>
              <Td>{row.activeUsers}{row.maxUsers ? ` / ${row.maxUsers}` : ''}</Td>
              <Td>{row.adminEmail ?? '—'}</Td>
              <Td><Button variant="secondary" onClick={() => setOpenId(row.id)}>Manage</Button></Td>
            </tr>
          ))}
        </Table>
        <div className="mt-3 flex items-center justify-end gap-2 text-xs text-slate-500">
          <Button variant="secondary" disabled={filters.page <= 1} onClick={() => setFilters({ ...filters, page: filters.page - 1 })}>Previous</Button>
          Page {filters.page} of {pages}
          <Button variant="secondary" disabled={filters.page >= pages} onClick={() => setFilters({ ...filters, page: filters.page + 1 })}>Next</Button>
        </div>
      </Card>
      {creating && <CreateOrganisation plans={plans} onClose={() => setCreating(false)} onCreated={(id) => { setCreating(false); void load(); setOpenId(id) }} />}
      {openId && <OrganisationPanel id={openId} plans={plans} onClose={() => { setOpenId(null); void load() }} />}
    </div>
  )
}

function Drawer({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <div className="fixed inset-0 z-40 flex justify-end bg-[#08233f]/20" onClick={onClose}>
      <div className="h-full w-full max-w-3xl overflow-y-auto bg-[#f5f9fc] p-5 shadow-xl" onClick={(e) => e.stopPropagation()}>
        <div className="mb-4 flex items-center justify-between"><h2 className="text-base font-bold text-[#102d4b]">{title}</h2><button onClick={onClose} aria-label="Close" className="rounded p-1 text-slate-400 hover:bg-slate-100"><X className="size-5" /></button></div>
        {children}
      </div>
    </div>
  )
}

const emptyOrg = { code: '', name: '', registrationNumber: '', gstin: '', pan: '', address: '', country: 'India', state: '', city: '', pinCode: '', contactPerson: '', email: '', mobile: '', website: '', planCode: 'free', billingCycle: 'yearly', subscriptionStart: '', subscriptionExpiry: '', activateNow: false, adminName: '', adminEmail: '', adminPassword: '' }

function CreateOrganisation({ plans, onClose, onCreated }: { plans: Plan[]; onClose: () => void; onCreated: (id: string) => void }) {
  const [form, setForm] = useState(emptyOrg)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<{ tone: 'error' | 'info'; text: string } | null>(null)
  const plan = plans.find((p) => p.code === form.planCode)
  const set = (key: keyof typeof emptyOrg, value: string | boolean) => setForm((f) => ({ ...f, [key]: value }))
  const submit = async () => {
    setBusy(true)
    setMessage({ tone: 'info', text: 'Creating the organisation and its own database. This can take up to a minute…' })
    const result = await api<{ id: string; provisioned: boolean; error: string | null }>('/api/root/organizations', { method: 'POST', json: { ...form, billingCycle: plan?.isFree ? 'free' : form.billingCycle } })
    setBusy(false)
    if (!result.ok && result.status !== 202) { setMessage({ tone: 'error', text: result.data.error ?? 'Could not create.' }); return }
    if (!result.data.provisioned) window.alert(`The organisation was registered but its database setup failed:\n${result.data.error}\n\nOpen it and use "Retry setup".`)
    onCreated(result.data.id)
  }
  const text = (key: keyof typeof emptyOrg, label: string, props: Record<string, unknown> = {}) => <Field label={label}><input className={inputClass} value={String(form[key])} onChange={(e) => set(key, e.target.value)} {...props} /></Field>
  return (
    <Drawer title="New organisation" onClose={onClose}>
      <form className="flex flex-col gap-5" onSubmit={(e) => { e.preventDefault(); void submit() }}>
        <Card title="Organisation">
          <div className="grid gap-3 sm:grid-cols-2">
            {text('name', 'Organisation name *', { required: true })}
            {text('code', 'Code * (short, unique, e.g. ACME)', { required: true })}
            {text('registrationNumber', 'Registration number')}
            {text('gstin', 'GSTIN')}
            {text('pan', 'PAN')}
            {text('contactPerson', 'Contact person')}
            {text('email', 'Email', { type: 'email' })}
            {text('mobile', 'Mobile')}
            {text('address', 'Address')}
            {text('city', 'City')}
            {text('state', 'State')}
            {text('pinCode', 'PIN code')}
            {text('website', 'Website')}
          </div>
        </Card>
        <Card title="Subscription">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Plan *"><select className={inputClass} value={form.planCode} onChange={(e) => set('planCode', e.target.value)}>{plans.filter((p) => p.isActive).map((p) => <option key={p.code} value={p.code}>{p.name}{p.isFree ? ' (free)' : ` · ${fmtMoney(p.priceYearly)}/year`}</option>)}</select></Field>
            <Field label="Billing cycle"><select className={inputClass} value={plan?.isFree ? 'free' : form.billingCycle} disabled={plan?.isFree} onChange={(e) => set('billingCycle', e.target.value)}>{plan?.isFree ? <option value="free">Free</option> : <><option value="yearly">Yearly</option><option value="monthly">Monthly</option></>}</select></Field>
            {text('subscriptionStart', 'Start date (default today)', { type: 'date' })}
            {!plan?.isFree && text('subscriptionExpiry', 'Expiry (default: one billing cycle)', { type: 'date' })}
          </div>
          {plan && <p className="mt-3 text-xs text-slate-500">{plan.name}: {plan.maxUsers ?? 'unlimited'} users · {plan.maxCompanies ?? 'unlimited'} companies · {plan.storageMb ? `${plan.storageMb} MB` : 'unlimited'} storage</p>}
          <label className="mt-4 flex items-center gap-2 text-xs font-semibold text-slate-700"><input type="checkbox" checked={form.activateNow} onChange={(e) => set('activateNow', e.target.checked)} />Activate now (otherwise it waits in “Pending activation” until you activate it)</label>
        </Card>
        <Card title="Organisation Administrator">
          <div className="grid gap-3 sm:grid-cols-3">
            {text('adminName', 'Name *', { required: true })}
            {text('adminEmail', 'Email (login) *', { required: true, type: 'email' })}
            <Field label="Temporary password *" hint="Must be changed at first sign-in."><input className={inputClass} type="password" autoComplete="new-password" value={form.adminPassword} onChange={(e) => set('adminPassword', e.target.value)} required minLength={8} /></Field>
          </div>
        </Card>
        {message && <Message tone={message.tone}>{message.text}</Message>}
        <div className="flex gap-2"><Button type="submit" disabled={busy}>{busy ? 'Creating…' : 'Create organisation'}</Button><Button variant="secondary" onClick={onClose}>Cancel</Button></div>
      </form>
    </Drawer>
  )
}

type OrgDetail = {
  organization: Record<string, string | number | boolean | null>
  members: Array<{ email: string; name: string; role: string; status: string; isOwner: boolean; mustChangePassword: boolean; lastLogin: string | null }>
  events: Array<{ step: string; status: string; message: string | null; createdAt: string }>
  invoices: Array<{ id: string; invoiceNumber: string; total: number; status: string; dueAt: string }>
  audit: Array<{ action: string; actor: string; target: string | null; createdAt: string; detail: unknown }>
  usage: { users: { used: number; limit: number | null }; companies: number | null; maxCompanies: number | null; databaseSize: string | null; storageMb: number | null }
}

function OrganisationPanel({ id, plans, onClose }: { id: string; plans: Plan[]; onClose: () => void }) {
  const [data, setData] = useState<OrgDetail | null>(null)
  const [message, setMessage] = useState<{ tone: 'error' | 'ok' | 'info'; text: string } | null>(null)
  const [sub, setSub] = useState({ planCode: '', billingCycle: 'yearly', subscriptionStart: '', subscriptionExpiry: '' })
  const [section, setSection] = useState<'overview' | 'email' | 'data'>('overview')
  const load = useCallback(async () => {
    const result = await api<OrgDetail>(`/api/root/organizations/${id}`)
    if (!result.ok) { setMessage({ tone: 'error', text: result.data.error ?? 'Could not load.' }); return }
    setData(result.data)
    const o = result.data.organization
    setSub({ planCode: String(o.plan_code ?? ''), billingCycle: String(o.billing_cycle ?? 'yearly'), subscriptionStart: String(o.subscription_start ?? ''), subscriptionExpiry: String(o.subscription_expiry ?? '') })
  }, [id])
  useEffect(() => { void load() }, [load])
  const patch = async (json: Record<string, unknown>, done: string) => {
    setMessage({ tone: 'info', text: 'Working…' })
    const result = await api(`/api/root/organizations/${id}`, { method: 'PATCH', json })
    setMessage(result.ok ? { tone: 'ok', text: done } : { tone: 'error', text: result.data.error ?? 'Failed.' })
    await load()
  }
  const setStatus = (status: string) => {
    const reason = status === 'Active' ? '' : window.prompt(`Reason for setting the organisation to “${status}”:`) ?? ''
    if (status !== 'Active' && !reason.trim()) return
    void patch({ action: 'status', status, reason }, `Status set to ${status}.`)
  }
  const openSupport = async () => {
    const reason = window.prompt('Reason for opening this organisation (recorded in the audit log):') ?? ''
    if (reason.trim().length < 5) { if (reason) window.alert('Give a reason of at least 5 characters.'); return }
    const result = await api('/api/context', { method: 'POST', json: { organizationId: id, reason } })
    if (!result.ok) { setMessage({ tone: 'error', text: result.data.error ?? 'Could not open.' }); return }
    window.location.assign('/')
  }
  const resetAdmin = () => {
    const password = window.prompt('New temporary password for the Organisation Administrator (min 8 characters). They must change it at sign-in:') ?? ''
    if (password.length >= 8) void patch({ action: 'reset-admin-password', password }, 'Temporary password set. Give it to the administrator securely.')
  }
  const retry = () => {
    const hasOwner = data?.members.some((m) => m.isOwner)
    if (hasOwner) { void patch({ action: 'retry' }, 'Setup completed.'); return }
    const adminEmail = window.prompt('Administrator email:') ?? ''
    const adminPassword = window.prompt('Temporary password (min 8):') ?? ''
    if (adminEmail && adminPassword.length >= 8) void patch({ action: 'retry', adminEmail, adminName: adminEmail, adminPassword }, 'Setup completed.')
  }
  const invoice = async () => {
    const result = await api('/api/root/invoices', { method: 'POST', json: { organizationId: id } })
    setMessage(result.ok ? { tone: 'ok', text: 'Invoice created (see Billing).' } : { tone: 'error', text: result.data.error ?? 'Could not create the invoice.' })
    await load()
  }
  if (!data) return <Drawer title="Organisation" onClose={onClose}>{message ? <Message tone={message.tone}>{message.text}</Message> : <p className="text-sm">Loading…</p>}</Drawer>
  const o = data.organization
  const selectedPlan = plans.find((p) => p.code === sub.planCode)
  return (
    <Drawer title={`#${o.org_number} ${o.name}`} onClose={onClose}>
      <div className="mb-4 flex flex-wrap gap-2">
        <Badge value={String(o.status)} /><Badge value={String(o.provisioning_status)} />
        <span className="text-xs text-slate-500">Database {String(o.database_name)} · schema {String(o.schema_version ?? '—')}</span>
      </div>
      <div className="mb-4 flex gap-1">{(['overview', 'email', 'data'] as const).map((s) => <button key={s} onClick={() => setSection(s)} className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${section === s ? 'bg-cyan-50 text-cyan-800' : 'text-slate-500'}`}>{s === 'overview' ? 'Overview' : s === 'email' ? 'Email (SMTP)' : 'Data reset'}</button>)}</div>
      {message && <div className="mb-4"><Message tone={message.tone}>{message.text}</Message></div>}
      {section === 'data' ? <ResetData id={id} code={String(o.code)} ready={o.provisioning_status === 'Ready'} /> : section === 'email' ? <SmtpForm endpoint={`/api/root/smtp?organizationId=${id}`} title={`Own email server of ${o.name}`} note="The organisation can also fill this in itself (Settings → Integrations). Leave empty to use the platform server." /> : (
        <div className="flex flex-col gap-5">
          <Card title="Status & access" actions={<Button onClick={openSupport} disabled={o.provisioning_status !== 'Ready'}>Open organisation (support)</Button>}>
            <div className="flex flex-wrap gap-2">
              {o.status !== 'Active' && <Button onClick={() => setStatus('Active')} disabled={o.provisioning_status !== 'Ready'}>Activate</Button>}
              {o.status === 'Active' && <Button variant="danger" onClick={() => setStatus('Suspended')}>Suspend</Button>}
              {o.status !== 'Inactive' && <Button variant="secondary" onClick={() => setStatus('Inactive')}>Deactivate</Button>}
              {o.status !== 'Archived' && <Button variant="secondary" onClick={() => setStatus('Archived')}>Archive</Button>}
              {o.provisioning_status !== 'Ready' && <Button onClick={retry}>Retry setup</Button>}
              <Button variant="secondary" onClick={resetAdmin}>Reset administrator password</Button>
            </div>
            {o.provisioning_error && <div className="mt-3"><Message tone="error">Setup error: {String(o.provisioning_error)}</Message></div>}
          </Card>
          <Card title="Subscription" actions={!o.is_free && <Button variant="secondary" onClick={invoice}>Create invoice</Button>}>
            <div className="grid gap-3 sm:grid-cols-4">
              <Field label="Plan"><select className={inputClass} value={sub.planCode} onChange={(e) => setSub({ ...sub, planCode: e.target.value })}>{plans.map((p) => <option key={p.code} value={p.code}>{p.name}{p.isFree ? ' (free)' : ''}</option>)}</select></Field>
              <Field label="Billing cycle"><select className={inputClass} disabled={selectedPlan?.isFree} value={selectedPlan?.isFree ? 'free' : sub.billingCycle} onChange={(e) => setSub({ ...sub, billingCycle: e.target.value })}>{selectedPlan?.isFree ? <option value="free">Free</option> : <><option value="yearly">Yearly</option><option value="monthly">Monthly</option></>}</select></Field>
              <Field label="Start"><input className={inputClass} type="date" value={sub.subscriptionStart} onChange={(e) => setSub({ ...sub, subscriptionStart: e.target.value })} /></Field>
              <Field label="Expiry"><input className={inputClass} type="date" disabled={selectedPlan?.isFree} value={selectedPlan?.isFree ? '' : sub.subscriptionExpiry} onChange={(e) => setSub({ ...sub, subscriptionExpiry: e.target.value })} /></Field>
            </div>
            <div className="mt-3"><Button onClick={() => patch({ action: 'subscription', ...sub, billingCycle: selectedPlan?.isFree ? 'free' : sub.billingCycle, subscriptionExpiry: selectedPlan?.isFree ? '' : sub.subscriptionExpiry }, 'Subscription saved.')}>Save subscription</Button></div>
            <p className="mt-3 text-xs text-slate-500">Usage: {data.usage.users.used} / {data.usage.users.limit ?? '∞'} active users · {data.usage.companies ?? '—'} / {data.usage.maxCompanies ?? '∞'} companies · database {data.usage.databaseSize ?? '—'}{data.usage.storageMb ? ` of ${data.usage.storageMb} MB` : ''}</p>
          </Card>
          <Card title="Users">
            <Table head={['Email', 'Name', 'Role', 'Status', 'Last login']} empty={!data.members.length}>
              {data.members.map((m) => <tr key={m.email}><Td>{m.email}{m.mustChangePassword ? <span className="block text-[10px] text-amber-600">temporary password</span> : null}</Td><Td>{m.name}</Td><Td>{m.isOwner ? 'Organisation Administrator' : m.role}</Td><Td><Badge value={m.status} /></Td><Td>{fmtDate(m.lastLogin)}</Td></tr>)}
            </Table>
          </Card>
          <Card title="Setup log">
            <Table head={['When', 'Step', 'Status', 'Message']} empty={!data.events.length}>
              {data.events.map((e, i) => <tr key={i}><Td>{fmtDate(e.createdAt)}</Td><Td>{e.step}</Td><Td><Badge value={e.status === 'done' ? 'Ready' : e.status === 'failed' ? 'Failed' : 'Provisioning'} /></Td><Td>{e.message ?? ''}</Td></tr>)}
            </Table>
          </Card>
          <Card title="Audit (this organisation)">
            <Table head={['When', 'Action', 'By', 'Target']} empty={!data.audit.length}>
              {data.audit.map((a, i) => <tr key={i}><Td>{fmtDate(a.createdAt)}</Td><Td>{a.action}</Td><Td>{a.actor}</Td><Td>{a.target ?? ''}</Td></tr>)}
            </Table>
          </Card>
        </div>
      )}
    </Drawer>
  )
}

// ------------------------------------------------------------------ data reset

type ResetInfo = { code: string; scopes: Record<string, { label: string; description: string }>; counts: { master: { companies: number; groups: number; records: number }; employees: { employees: number } } }

/** Clears an organisation's business data (keeps the organisation, logins, rights and settings). */
function ResetData({ id, code, ready }: { id: string; code: string; ready: boolean }) {
  const [info, setInfo] = useState<ResetInfo | null>(null)
  const [scopes, setScopes] = useState<string[]>([])
  const [confirm, setConfirm] = useState('')
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<{ tone: 'error' | 'ok' | 'info'; text: string } | null>(null)
  const load = useCallback(async () => {
    const r = await api<ResetInfo>(`/api/root/organizations/${id}/reset`)
    if (r.ok) setInfo(r.data); else setMessage({ tone: 'error', text: r.data.error ?? 'Could not load.' })
  }, [id])
  useEffect(() => { if (ready) void load() }, [load, ready])
  if (!ready) return <Message tone="info">The organisation database is not ready yet.</Message>
  if (!info) return message ? <Message tone={message.tone}>{message.text}</Message> : <p className="text-sm">Loading…</p>
  const counts: Record<string, string> = {
    master: `${info.counts.master.companies} companies · ${info.counts.master.groups} group companies · ${info.counts.master.records} records`,
    employees: `${info.counts.employees.employees} employees`,
  }
  const run = async () => {
    setBusy(true); setMessage(null)
    const r = await api<{ removed: Record<string, number> }>(`/api/root/organizations/${id}/reset`, { method: 'POST', json: { scopes, confirm, reason } })
    setBusy(false)
    if (!r.ok) { setMessage({ tone: 'error', text: r.data.error ?? 'Reset failed.' }); return }
    const total = Object.values(r.data.removed).reduce((a, b) => a + b, 0)
    setMessage({ tone: 'ok', text: `Done: ${total} rows removed. The organisation, its logins, rights and settings are unchanged.` })
    setScopes([]); setConfirm(''); setReason('')
    await load()
  }
  return (
    <Card title="Reset organisation data">
      <p className="mb-3 text-xs leading-5 text-slate-500">Use this to clear test or wrongly imported data. The organisation, its users and logins, rights, settings, plan and billing stay as they are. This cannot be undone — export what you need first. To remove only one data migration, use <b>Import center → Company data migration → Undo</b> inside the organisation.</p>
      <div className="flex flex-col gap-2">
        {Object.entries(info.scopes).map(([key, scope]) => <label key={key} className="flex items-start gap-3 rounded-xl border border-slate-200 p-3 text-sm">
          <input type="checkbox" className="mt-1" checked={scopes.includes(key)} onChange={(e) => setScopes(e.target.checked ? [...scopes, key] : scopes.filter((s) => s !== key))} />
          <span><span className="font-semibold text-[#102d4b]">{scope.label}</span> <span className="text-xs text-slate-500">— now {counts[key]}</span><span className="mt-0.5 block text-xs text-slate-500">{scope.description}</span></span>
        </label>)}
      </div>
      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <Field label="Reason (kept in the audit log)"><input className={inputClass} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} placeholder="e.g. Remove trial migration data" /></Field>
        <Field label={`Type the organisation code ${info.code} to confirm`}><input aria-label="Confirm organisation code" className={inputClass} value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="off" /></Field>
      </div>
      {message && <div className="mt-3"><Message tone={message.tone}>{message.text}</Message></div>}
      <div className="mt-4"><Button variant="danger" disabled={busy || !scopes.length || confirm.trim().toUpperCase() !== info.code.toUpperCase() || reason.trim().length < 5} onClick={() => void run()}>{busy ? 'Clearing…' : 'Clear selected data'}</Button></div>
    </Card>
  )
}

// ------------------------------------------------------------------ plans

function Plans({ plans, reload }: { plans: Plan[]; reload: () => Promise<void> }) {
  const [editing, setEditing] = useState<Partial<Plan> | null>(null)
  const [message, setMessage] = useState<{ tone: 'error' | 'ok'; text: string } | null>(null)
  const save = async () => {
    if (!editing) return
    const toLimit = (v: unknown) => (v === '' || v === null || v === undefined ? null : Number(v))
    const result = await api('/api/root/plans', { method: 'PUT', json: { ...editing, maxUsers: toLimit(editing.maxUsers), maxCompanies: toLimit(editing.maxCompanies), storageMb: toLimit(editing.storageMb) } })
    setMessage(result.ok ? { tone: 'ok', text: 'Plan saved.' } : { tone: 'error', text: result.data.error ?? 'Could not save.' })
    if (result.ok) { setEditing(null); await reload() }
  }
  const field = (key: keyof Plan, label: string, type = 'text') => <Field label={label}><input className={inputClass} type={type} value={editing?.[key] === null || editing?.[key] === undefined ? '' : String(editing[key])} onChange={(e) => setEditing({ ...editing, [key]: e.target.value })} /></Field>
  return (
    <div className="flex flex-col gap-5">
      <Card title="Subscription plans" actions={<><Button variant="secondary" onClick={() => exportRows('xlsx', 'plans', 'Plans', [['code', 'Code'], ['name', 'Name'], ['isFree', 'Free'], ['priceMonthly', 'Monthly'], ['priceYearly', 'Yearly'], ['maxUsers', 'Users'], ['maxCompanies', 'Companies'], ['storageMb', 'Storage MB'], ['organizations', 'Organisations']], plans)}>Excel</Button><Button onClick={() => setEditing({ code: '', name: '', isFree: false, priceMonthly: 0, priceYearly: 0, taxPercent: 18, trialDays: 0, isActive: true, sortOrder: 10 })}><Plus className="size-3.5" />New plan</Button></>}>
        <Table head={['Plan', 'Free', 'Monthly', 'Yearly', 'Users', 'Companies', 'Storage', 'Organisations', 'Active', '']}>
          {plans.map((p) => <tr key={p.code}><Td><b>{p.name}</b><span className="block text-[10px] text-slate-400">{p.code}</span></Td><Td>{p.isFree ? 'Yes' : 'No'}</Td><Td>{fmtMoney(p.priceMonthly)}</Td><Td>{fmtMoney(p.priceYearly)}</Td><Td>{p.maxUsers ?? '∞'}</Td><Td>{p.maxCompanies ?? '∞'}</Td><Td>{p.storageMb ? `${p.storageMb} MB` : '∞'}</Td><Td>{p.organizations}</Td><Td>{p.isActive ? 'Yes' : 'No'}</Td><Td><Button variant="secondary" onClick={() => setEditing(p)}>Edit</Button></Td></tr>)}
        </Table>
      </Card>
      {message && <Message tone={message.tone}>{message.text}</Message>}
      {editing && (
        <Card title={editing.id ? `Edit ${editing.name}` : 'New plan'}>
          <div className="grid gap-3 sm:grid-cols-3">
            {field('code', 'Code (lowercase)')}{field('name', 'Name')}{field('description', 'Description')}
            <Field label="Type"><select className={inputClass} value={editing.isFree ? 'free' : 'paid'} onChange={(e) => setEditing({ ...editing, isFree: e.target.value === 'free' })}><option value="paid">Paid</option><option value="free">Free</option></select></Field>
            {field('priceMonthly', 'Price per month (₹)', 'number')}{field('priceYearly', 'Price per year (₹)', 'number')}
            {field('taxPercent', 'GST %', 'number')}{field('trialDays', 'Trial days', 'number')}{field('sortOrder', 'Order', 'number')}
            {field('maxUsers', 'Max users (empty = unlimited)', 'number')}{field('maxCompanies', 'Max companies (empty = unlimited)', 'number')}{field('storageMb', 'Storage MB (empty = unlimited)', 'number')}
            <Field label="Available for new organisations"><select className={inputClass} value={editing.isActive ? 'yes' : 'no'} onChange={(e) => setEditing({ ...editing, isActive: e.target.value === 'yes' })}><option value="yes">Yes</option><option value="no">No</option></select></Field>
          </div>
          <div className="mt-4 flex gap-2"><Button onClick={save}>Save plan</Button><Button variant="secondary" onClick={() => setEditing(null)}>Cancel</Button></div>
        </Card>
      )}
    </div>
  )
}

// ------------------------------------------------------------------ billing

type InvoiceRow = { id: string; invoiceNumber: string; organization: string; orgNumber: number; plan: string; billingCycle: string; periodStart: string; periodEnd: string; amount: number; taxAmount: number; total: number; paid: number; status: string; issuedAt: string; dueAt: string }

function Billing() {
  const [rows, setRows] = useState<InvoiceRow[]>([])
  const [status, setStatus] = useState('')
  const [message, setMessage] = useState<{ tone: 'error' | 'ok'; text: string } | null>(null)
  const load = useCallback(async () => {
    const result = await api<{ rows: InvoiceRow[] }>(`/api/root/invoices${status ? `?status=${status}` : ''}`)
    if (result.ok) setRows(result.data.rows)
  }, [status])
  useEffect(() => { void load() }, [load])
  const pay = async (row: InvoiceRow) => {
    const amount = window.prompt(`Amount received for ${row.invoiceNumber} (total ${fmtMoney(row.total)}, paid ${fmtMoney(row.paid)}):`, String(Math.max(row.total - row.paid, 0)))
    if (!amount) return
    const method = window.prompt('Method: Bank transfer, UPI, Cheque, Card, Cash, Other', 'Bank transfer') ?? ''
    const reference = window.prompt('Reference / UTR (optional):') ?? ''
    const confirmed = window.confirm('Has the money actually been received (Confirmed)? Press Cancel to record it as Pending.')
    const result = await api(`/api/root/invoices/${row.id}`, { method: 'POST', json: { action: 'payment', amount: Number(amount), method, reference, status: confirmed ? 'Confirmed' : 'Pending' } })
    setMessage(result.ok ? { tone: 'ok', text: 'Payment recorded.' } : { tone: 'error', text: result.data.error ?? 'Could not record.' })
    await load()
  }
  const cancel = async (row: InvoiceRow) => {
    const reason = window.prompt(`Reason for cancelling ${row.invoiceNumber}:`) ?? ''
    if (reason.trim().length < 3) return
    const result = await api(`/api/root/invoices/${row.id}`, { method: 'POST', json: { action: 'cancel', reason } })
    setMessage(result.ok ? { tone: 'ok', text: 'Invoice cancelled.' } : { tone: 'error', text: result.data.error ?? 'Could not cancel.' })
    await load()
  }
  const print = async (row: InvoiceRow) => {
    const result = await api<{ invoice: Record<string, string | number>; seller: Record<string, string> }>(`/api/root/invoices/${row.id}`)
    if (!result.ok) return
    const { jsPDF } = await import('jspdf')
    const autoTable = (await import('jspdf-autotable')).default
    const i = result.data.invoice
    const seller = result.data.seller
    const doc = new jsPDF()
    doc.setFontSize(15); doc.text('TAX INVOICE', 14, 16)
    doc.setFontSize(9)
    doc.text([`${seller.sellerName ?? 'VantaCore AI'}`, seller.address ?? '', seller.gstin ? `GSTIN ${seller.gstin}` : ''].filter(Boolean), 14, 24)
    doc.text([`Invoice ${i.invoice_number}`, `Date ${String(i.issued_at).slice(0, 10)}`, `Due ${String(i.due_at).slice(0, 10)}`], 140, 24)
    doc.text(['Bill to:', String(i.organization), [i.address, i.city, i.state, i.pin_code].filter(Boolean).join(', '), i.gstin ? `GSTIN ${i.gstin}` : ''].filter(Boolean), 14, 44)
    autoTable(doc, { startY: 66, head: [['Description', 'Period', 'Amount']], body: [[`${i.plan} subscription (${i.billing_cycle})`, `${String(i.period_start).slice(0, 10)} to ${String(i.period_end).slice(0, 10)}`, fmtMoney(i.amount)], [`GST @ ${i.tax_percent}%`, '', fmtMoney(i.tax_amount)], ['Total', '', fmtMoney(i.total)]] })
    doc.text(`Status: ${row.status}`, 14, 110)
    doc.save(`${i.invoice_number}.pdf`)
  }
  return (
    <Card title="Platform invoices" actions={<><select className={inputClass} value={status} onChange={(e) => setStatus(e.target.value)}><option value="">All</option><option>Pending</option><option>Paid</option><option>Cancelled</option></select><Button variant="secondary" onClick={() => exportRows('xlsx', 'invoices', 'Invoices', [['invoiceNumber', 'Invoice'], ['organization', 'Organisation'], ['plan', 'Plan'], ['periodStart', 'From'], ['periodEnd', 'To'], ['amount', 'Amount'], ['taxAmount', 'GST'], ['total', 'Total'], ['paid', 'Paid'], ['status', 'Status'], ['dueAt', 'Due']], rows)}>Excel</Button></>}>
      <p className="mb-3 text-xs text-slate-500">Create invoices from an organisation (Organisations → Manage → Create invoice). Only Confirmed payments mark an invoice Paid; when paid, the subscription is extended to the end of the invoiced period.</p>
      {message && <div className="mb-3"><Message tone={message.tone}>{message.text}</Message></div>}
      <Table head={['Invoice', 'Organisation', 'Period', 'Total', 'Paid', 'Status', 'Due', '']} empty={!rows.length}>
        {rows.map((row) => <tr key={row.id}><Td>{row.invoiceNumber}</Td><Td>#{row.orgNumber} {row.organization}<span className="block text-[10px] text-slate-400">{row.plan} · {row.billingCycle}</span></Td><Td>{row.periodStart} → {row.periodEnd}</Td><Td>{fmtMoney(row.total)}</Td><Td>{fmtMoney(row.paid)}</Td><Td><Badge value={row.status} /></Td><Td>{row.dueAt}</Td><Td><div className="flex gap-1"><Button variant="secondary" onClick={() => print(row)}>PDF</Button>{row.status !== 'Paid' && row.status !== 'Cancelled' && <><Button onClick={() => pay(row)}>Payment</Button><Button variant="secondary" onClick={() => cancel(row)}>Cancel</Button></>}</div></Td></tr>)}
      </Table>
    </Card>
  )
}

// ------------------------------------------------------------------ audit

function Audit() {
  const [kind, setKind] = useState<'audit' | 'logins'>('audit')
  const [q, setQ] = useState('')
  const [failed, setFailed] = useState(false)
  const [rows, setRows] = useState<Array<Record<string, unknown>>>([])
  useEffect(() => {
    const params = new URLSearchParams({ q, ...(kind === 'logins' ? { kind: 'logins', failed: failed ? '1' : '0' } : {}) })
    void api<{ rows: Array<Record<string, unknown>> }>(`/api/root/audit?${params}`).then((r) => r.ok && setRows(r.data.rows))
  }, [kind, q, failed])
  const columns: Array<[string, string]> = kind === 'logins' ? [['createdAt', 'When'], ['email', 'Email'], ['success', 'Success'], ['organization', 'Organisation'], ['ip', 'IP']] : [['createdAt', 'When'], ['action', 'Action'], ['actor', 'By'], ['organization', 'Organisation'], ['target', 'Target'], ['ip', 'IP']]
  return (
    <Card title={kind === 'logins' ? 'Login history' : 'Platform audit log'} actions={<><select className={inputClass} value={kind} onChange={(e) => setKind(e.target.value as 'audit' | 'logins')}><option value="audit">Audit log</option><option value="logins">Login history</option></select>{kind === 'logins' && <label className="flex items-center gap-1 text-xs"><input type="checkbox" checked={failed} onChange={(e) => setFailed(e.target.checked)} />Failed only</label>}<input className={inputClass} placeholder="Search" value={q} onChange={(e) => setQ(e.target.value)} /><Button variant="secondary" onClick={() => exportRows('xlsx', kind, kind === 'logins' ? 'Logins' : 'Audit', columns, rows)}>Excel</Button><Button variant="secondary" onClick={() => exportRows('pdf', kind, kind === 'logins' ? 'Login history' : 'Platform audit log', columns, rows)}>PDF</Button></>}>
      <Table head={columns.map(([, label]) => label)} empty={!rows.length}>
        {rows.map((row, i) => <tr key={i}>{columns.map(([key]) => <Td key={key}>{key === 'createdAt' ? fmtDate(String(row[key])) : key === 'success' ? <Badge value={row[key] ? 'Active' : 'Failed'} /> : String(row[key] ?? '')}</Td>)}</tr>)}
      </Table>
    </Card>
  )
}
