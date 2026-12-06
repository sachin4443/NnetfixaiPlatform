'use client'

import { useAccount } from './account-provider'

/** Your photo, or your initials when there is none. */
export function MyAvatar({ size = 36, className = '' }: { size?: number; className?: string }) {
  const { profile } = useAccount()
  const initials = profile.name.split(/\s+/).filter(Boolean).map((part) => part[0]).join('').slice(0, 2).toUpperCase() || '?'
  const style = { width: size, height: size }
  if (profile.hasPhoto) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={`/api/account/photo?v=${profile.photoVersion}`} alt={profile.name} style={style} className={`shrink-0 rounded-full border border-cyan-100 object-cover ${className}`} />
  }
  return <span style={style} className={`flex shrink-0 items-center justify-center rounded-full border border-cyan-100 bg-cyan-50 text-[11px] font-bold text-cyan-800 ${className}`}>{initials}</span>
}
