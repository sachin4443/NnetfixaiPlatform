'use client'

import { useMemo, useState } from 'react'
import { Check, ChevronLeft, ChevronRight, LandPlot, Save } from 'lucide-react'
import { ENTITIES, type FieldSpec } from '@/lib/property-intelligence/registry'
import type { ViewContext } from '../workspace'
import { Badge, Button, Card, CardHeader, Field, inputClass } from '../primitives'

const PROPERTY = ENTITIES.find((entity) => entity.key === 'property')!

/**
 * Menu 02 · Property creation wizard.
 *
 * The steps are the property entity's own fieldset groups, in declaration order,
 * so the wizard can never ask for a field the database does not store or skip
 * one it does. Mandatory fields block progression rather than failing at save.
 */
export function PropertyWizardView({ context, onCreated }: { context: ViewContext; onCreated: () => void }) {
  const { companyId, lookups, onNotice, onNavigate } = context
  const [step, setStep] = useState(0)
  const [values, setValues] = useState<Record<string, unknown>>({})
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const steps = useMemo(() => {
    const order: string[] = []
    const buckets = new Map<string, FieldSpec[]>()
    for (const field of PROPERTY.columns) {
      if (field.column === 'company_id' || field.column === 'property_id') continue
      const group = field.group ?? 'Details'
      if (!buckets.has(group)) {
        buckets.set(group, [])
        order.push(group)
      }
      buckets.get(group)!.push(field)
    }
    return order.map((group) => ({ group, fields: buckets.get(group)! }))
  }, [])

  const set = (key: string, value: unknown) => setValues((previous) => ({ ...previous, [key]: value }))

  const missingInStep = steps[step]?.fields.filter((field) => field.required && !values[field.key]) ?? []
  const totalRequired = steps.flatMap((entry) => entry.fields).filter((field) => field.required)
  const completedRequired = totalRequired.filter((field) => values[field.key]).length

  async function save() {
    if (!companyId) {
      setError('Select a company above before creating the property.')
      return
    }
    setSaving(true)
    setError(null)

    const payload: Record<string, unknown> = { companyId }
    for (const field of PROPERTY.columns) {
      if (field.column === 'company_id' || field.column === 'property_id') continue
      const raw = values[field.key]
      if (raw === '' || raw === null || raw === undefined) {
        payload[field.key] = null
        continue
      }
      if (field.type === 'boolean') {
        payload[field.key] = raw === true || raw === 'true'
        continue
      }
      if (field.type === 'json') {
        try {
          payload[field.key] = typeof raw === 'string' ? JSON.parse(raw) : raw
        } catch {
          setSaving(false)
          setError(`${field.label} must contain valid JSON.`)
          return
        }
        continue
      }
      payload[field.key] = raw
    }

    const response = await fetch('/api/property-intelligence/records', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ entity: 'property', data: payload }),
    })
    const body = await response.json().catch(() => null)
    setSaving(false)

    if (!response.ok) {
      const details = body?.details
      setError(Array.isArray(details) && details.length > 0 ? details.join(' · ') : body?.error ?? 'Could not create the property')
      return
    }

    onNotice(`Property "${body?.record?.property_name ?? payload.propertyName}" created and stored in PostgreSQL.`)
    onCreated()
    setValues({})
    setStep(0)
    onNavigate('Company Selection & Property Master')
  }

  function renderField(field: FieldSpec) {
    const value = values[field.key] ?? ''
    if (field.type === 'select') {
      return (
        <select value={String(value)} onChange={(event) => set(field.key, event.target.value)} className={inputClass}>
          <option value="">Not specified</option>
          {(field.options ?? []).map((option) => <option key={option} value={option}>{option}</option>)}
        </select>
      )
    }
    if (field.type === 'boolean') {
      return (
        <select value={value === '' ? '' : value === true || value === 'true' ? 'true' : 'false'} onChange={(event) => set(field.key, event.target.value === '' ? '' : event.target.value === 'true')} className={inputClass}>
          <option value="">Not specified</option>
          <option value="true">Yes</option>
          <option value="false">No</option>
        </select>
      )
    }
    if (field.type === 'reference') {
      const options = lookups[field.ref ?? ''] ?? []
      return (
        <select value={String(value)} onChange={(event) => set(field.key, event.target.value)} className={inputClass}>
          <option value="">Not linked</option>
          {options.map((option) => <option key={option.id} value={option.id}>{option.label || option.id.slice(0, 8)}</option>)}
        </select>
      )
    }
    if (field.type === 'textarea' || field.type === 'json') {
      return <textarea value={String(value)} onChange={(event) => set(field.key, event.target.value)} rows={3} className={`${inputClass} h-auto py-2 leading-5`} />
    }
    return (
      <input
        type={field.type === 'number' ? 'number' : field.type === 'date' ? 'date' : 'text'}
        step={field.type === 'number' ? field.step ?? 'any' : undefined}
        value={String(value)}
        onChange={(event) => set(field.key, event.target.value)}
        className={inputClass}
      />
    )
  }

  const current = steps[step]

  return (
    <div className="space-y-5">
      <Card>
        <CardHeader
          title="Property creation wizard"
          subtitle={`${PROPERTY.columns.length} governed fields across ${steps.length} steps · stored in ${PROPERTY.table}`}
          icon={LandPlot}
          action={<Badge tone={companyId ? 'success' : 'warning'}>{companyId ? 'Company in scope' : 'No company selected'}</Badge>}
        />

        <div className="border-b border-slate-100 px-5 py-4">
          <ol className="flex flex-wrap gap-1.5">
            {steps.map((entry, index) => {
              const done = index < step
              const active = index === step
              const blocked = entry.fields.some((field) => field.required && !values[field.key])
              return (
                <li key={entry.group}>
                  <button
                    onClick={() => !blocked && setStep(index)}
                    disabled={blocked && !done && !active}
                    aria-current={active ? 'step' : undefined}
                    className={`inline-flex items-center gap-2 rounded-lg px-3 py-1.5 text-[11px] font-semibold transition disabled:cursor-not-allowed disabled:opacity-45 ${active ? 'bg-[#08233f] text-white' : done ? 'bg-emerald-50 text-emerald-700' : 'border border-slate-200 bg-white text-slate-500 hover:bg-slate-50'}`}
                  >
                    <span className={`flex size-4 items-center justify-center rounded-full text-[9px] font-bold ${active ? 'bg-white/20' : done ? 'bg-emerald-200' : 'bg-slate-100'}`}>
                      {done ? <Check className="size-2.5" /> : index + 1}
                    </span>
                    {entry.group}
                  </button>
                </li>
              )
            })}
          </ol>
          <div className="mt-3 flex items-center gap-3">
            <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-100">
              <span className="block h-full rounded-full bg-cyan-500 transition-all" style={{ width: `${totalRequired.length === 0 ? 100 : (completedRequired / totalRequired.length) * 100}%` }} />
            </span>
            <span className="text-[10px] font-semibold tabular-nums text-slate-500">{completedRequired}/{totalRequired.length} mandatory fields</span>
          </div>
        </div>

        <div className="p-5">
          <h3 className="mb-1 text-sm font-bold text-[#102d4b]">{current.group}</h3>
          <p className="mb-4 text-[11px] text-slate-500">Step {step + 1} of {steps.length}. Fields marked * are mandatory before the property can be saved.</p>
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {current.fields.map((field) => (
              <Field
                key={field.column}
                label={field.required ? `${field.label} *` : field.label}
                hint={field.hint}
                className={field.type === 'textarea' || field.type === 'json' ? 'md:col-span-2 xl:col-span-3' : undefined}
              >
                {renderField(field)}
              </Field>
            ))}
          </div>

          {missingInStep.length > 0 && (
            <p className="mt-4 rounded-lg border border-amber-200 bg-amber-50/70 px-4 py-2.5 text-[11px] leading-4 text-amber-900">
              Still required in this step: {missingInStep.map((field) => field.label).join(', ')}.
            </p>
          )}
          {error && <p role="alert" className="mt-4 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-[11px] leading-5 text-rose-800">{error}</p>}
        </div>

        <div className="flex items-center justify-between gap-2 border-t border-slate-100 px-5 py-4">
          <Button variant="ghost" onClick={() => setStep((previous) => Math.max(0, previous - 1))} disabled={step === 0}>
            <ChevronLeft className="size-3.5" />Back
          </Button>
          <div className="flex items-center gap-2">
            {step < steps.length - 1 ? (
              <Button variant="primary" onClick={() => setStep((previous) => previous + 1)} disabled={missingInStep.length > 0}>
                Next step<ChevronRight className="size-3.5" />
              </Button>
            ) : (
              <Button variant="primary" onClick={() => void save()} disabled={saving || !companyId || totalRequired.some((field) => !values[field.key])}>
                <Save className="size-3.5" />{saving ? 'Creating…' : 'Create property'}
              </Button>
            )}
          </div>
        </div>
      </Card>
    </div>
  )
}
