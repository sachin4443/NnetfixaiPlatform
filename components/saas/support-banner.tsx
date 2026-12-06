'use client'

import { useState } from 'react'
import { ShieldAlert } from 'lucide-react'

/** Shown while the Root Administrator works inside an organisation (support session). */
export function SupportBanner({ organization }: { organization: string }) {
  const [pending, setPending] = useState(false)
  const leave = async () => {
    setPending(true)
    await fetch('/api/context', { method: 'DELETE' }).catch(() => {})
    window.location.assign('/')
  }
  return (
    <div className="fixed left-1/2 top-2 z-[60] flex -translate-x-1/2 items-center gap-3 rounded-full bg-amber-500 px-4 py-1.5 text-xs font-semibold text-white shadow-lg">
      <ShieldAlert className="size-4" />
      Root support session · {organization} · every action is audited
      <button onClick={leave} disabled={pending} className="rounded-full bg-white/20 px-3 py-0.5 hover:bg-white/30">{pending ? 'Leaving…' : 'Return to Root Admin'}</button>
    </div>
  )
}
