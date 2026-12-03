'use client'

import { AlertTriangle, CheckCircle2, Clock, LandPlot, ShieldCheck } from 'lucide-react'
import type { ViewContext } from '../workspace'
import { Badge, Button, Card, CardHeader, Empty, ErrorNotice, Loading, Metric, approvalTone } from '../primitives'
import { useSurface } from './use-surface'

type ChecklistRow = {
  key: string
  label: string
  requiredOutcome: string
  status: string
  result: string
  dateChecked: string
  referenceNumber: string
  mismatchDetail: string
  recordId: string | null
}

/**
 * Menu 06 · Verification checklist.
 *
 * The fixed list of government records a Tamil Nadu property must be verified
 * against, with the outcome each one has to produce. A row is only "verified"
 * when a stored government_verifications record says so — the checklist never
 * infers a result the user has not recorded.
 */
export function VerificationChecklistView({ context }: { context: ViewContext }) {
  const { companyId, propertyId, onNavigate } = context
  const { data, error, isLoading, mutate } = useSurface<{ checklist: ChecklistRow[] }>('verification', { companyId, propertyId })

  if (!propertyId) {
    return (
      <Card>
        <Empty
          title="Select a property to run its verification checklist"
          body="Each government record — patta, chitta, adangal, A-register, FMB, encumbrance certificate and the rest — is verified per property. Choose one in the scope bar above."
          icon={ShieldCheck}
        />
        <div className="flex justify-center pb-6">
          <Button variant="secondary" onClick={() => onNavigate('Company Selection & Property Master')}>Open property master</Button>
        </div>
      </Card>
    )
  }

  if (error) return <ErrorNotice message={error.message} onRetry={() => void mutate()} />
  if (isLoading && !data) return <Loading label="Loading the verification checklist" />

  const rows = data?.checklist ?? []
  const checked = rows.filter((row) => row.recordId)
  const clear = rows.filter((row) => row.result === 'Clear' || row.result === 'Match')
  const adverse = rows.filter((row) => ['Mismatch', 'Adverse', 'Mismatch found'].includes(row.result))
  const pending = rows.length - checked.length

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <Metric label="Checks required" value={rows.length} detail="Fixed government record set" icon={ShieldCheck} />
        <Metric label="Verified" value={checked.length} detail={`${pending} still pending`} icon={CheckCircle2} tone={pending === 0 ? 'success' : 'warning'} />
        <Metric label="Clear" value={clear.length} detail="No discrepancy found" icon={LandPlot} tone="success" />
        <Metric label="Adverse or mismatch" value={adverse.length} detail="Blocks a clean title opinion" icon={AlertTriangle} tone={adverse.length > 0 ? 'danger' : 'success'} />
      </div>

      <Card>
        <CardHeader
          title="Government record verification"
          subtitle="Each row states the outcome the record must produce before it counts as verified."
          icon={ShieldCheck}
          action={
            <>
              <Button variant="secondary" onClick={() => void mutate()}>Refresh</Button>
              <Button variant="primary" onClick={() => onNavigate('Government Land Records')}>Record a verification</Button>
            </>
          }
        />
        {rows.length === 0 ? (
          <Empty title="No checklist configured" body="The verification types come from the engine configuration. Restore the defaults under Property Engine Configuration." icon={ShieldCheck} />
        ) : (
          <ul className="divide-y divide-slate-50">
            {rows.map((row) => (
              <li key={row.key} className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center">
                <span className={`flex size-9 shrink-0 items-center justify-center rounded-lg ${row.recordId ? (adverse.some((item) => item.key === row.key) ? 'bg-rose-50 text-rose-600' : 'bg-emerald-50 text-emerald-600') : 'bg-slate-100 text-slate-400'}`}>
                  {row.recordId ? (adverse.some((item) => item.key === row.key) ? <AlertTriangle className="size-4" /> : <CheckCircle2 className="size-4" />) : <Clock className="size-4" />}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-xs font-bold text-[#102d4b]">{row.label}</span>
                  <span className="mt-0.5 block text-[11px] leading-4 text-slate-500">Required outcome: {row.requiredOutcome}</span>
                  {row.mismatchDetail && <span className="mt-1 block text-[11px] leading-4 text-rose-700">{row.mismatchDetail}</span>}
                </span>
                <span className="flex shrink-0 flex-wrap items-center justify-end gap-2">
                  {row.referenceNumber && <code className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] text-slate-600">{row.referenceNumber}</code>}
                  {row.dateChecked && <span className="text-[10px] tabular-nums text-slate-400">{row.dateChecked.slice(0, 10)}</span>}
                  <Badge tone={approvalTone(row.result)}>{row.result}</Badge>
                  <Badge tone={row.status === 'Completed' ? 'success' : 'muted'}>{row.status}</Badge>
                </span>
              </li>
            ))}
          </ul>
        )}
      </Card>

      {pending > 0 && (
        <div className="rounded-xl border border-amber-200 bg-amber-50/60 p-4">
          <p className="text-xs font-bold text-amber-900">{pending} verification{pending === 1 ? '' : 's'} not yet recorded</p>
          <p className="mt-1 text-[11px] leading-5 text-amber-800">
            Until every required government record is verified, the risk engine reports the affected dimensions as missing evidence and the due diligence report cannot issue a clean title opinion. Record each verification with its reference number and date so the conclusion is traceable.
          </p>
        </div>
      )}
    </div>
  )
}
