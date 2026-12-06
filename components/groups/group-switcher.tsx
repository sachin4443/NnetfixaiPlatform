'use client'

import { useEffect, useState } from 'react'
import { Layers } from 'lucide-react'

type Group = { id: string; name: string; companies: number }
const COOKIE = 'nf_group'

/** Group chosen for the whole portal; every company list and dropdown follows it. */
export const GROUP_CHANGE_EVENT = 'nf-group-change'

export function setActiveGroup(id: string | null, options: { announce?: boolean } = {}) {
  document.cookie = id
    ? `${COOKIE}=${encodeURIComponent(id)}; path=/; max-age=31536000; samesite=lax`
    : `${COOKIE}=; path=/; max-age=0; samesite=lax`
  // Pages that change the group without a reload tell the header selector.
  if (options.announce) window.dispatchEvent(new CustomEvent(GROUP_CHANGE_EVENT, { detail: id ?? '' }))
}

/**
 * Header selector: "All groups" or one group. Changing it stores the choice
 * (cookie) and reloads, so every open list shows that group's companies.
 */
export function GroupSwitcher({ fallback }: { fallback: string }) {
  const [groups, setGroups] = useState<Group[] | null>(null)
  const [active, setActive] = useState<string>('')

  useEffect(() => {
    let alive = true
    const load = () => fetch('/api/business-groups', { cache: 'no-store' })
      .then((response) => (response.ok ? response.json() : null))
      .then((data) => {
        if (!alive || !data) return
        setGroups(data.groups ?? [])
        setActive(data.active ?? '')
        // A stored group that no longer exists is cleared.
        if (!data.active && document.cookie.includes(`${COOKIE}=`)) setActiveGroup(null)
      })
      .catch(() => undefined)
    void load()
    // A page changed the group: show it at once, then reload the list (it may be a new group).
    const follow = (event: Event) => { setActive(String((event as CustomEvent).detail ?? '')); void load() }
    window.addEventListener(GROUP_CHANGE_EVENT, follow)
    return () => { alive = false; window.removeEventListener(GROUP_CHANGE_EVENT, follow) }
  }, [])

  if (!groups || !groups.length) return <span className="truncate">{fallback}</span>
  return (
    <label className="flex items-center gap-1.5" title="Group: company lists show only this group's companies">
      <Layers className="size-3.5 text-slate-400" aria-hidden />
      <span className="sr-only">Group</span>
      <select
        aria-label="Group"
        data-group-switcher
        value={active}
        onChange={(event) => { setActiveGroup(event.target.value || null); window.location.reload() }}
        className="max-w-[220px] truncate rounded-lg border border-slate-200 bg-white py-1 pl-2 pr-6 text-xs font-semibold text-[#102d4b] outline-none focus:border-cyan-400"
      >
        <option value="">All groups</option>
        {groups.map((group) => <option key={group.id} value={group.id}>{group.name} ({group.companies})</option>)}
      </select>
    </label>
  )
}
