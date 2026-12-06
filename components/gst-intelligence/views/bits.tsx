'use client'

import { AlertTriangle } from 'lucide-react'
import { Badge, Card, CardHeader, type Tone } from '../primitives'

/** Conditions an engine could not resolve on its own; shown, never hidden. */
export function Warnings({ items, title = 'Engine warnings' }: { items?: string[]; title?: string }) {
  const list = (items ?? []).filter(Boolean)
  if (!list.length) return null
  return (
    <Card>
      <CardHeader title={title} subtitle="Check these before relying on the result." icon={AlertTriangle} />
      <ul className="space-y-1.5 px-5 py-4">
        {list.map((warning) => <li key={warning} className="text-[11px] leading-5 text-amber-800">• {warning}</li>)}
      </ul>
    </Card>
  )
}

/** A simple table: rows of cells, first row of `head` as headings. */
export function SimpleTable({ head, rows, empty = 'Nothing to show yet.' }: { head: string[]; rows: React.ReactNode[][]; empty?: string }) {
  if (!rows.length) return <p className="px-5 py-6 text-center text-[11px] text-slate-400">{empty}</p>
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[640px] text-left text-[11px]">
        <thead className="border-b border-slate-100 bg-slate-50/70 text-[10px] uppercase tracking-[0.08em] text-slate-500">
          <tr>{head.map((heading) => <th key={heading} className="px-4 py-2.5 font-semibold">{heading}</th>)}</tr>
        </thead>
        <tbody className="divide-y divide-slate-100 text-slate-600">
          {rows.map((cells, index) => (
            <tr key={index} className="align-top hover:bg-slate-50/60">
              {cells.map((cell, cellIndex) => <td key={cellIndex} className="px-4 py-2.5">{cell}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

export function Pill({ children, tone = 'neutral' }: { children: React.ReactNode; tone?: Tone }) {
  return <Badge tone={tone}>{children}</Badge>
}

/** Result banner after a workflow action. */
export function Outcome({ kind, message }: { kind: 'ok' | 'error'; message: string }) {
  return (
    <p role={kind === 'error' ? 'alert' : 'status'} className={`rounded-lg px-3 py-2 text-[11px] leading-5 ${kind === 'error' ? 'bg-rose-50 text-rose-800' : 'bg-emerald-50 text-emerald-800'}`}>
      {message}
    </p>
  )
}

export const fileInputClass = 'block w-full text-[11px] text-slate-600 file:mr-3 file:rounded-lg file:border-0 file:bg-[#08233f] file:px-3 file:py-2 file:text-[11px] file:font-semibold file:text-white'
