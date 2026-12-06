'use client'

import { useEffect, useRef, useState } from 'react'
import useSWR from 'swr'
import { Bell, CheckCheck } from 'lucide-react'

type Notification = { id: string; severity: 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'INFO'; category: string; title: string; body: string; link: string | null; created_at: string; read: boolean }
type Payload = { notifications: Notification[]; unread: number }

const fetcher = (url: string) => fetch(url, { cache: 'no-store' }).then((response) => (response.ok ? response.json() : { notifications: [], unread: 0 }))
const TONE: Record<Notification['severity'], string> = {
  CRITICAL: 'bg-rose-100 text-rose-700',
  HIGH: 'bg-amber-100 text-amber-800',
  MEDIUM: 'bg-cyan-50 text-cyan-800',
  INFO: 'bg-slate-100 text-slate-600',
}

function ago(value: string) {
  const minutes = Math.round((Date.now() - new Date(value).getTime()) / 60000)
  if (minutes < 1) return 'just now'
  if (minutes < 60) return `${minutes} min ago`
  const hours = Math.round(minutes / 60)
  if (hours < 24) return `${hours} h ago`
  return new Date(value).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' })
}

/** Header bell: real notifications (legal updates, reviews, source failures) of modules the person may view. */
export function NotificationBell({ onOpen }: { onOpen: (link: string) => void }) {
  const { data, mutate } = useSWR<Payload>('/api/notifications', fetcher, { refreshInterval: 60_000 })
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const close = (event: MouseEvent) => { if (box.current && !box.current.contains(event.target as Node)) setOpen(false) }
    document.addEventListener('mousedown', close)
    return () => document.removeEventListener('mousedown', close)
  }, [open])

  async function mark(body: { ids?: string[]; all?: boolean }) {
    await fetch('/api/notifications', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
    void mutate()
  }

  const unread = data?.unread ?? 0
  const list = data?.notifications ?? []
  return (
    <div ref={box} className="relative">
      <button onClick={() => setOpen(!open)} className="relative rounded-xl p-2.5 text-slate-400 transition hover:bg-slate-50 hover:text-slate-600" aria-label={`Notifications${unread ? ` (${unread} unread)` : ''}`} data-notification-bell>
        <Bell className="size-[18px]" />
        {unread > 0 && <span className="absolute right-1 top-1 min-w-4 rounded-full bg-rose-500 px-1 text-center text-[9px] font-bold leading-4 text-white ring-2 ring-white">{unread > 99 ? '99+' : unread}</span>}
      </button>
      {open && (
        <div role="dialog" aria-label="Notifications" className="absolute right-0 top-12 z-40 w-[380px] overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-[0_20px_60px_rgba(8,35,63,0.18)]">
          <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
            <div className="text-xs font-bold text-[#102d4b]">Notifications{unread ? ` · ${unread} unread` : ''}</div>
            {unread > 0 && <button onClick={() => void mark({ all: true })} className="flex items-center gap-1 text-[10px] font-semibold text-primary hover:underline"><CheckCheck className="size-3" />Mark all read</button>}
          </div>
          <div className="max-h-[420px] overflow-y-auto">
            {!list.length && <p className="px-4 py-8 text-center text-[11px] text-slate-400">No notifications yet. New legal updates, review cases and source problems appear here.</p>}
            {list.map((item) => (
              <button key={item.id} data-notification onClick={() => { void mark({ ids: [item.id] }); if (item.link) { onOpen(item.link); setOpen(false) } }}
                className={`block w-full border-b border-slate-50 px-4 py-3 text-left hover:bg-slate-50 ${item.read ? 'opacity-70' : ''}`}>
                <div className="mb-1 flex items-center gap-2">
                  <span className={`rounded px-1.5 py-0.5 text-[9px] font-bold ${TONE[item.severity]}`}>{item.severity}</span>
                  <span className="text-[9px] uppercase tracking-wide text-slate-400">{item.category.replaceAll('_', ' ')}</span>
                  <span className="ml-auto text-[9px] text-slate-400">{ago(item.created_at)}</span>
                  {!item.read && <span className="size-1.5 rounded-full bg-cyan-500" />}
                </div>
                <div className="text-[11px] font-semibold text-[#173a5b]">{item.title}</div>
                <div className="mt-0.5 line-clamp-3 text-[10px] leading-4 text-slate-500">{item.body}</div>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
