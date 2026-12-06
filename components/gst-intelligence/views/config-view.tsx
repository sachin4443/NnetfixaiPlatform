'use client'

import { useState } from 'react'
import { Settings2, Sigma } from 'lucide-react'
import { ROUNDING_POLICIES } from '@/lib/gst-intelligence/constants'
import { Card, CardHeader, Field, ViewHeader, inputClass } from '../primitives'
import type { SurfaceProps } from './shared'
import { Pill, SimpleTable } from './bits'

/** Mirrors the engine's rounding (half-up, never banker's) for the preview only. */
function round(value: number, policy: string, places: number) {
  const half = (shifted: number) => Math.trunc(shifted >= 0 ? shifted + 0.5 : shifted - 0.5)
  switch (policy) {
    case 'ROUND_HALF_UP_TO_RUPEE': return half(value)
    case 'TRUNCATE_TO_RUPEE': return Math.trunc(value)
    case 'ROUND_HALF_UP_TO_PAISE': return half(value * 10 ** places) / 10 ** places
    default: return value
  }
}

const POLICY_NOTE: Record<string, string> = {
  ROUND_HALF_UP_TO_RUPEE: 'Tax payable rounded to the nearest rupee; 0.50 goes up (Section 170).',
  ROUND_HALF_UP_TO_PAISE: 'Kept to paise; used on invoices where each line is shown to two decimals.',
  TRUNCATE_TO_RUPEE: 'Paise dropped. Not the statutory rule; kept for reconciling legacy systems.',
  NO_ROUNDING: 'Exact value. For analysis only, never for a return.',
}

/** Menu 15 — Engine Configuration: the rounding and precision policy. */
export function ConfigView({ engineConfig }: SurfaceProps) {
  const [amount, setAmount] = useState('12345.495')
  const value = Number(amount) || 0
  const places = Number(engineConfig.amountDecimalPlaces ?? 2) || 2
  const active = String(engineConfig.roundingPolicy ?? 'ROUND_HALF_UP_TO_RUPEE')

  return (
    <div className="space-y-5">
      <ViewHeader eyebrow="Menu 15 · Engine Configuration" title="Rounding & precision policy" description="The rounding policy is stored with every calculation, because two policies can differ by a rupee on a large invoice. Change it under Engine settings (key roundingPolicy)." />
      <Card>
        <CardHeader title="Policy preview" icon={Sigma} />
        <div className="px-5 py-4"><Field label="Amount to round (₹)" className="max-w-xs"><input value={amount} onChange={(event) => setAmount(event.target.value)} className={inputClass} inputMode="decimal" /></Field></div>
        <SimpleTable
          head={['Policy', 'Result', 'Use', '']}
          rows={ROUNDING_POLICIES.map((policy) => [
            <span key="p" className="font-mono font-semibold text-[#173a5b]">{policy}</span>,
            round(value, policy, places).toLocaleString('en-IN', { maximumFractionDigits: 6 }),
            POLICY_NOTE[policy],
            policy === active ? <Pill key="a" tone="success">In use</Pill> : '',
          ])}
        />
      </Card>
      <Card>
        <CardHeader title="Current engine settings" subtitle="Defaults merged with the values saved for your organisation." icon={Settings2} />
        <SimpleTable
          head={['Setting', 'Value']}
          rows={Object.entries(engineConfig).map(([key, setting]) => [<span key="k" className="font-mono">{key}</span>, typeof setting === 'object' ? JSON.stringify(setting) : String(setting)])}
        />
      </Card>
    </div>
  )
}
