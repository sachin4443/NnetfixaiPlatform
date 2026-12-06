'use client'

import { useState } from 'react'
import { useAccount } from '@/components/account/account-provider'
import { api, Button, Field, inputClass, Message } from './ui'

/** Used at first sign-in (temporary password) and from Settings. */
export function ChangePasswordForm({ onDone, title }: { onDone?: () => void; title?: string }) {
  const { t } = useAccount()
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [confirm, setConfirm] = useState('')
  const [state, setState] = useState<{ tone: 'error' | 'ok'; text: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const submit = async () => {
    if (next !== confirm) { setState({ tone: 'error', text: t('pw.mismatch') }); return }
    setBusy(true)
    const result = await api('/api/account/password', { method: 'POST', json: { currentPassword: current, newPassword: next } })
    setBusy(false)
    if (!result.ok) { setState({ tone: 'error', text: result.data.error ?? 'Could not change the password.' }); return }
    setState({ tone: 'ok', text: t('pw.changed') })
    setCurrent(''); setNext(''); setConfirm('')
    onDone?.()
  }
  return (
    <form className="flex flex-col gap-3" onSubmit={(event) => { event.preventDefault(); void submit() }}>
      <h2 className="text-sm font-bold text-[#102d4b]">{title ?? t('pw.change')}</h2>
      <Field label={t('pw.current')}><input className={inputClass} type="password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} required /></Field>
      <Field label={t('pw.new')} hint={t('pw.rule')}><input className={inputClass} type="password" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} required minLength={8} /></Field>
      <Field label={t('pw.repeat')}><input className={inputClass} type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} required /></Field>
      {state && <Message tone={state.tone}>{state.text}</Message>}
      <Button type="submit" disabled={busy}>{busy ? t('pw.saving') : t('pw.change')}</Button>
    </form>
  )
}

export function FirstLoginPassword({ email }: { email: string }) {
  return (
    <main className="flex min-h-screen items-center justify-center bg-[#f5f9fc] p-4">
      <div className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <p className="mb-4 text-xs text-slate-500">Signed in as <b>{email}</b> with a temporary password. Choose your own password to continue.</p>
        <ChangePasswordForm title="Set your password" onDone={() => window.location.assign('/')} />
      </div>
    </main>
  )
}
