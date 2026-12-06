'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { LogOut } from 'lucide-react'
import { authClient } from '@/lib/auth-client'
import { useAccount } from '@/components/account/account-provider'

export function SignOutButton({ compact = false }: { compact?: boolean }) {
  const router = useRouter()
  const [pending, setPending] = useState(false)
  const { t } = useAccount()

  const handleSignOut = async () => {
    setPending(true)
    try {
      const result = await authClient.signOut()
      if (!result.error) {
        router.replace('/sign-in')
        router.refresh()
      }
    } catch {
      setPending(false)
    } finally {
      setPending(false)
    }
  }

  return (
    <button
      type="button"
      onClick={handleSignOut}
      disabled={pending}
      aria-label={pending ? 'Signing out' : 'Sign out'}
      className={`inline-flex items-center gap-2 rounded-lg py-2 text-xs font-semibold text-slate-500 transition hover:bg-slate-100 hover:text-slate-800 disabled:opacity-60 ${compact ? 'justify-center px-2' : 'px-3'}`}
    >
      <LogOut className="size-3.5" />
      <span className={compact ? 'sr-only' : undefined}>{pending ? '…' : t('shell.signOut')}</span>
    </button>
  )
}
