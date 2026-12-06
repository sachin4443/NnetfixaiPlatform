'use client'

import type { ReactNode } from 'react'

/** Small shared building blocks for the Root console and organisation settings. */

export async function api<T = Record<string, unknown>>(url: string, init?: RequestInit & { json?: unknown }): Promise<{ ok: boolean; status: number; data: T & { error?: string } }> {
  const response = await fetch(url, {
    ...init,
    headers: { ...(init?.json !== undefined ? { 'Content-Type': 'application/json' } : {}), ...(init?.headers ?? {}) },
    body: init?.json !== undefined ? JSON.stringify(init.json) : init?.body,
    cache: 'no-store',
  })
  const data = await response.json().catch(() => ({ error: `Server answered ${response.status}.` }))
  return { ok: response.ok, status: response.status, data }
}

export function Card({ title, actions, children, className = '' }: { title?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`rounded-xl border border-slate-200 bg-white shadow-sm ${className}`}>
      {(title || actions) && <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-5 py-3"><h2 className="text-sm font-bold text-[#102d4b]">{title}</h2><div className="flex flex-wrap gap-2">{actions}</div></div>}
      <div className="p-5">{children}</div>
    </section>
  )
}

export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="flex flex-col gap-1 text-xs font-semibold text-slate-600">
      <span>{label}</span>
      {children}
      {hint && <span className="text-[11px] font-normal text-slate-400">{hint}</span>}
    </label>
  )
}

export const inputClass = 'h-9 rounded-lg border border-slate-200 bg-white px-3 text-sm font-normal text-slate-800 outline-none focus:border-cyan-500 focus:ring-2 focus:ring-cyan-100 disabled:bg-slate-50'

export function Button({ children, onClick, variant = 'primary', disabled, type = 'button', title }: { children: ReactNode; onClick?: () => void; variant?: 'primary' | 'secondary' | 'danger'; disabled?: boolean; type?: 'button' | 'submit'; title?: string }) {
  const style = variant === 'primary' ? 'bg-primary text-white hover:bg-cyan-700' : variant === 'danger' ? 'bg-red-600 text-white hover:bg-red-700' : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
  return <button type={type} title={title} onClick={onClick} disabled={disabled} className={`inline-flex h-9 items-center justify-center gap-2 rounded-lg px-3 text-xs font-semibold shadow-sm disabled:cursor-not-allowed disabled:opacity-50 ${style}`}>{children}</button>
}

const TONES: Record<string, string> = {
  Active: 'bg-emerald-50 text-emerald-700', Ready: 'bg-emerald-50 text-emerald-700', Paid: 'bg-emerald-50 text-emerald-700', success: 'bg-emerald-50 text-emerald-700', sent: 'bg-emerald-50 text-emerald-700', Confirmed: 'bg-emerald-50 text-emerald-700',
  'Pending activation': 'bg-amber-50 text-amber-700', Pending: 'bg-amber-50 text-amber-700', Provisioning: 'bg-sky-50 text-sky-700', running: 'bg-sky-50 text-sky-700',
  Suspended: 'bg-red-50 text-red-700', Failed: 'bg-red-50 text-red-700', failed: 'bg-red-50 text-red-700', Overdue: 'bg-red-50 text-red-700',
  Inactive: 'bg-slate-100 text-slate-600', Archived: 'bg-slate-100 text-slate-600', Cancelled: 'bg-slate-100 text-slate-600',
}
export function Badge({ value }: { value: string | null | undefined }) {
  if (!value) return <span className="text-slate-300">—</span>
  return <span className={`inline-flex rounded-full px-2 py-0.5 text-[11px] font-semibold ${TONES[value] ?? 'bg-slate-100 text-slate-600'}`}>{value}</span>
}

export function Message({ tone, children }: { tone: 'error' | 'ok' | 'info'; children: ReactNode }) {
  const style = tone === 'error' ? 'border-red-200 bg-red-50 text-red-700' : tone === 'ok' ? 'border-emerald-200 bg-emerald-50 text-emerald-700' : 'border-sky-200 bg-sky-50 text-sky-700'
  return <div role={tone === 'error' ? 'alert' : 'status'} className={`rounded-lg border px-3 py-2 text-xs font-semibold ${style}`}>{children}</div>
}

export function Table({ head, children, empty }: { head: ReactNode[]; children: ReactNode; empty?: boolean }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[640px] text-left text-xs">
        <thead><tr className="border-b border-slate-100 text-[10px] uppercase tracking-wider text-slate-400">{head.map((cell, i) => <th key={i} className="px-3 py-2 font-bold">{cell}</th>)}</tr></thead>
        <tbody className="divide-y divide-slate-50">{children}</tbody>
      </table>
      {empty && <div className="py-8 text-center text-xs text-slate-400">Nothing here yet.</div>}
    </div>
  )
}

export function Td({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <td className={`px-3 py-2 align-top text-slate-700 ${className}`}>{children}</td>
}

export const fmtDate = (value: string | null | undefined) => value ? new Date(value).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }) : '—'
export const fmtMoney = (value: number | string | null | undefined, currency = 'INR') => value === null || value === undefined ? '—' : new Intl.NumberFormat('en-IN', { style: 'currency', currency, maximumFractionDigits: 2 }).format(Number(value))
