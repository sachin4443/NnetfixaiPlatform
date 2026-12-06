'use client'

import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react'
import type { MyProfile } from '@/lib/account/profile'
import { menuText, translate, type TextKey } from '@/lib/i18n/messages'
import type { PortalLanguage } from '@/lib/i18n/languages'

type AccountContext = {
  profile: MyProfile
  setProfile: (profile: MyProfile) => void
  language: PortalLanguage
  t: (key: TextKey) => string
  menu: (label: string) => string
}

const Context = createContext<AccountContext | null>(null)

const FALLBACK: MyProfile = { name: '', email: '', phone: '', jobTitle: '', language: 'en', helpLanguage: 'en', hasPhoto: false, photoVersion: '0' }

/** The signed-in person's profile and portal language, for every screen of the shell. */
export function AccountProvider({ initial, children }: { initial: MyProfile; children: ReactNode }) {
  const [profile, setProfileState] = useState(initial)
  const setProfile = useCallback((next: MyProfile) => setProfileState(next), [])
  const value = useMemo<AccountContext>(() => ({
    profile,
    setProfile,
    language: profile.language,
    t: (key) => translate(profile.language, key),
    menu: (label) => menuText(profile.language, label),
  }), [profile, setProfile])
  return <Context.Provider value={value}>{children}</Context.Provider>
}

/** Works outside a provider too (English, empty profile), so shared components never break. */
export function useAccount(): AccountContext {
  return useContext(Context) ?? { profile: FALLBACK, setProfile: () => {}, language: 'en', t: (key) => translate('en', key), menu: (label) => label }
}
