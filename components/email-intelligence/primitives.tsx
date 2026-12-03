'use client'

import type { LucideIcon } from 'lucide-react'
import { AlertTriangle, Inbox, LoaderCircle } from 'lucide-react'
import { cn } from '@/lib/utils'

/**
 * Visual primitives shared by every Email Intelligence view.
 *
 * They follow the NETFIX command-center language already in the app — navy
 * headings, cyan primary, slate hairlines, white cards — so the module reads as
 * part of the product rather than a bolted-on screen.
 */

const TONE_CLASSES = {
  neutral: 'bg-slate-100 text-slate-600',
  info: 'bg-cyan-50 text-cyan-700',
  success: 'bg-emerald-50 text-emerald-700',
  warning: 'bg-amber-50 text-amber-700',
  danger: 'bg-rose-50 text-rose-700',
  muted: 'bg-slate-50 text-slate-500',
} as const

export type Tone = keyof typeof TONE_CLASSES

/**
 * Renders a stored enum value as readable label text. The API returns snake_case
 * machine values (`high_risk`, `in_progress`) and the UI should never show those
 * verbatim, so every view formats through this one helper.
 */
export function titleCase(value: string | null | undefined): string {
  if (!value) return '—'
  return value
    .replace(/[_-]+/g, ' ')
    .replace(/\b\w/g, (character) => character.toUpperCase())
}

export function Badge({ children, tone = 'neutral', className }: { children: React.ReactNode; tone?: Tone; className?: string }) {
  return (
    <span className={cn('inline-flex w-fit items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold whitespace-nowrap', TONE_CLASSES[tone], className)}>
      {children}
    </span>
  )
}

/** Maps a priority code to a tone so P0 always reads as the most severe. */
export function priorityTone(priority: string): Tone {
  switch (priority) {
    case 'P0': return 'danger'
    case 'P1': return 'warning'
    case 'P2': return 'info'
    default: return 'neutral'
  }
}

export function severityTone(severity: string): Tone {
  switch (severity.toLowerCase()) {
    case 'critical': return 'danger'
    case 'high': return 'warning'
    case 'medium': return 'info'
    case 'low': return 'muted'
    default: return 'neutral'
  }
}

export function statusTone(status: string): Tone {
  switch (status.toLowerCase()) {
    case 'completed': case 'connected': case 'delivered': case 'resolved': case 'idle': case 'safe': case 'active':
      return 'success'
    case 'failed': case 'error': case 'disconnected': case 'critical': case 'high_risk': case 'quarantined': case 'overdue':
      return 'danger'
    case 'running': case 'syncing': case 'processing': case 'pending': case 'open': case 'suspicious': case 'in_progress':
      return 'warning'
    default: return 'neutral'
  }
}

export function Card({ children, className }: { children: React.ReactNode; className?: string }) {
  return <section className={cn('rounded-xl border border-slate-200 bg-white', className)}>{children}</section>
}

export function CardHeader({ title, subtitle, icon: Icon, action }: {
  title: string; subtitle?: string; icon?: LucideIcon; action?: React.ReactNode
}) {
  return (
    <div className="flex flex-col justify-between gap-3 border-b border-slate-100 px-5 py-4 sm:flex-row sm:items-center">
      <div className="flex items-start gap-3">
        {Icon && <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg bg-cyan-50 text-primary"><Icon className="size-4" /></span>}
        <div>
          <h2 className="text-sm font-bold text-[#102d4b]">{title}</h2>
          {subtitle && <p className="mt-0.5 text-[11px] leading-4 text-slate-500">{subtitle}</p>}
        </div>
      </div>
      {action && <div className="flex shrink-0 items-center gap-2">{action}</div>}
    </div>
  )
}

export function Metric({ label, value, detail, icon: Icon, tone = 'neutral' }: {
  label: string; value: string | number; detail?: string; icon?: LucideIcon; tone?: Tone
}) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-medium text-slate-500">{label}</span>
        {Icon && <Icon className={cn('size-4', tone === 'danger' ? 'text-rose-500' : tone === 'warning' ? 'text-amber-500' : tone === 'success' ? 'text-emerald-500' : 'text-slate-400')} />}
      </div>
      <div className="mt-2 text-2xl font-semibold tracking-tight text-[#102d4b]">{value}</div>
      {detail && <p className="mt-1 text-[11px] leading-4 text-slate-400">{detail}</p>}
    </div>
  )
}

export function Button({ children, onClick, variant = 'secondary', type = 'button', disabled, className, title }: {
  children: React.ReactNode; onClick?: () => void; variant?: 'primary' | 'secondary' | 'ghost' | 'danger'
  type?: 'button' | 'submit'; disabled?: boolean; className?: string; title?: string
}) {
  const variants = {
    primary: 'bg-primary text-primary-foreground hover:opacity-90',
    secondary: 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50',
    ghost: 'text-slate-500 hover:bg-slate-100 hover:text-[#102d4b]',
    danger: 'border border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100',
  }
  return (
    <button
      type={type}
      onClick={onClick}
      disabled={disabled}
      title={title}
      className={cn('inline-flex h-9 items-center justify-center gap-2 rounded-lg px-3 text-xs font-semibold transition disabled:cursor-not-allowed disabled:opacity-50', variants[variant], className)}
    >
      {children}
    </button>
  )
}

export function Field({ label, hint, children, className }: {
  label: string; hint?: string; children: React.ReactNode; className?: string
}) {
  return (
    <label className={cn('flex flex-col gap-1.5', className)}>
      <span className="text-[11px] font-semibold text-slate-600">{label}</span>
      {children}
      {hint && <span className="text-[10px] leading-4 text-slate-400">{hint}</span>}
    </label>
  )
}

export const inputClass = 'h-10 rounded-lg border border-slate-200 bg-white px-3 text-xs text-[#173a5b] outline-none transition focus:border-cyan-400 focus:ring-4 focus:ring-cyan-500/10'

export function Loading({ label = 'Loading' }: { label?: string }) {
  return (
    <div className="flex items-center justify-center gap-2 p-10 text-xs text-slate-400">
      <LoaderCircle className="size-4 animate-spin" />
      {label}
    </div>
  )
}

export function Empty({ title, body, icon: Icon = Inbox }: { title: string; body: string; icon?: LucideIcon }) {
  return (
    <div className="flex flex-col items-center px-6 py-12 text-center">
      <span className="flex size-10 items-center justify-center rounded-xl bg-slate-100 text-slate-400"><Icon className="size-5" /></span>
      <h3 className="mt-3 text-sm font-semibold text-[#102d4b]">{title}</h3>
      <p className="mt-1 max-w-md text-xs leading-5 text-slate-500">{body}</p>
    </div>
  )
}

export function ErrorNotice({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div role="alert" className="flex flex-col gap-3 rounded-xl border border-rose-200 bg-rose-50/60 p-4 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex items-start gap-2.5">
        <AlertTriangle className="mt-0.5 size-4 shrink-0 text-rose-600" />
        <p className="text-xs leading-5 text-rose-800">{message}</p>
      </div>
      {onRetry && <Button variant="danger" onClick={onRetry} className="shrink-0">Try again</Button>}
    </div>
  )
}

/**
 * Horizontal bar used for distributions. Width is a percentage of the largest
 * bucket so the longest bar always fills the track.
 */
export function BarRow({ label, value, total, tone = 'info' }: { label: string; value: number; total: number; tone?: Tone }) {
  const percent = total > 0 ? Math.round((value / total) * 100) : 0
  const barTone: Record<Tone, string> = { neutral: 'bg-slate-300', info: 'bg-cyan-500', success: 'bg-emerald-500', warning: 'bg-amber-500', danger: 'bg-rose-500', muted: 'bg-slate-200' }
  return (
    <div className="flex items-center gap-3">
      <span className="w-32 shrink-0 truncate text-[11px] font-medium text-slate-600" title={label}>{label}</span>
      <span className="h-2 flex-1 overflow-hidden rounded-full bg-slate-100">
        <span className={cn('block h-full rounded-full transition-all', barTone[tone])} style={{ width: `${Math.max(percent, value > 0 ? 2 : 0)}%` }} />
      </span>
      <span className="w-14 shrink-0 text-right text-[11px] font-semibold tabular-nums text-[#102d4b]">{value}</span>
    </div>
  )
}

export function ViewHeader({ eyebrow, title, description, children }: {
  eyebrow: string; title: string; description: string; children?: React.ReactNode
}) {
  return (
    <div className="mb-6 flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
      <div>
        <div className="mb-2 text-[10px] font-bold uppercase tracking-[0.18em] text-primary">{eyebrow}</div>
        <h1 className="text-balance text-[28px] font-semibold tracking-[-0.04em] text-[#102d4b] sm:text-[32px]">
          {title}<span className="text-cyan-500">.</span>
        </h1>
        <p className="mt-1 max-w-2xl text-[13px] leading-5 text-slate-500">{description}</p>
      </div>
      {children && <div className="flex shrink-0 flex-wrap items-center gap-2">{children}</div>}
    </div>
  )
}
