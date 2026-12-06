'use client'

import { useEffect, useRef, useState } from 'react'
import { Camera, Globe2, KeyRound, Trash2, UserRound } from 'lucide-react'
import { ChangePasswordForm } from '@/components/saas/change-password'
import { api, Button, Card, Field, inputClass, Message } from '@/components/saas/ui'
import type { MyProfile } from '@/lib/account/profile'
import { HELP_LANGUAGES, PORTAL_LANGUAGES, type HelpLanguage, type PortalLanguage } from '@/lib/i18n/languages'
import { useAccount } from './account-provider'
import { MyAvatar } from './avatar'

type Note = { tone: 'error' | 'ok'; text: string } | null

/** "My profile": personal details, photo, languages and password of the signed-in person. */
export function MyProfilePage({ compact = false }: { compact?: boolean }) {
  const { profile, setProfile, t } = useAccount()
  const [canEditName, setCanEditName] = useState(false)
  const [form, setForm] = useState({ name: profile.name, phone: profile.phone, jobTitle: profile.jobTitle })
  const [language, setLanguage] = useState<PortalLanguage>(profile.language)
  const [helpLanguage, setHelpLanguage] = useState<HelpLanguage>(profile.helpLanguage)
  const [notes, setNotes] = useState<Record<'details' | 'photo' | 'language', Note>>({ details: null, photo: null, language: null })
  const [busy, setBusy] = useState('')
  const fileRef = useRef<HTMLInputElement>(null)
  // Follow changes made elsewhere (e.g. the help panel's language picker).
  useEffect(() => { setLanguage(profile.language); setHelpLanguage(profile.helpLanguage) }, [profile.language, profile.helpLanguage])

  useEffect(() => {
    void api<{ profile: MyProfile; canEditName: boolean }>('/api/account/profile').then((r) => {
      if (!r.ok) return
      setCanEditName(r.data.canEditName)
      setProfile(r.data.profile)
      setForm({ name: r.data.profile.name, phone: r.data.profile.phone, jobTitle: r.data.profile.jobTitle })
    })
  }, [setProfile])

  const note = (key: keyof typeof notes, value: Note) => setNotes((n) => ({ ...n, [key]: value }))
  const patch = async (key: keyof typeof notes, body: Record<string, string>) => {
    setBusy(key)
    const r = await api<{ profile: MyProfile }>('/api/account/profile', { method: 'PATCH', json: body })
    setBusy('')
    if (!r.ok) { note(key, { tone: 'error', text: r.data.error ?? 'Could not save.' }); return false }
    setProfile(r.data.profile)
    note(key, { tone: 'ok', text: translateSaved(r.data.profile.language) })
    return true
  }
  const saveDetails = () => patch('details', canEditName ? form : { phone: form.phone, jobTitle: form.jobTitle })
  const saveLanguage = () => patch('language', { language, helpLanguage })

  const upload = async (file: File | undefined) => {
    if (!file) return
    setBusy('photo')
    const body = new FormData()
    body.append('file', file)
    const response = await fetch('/api/account/photo', { method: 'POST', body })
    const data = await response.json().catch(() => ({}))
    setBusy('')
    if (fileRef.current) fileRef.current.value = ''
    if (!response.ok) { note('photo', { tone: 'error', text: data.error ?? 'Could not upload.' }); return }
    await refresh()
    note('photo', null)
  }
  const removePhoto = async () => {
    setBusy('photo')
    await api('/api/account/photo', { method: 'DELETE' })
    setBusy('')
    await refresh()
  }
  const refresh = async () => {
    const r = await api<{ profile: MyProfile }>('/api/account/profile')
    if (r.ok) setProfile(r.data.profile)
  }

  return (
    <div className={compact ? 'flex flex-col gap-5' : 'mx-auto flex max-w-[1100px] flex-col gap-5'}>
      {!compact && <div><h1 className="text-2xl font-semibold text-[#102d4b]">{t('profile.title')}</h1><p className="text-sm text-slate-500">{t('profile.intro')}</p></div>}
      <div className="grid gap-5 lg:grid-cols-[1fr_1fr]">
        <Card title={<span className="inline-flex items-center gap-2"><UserRound className="size-4 text-primary" />{t('profile.details')}</span>} actions={<Button onClick={() => void saveDetails()} disabled={busy === 'details'}>{t('profile.save')}</Button>}>
          <div className="flex flex-col gap-4">
            <div className="flex items-center gap-4">
              <MyAvatar size={72} className="text-lg" />
              <div className="flex flex-col gap-2">
                <div className="text-xs font-semibold text-slate-600">{t('profile.photo')}</div>
                <div className="flex flex-wrap gap-2">
                  <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" className="hidden" aria-label={t('profile.uploadPhoto')} onChange={(e) => void upload(e.target.files?.[0])} />
                  <Button variant="secondary" onClick={() => fileRef.current?.click()} disabled={busy === 'photo'}><Camera className="size-3.5" />{t('profile.uploadPhoto')}</Button>
                  {profile.hasPhoto && <Button variant="secondary" onClick={() => void removePhoto()} disabled={busy === 'photo'}><Trash2 className="size-3.5" />{t('profile.removePhoto')}</Button>}
                </div>
                <div className="text-[11px] text-slate-400">{t('profile.photoHint')}</div>
              </div>
            </div>
            {notes.photo && <Message tone={notes.photo.tone}>{notes.photo.text}</Message>}
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label={t('profile.name')} hint={canEditName ? undefined : t('profile.nameByAdmin')}><input className={inputClass} value={form.name} disabled={!canEditName} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
              <Field label={t('profile.email')}><input className={inputClass} value={profile.email} disabled /></Field>
              <Field label={t('profile.phone')}><input className={inputClass} value={form.phone} inputMode="tel" maxLength={20} onChange={(e) => setForm({ ...form, phone: e.target.value })} /></Field>
              <Field label={t('profile.jobTitle')}><input className={inputClass} value={form.jobTitle} maxLength={80} onChange={(e) => setForm({ ...form, jobTitle: e.target.value })} /></Field>
            </div>
            {notes.details && <Message tone={notes.details.tone}>{notes.details.text}</Message>}
          </div>
        </Card>

        <div className="flex flex-col gap-5">
          <Card title={<span className="inline-flex items-center gap-2"><Globe2 className="size-4 text-primary" />{t('profile.language')}</span>} actions={<Button onClick={() => void saveLanguage()} disabled={busy === 'language'}>{t('profile.saveLanguage')}</Button>}>
            <div className="flex flex-col gap-3">
              <Field label={t('profile.portalLanguage')} hint={t('profile.portalLanguageHint')}>
                <select aria-label={t('profile.portalLanguage')} className={inputClass} value={language} onChange={(e) => setLanguage(e.target.value as PortalLanguage)}>
                  {PORTAL_LANGUAGES.map((l) => <option key={l.code} value={l.code}>{l.label}{l.label !== l.english ? ` — ${l.english}` : ''}</option>)}
                </select>
              </Field>
              <Field label={t('profile.helpLanguage')} hint={t('profile.helpLanguageHint')}>
                <select aria-label={t('profile.helpLanguage')} className={inputClass} value={helpLanguage} onChange={(e) => setHelpLanguage(e.target.value as HelpLanguage)}>
                  {HELP_LANGUAGES.map((l) => <option key={l.code} value={l.code}>{l.label}{l.label !== l.english ? ` — ${l.english}` : ''}{l.builtIn ? '' : ' (AI)'}</option>)}
                </select>
              </Field>
              {notes.language && <Message tone={notes.language.tone}>{notes.language.text}</Message>}
            </div>
          </Card>
          <Card title={<span className="inline-flex items-center gap-2"><KeyRound className="size-4 text-primary" />{t('profile.security')}</span>}>
            <p className="mb-3 text-xs text-slate-500">{t('profile.securityNote')}</p>
            <ChangePasswordForm title={t('profile.password')} />
          </Card>
        </div>
      </div>
    </div>
  )
}

function translateSaved(language: PortalLanguage) {
  return { en: 'Saved.', hi: 'सेव हो गया।', hinglish: 'Save ho gaya.', ta: 'சேமிக்கப்பட்டது.' }[language]
}
