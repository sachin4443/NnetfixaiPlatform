import { apiAuthError } from '@/lib/require-api-user'
import { NextResponse, type NextRequest } from 'next/server'
import { sql } from 'drizzle-orm'
import { db } from '@/lib/db/index'
import { crudContext, resolveGstActor } from '@/lib/gst-intelligence/api-context'
import { newCorrelationId } from '@/lib/gst-intelligence/crud'
import { ensureGstSchema } from '@/lib/gst-intelligence/ddl'
import {
  calculateTax,
  computeInterest,
  computeLateFee,
  computePreDeposit,
  loadEngineConfig,
  resolveRate,
} from '@/lib/gst-intelligence/engines'
import { APPEAL_FORUMS, SUPPLY_TYPES } from '@/lib/gst-intelligence/constants'
import { withTenant } from '@/lib/db/tenant-context'

export const dynamic = 'force-dynamic'

type Body = {
  mode?: unknown
  taxableValue?: unknown
  code?: unknown
  codeType?: unknown
  supplyType?: unknown
  supplyDate?: unknown
  jurisdictionCode?: unknown
  reverseCharge?: unknown
  save?: unknown
  // interest
  taxAmount?: unknown
  dueDate?: unknown
  paidDate?: unknown
  basis?: unknown
  netCashLiability?: unknown
  // late fee
  form?: unknown
  filedDate?: unknown
  nilReturn?: unknown
  turnover?: unknown
  // pre-deposit
  forum?: unknown
  disputedTax?: unknown
  disputedPenalty?: unknown
  disputedInterest?: unknown
  disputedFee?: unknown
  alreadyDeposited?: unknown
}

function number(value: unknown, fallback = 0): number {
  if (value === null || value === undefined || value === '') return fallback
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : fallback
}

function optionalString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined
}

/**
 * The deterministic calculation endpoint.
 *
 * Four modes share one route because they are the four statutory computations
 * the module performs: tax, interest under Section 50, late fee under Section 47
 * and appeal pre-deposit under Sections 107 to 118. Rate resolution is exposed
 * separately so the bitemporal walk can be inspected on its own.
 *
 * A calculation may be persisted with `save: true`, which stores the input
 * snapshot, the rule version and the rounding policy so the result can be
 * reproduced exactly years later.
 */
async function handlePOST(request: NextRequest) {
  const actor = await resolveGstActor(request)
  if (!actor) return apiAuthError(request)

  await ensureGstSchema()

  const body = (await request.json().catch(() => null)) as Body | null
  if (!body) return NextResponse.json({ error: 'No calculation supplied' }, { status: 400 })

  const searchParams = request.nextUrl.searchParams
  const context = crudContext(actor, searchParams)
  const mode = optionalString(body.mode) ?? 'tax'
  const config = await loadEngineConfig(actor.userId)

  try {
    if (mode === 'rate') {
      const code = optionalString(body.code)
      if (!code) return NextResponse.json({ error: 'An HSN or SAC code is required to resolve a rate' }, { status: 400 })
      const rate = await resolveRate({
        ownerUserId: actor.userId,
        code,
        codeType: optionalString(body.codeType),
        supplyType: optionalString(body.supplyType),
        supplyDate: optionalString(body.supplyDate),
        jurisdictionCode: optionalString(body.jurisdictionCode) ?? context.jurisdictionCode ?? undefined,
      })
      return NextResponse.json({ mode, rate, config })
    }

    if (mode === 'interest') {
      const dueDate = optionalString(body.dueDate)
      if (!dueDate) return NextResponse.json({ error: 'A due date is required to compute interest' }, { status: 400 })
      const basis = optionalString(body.basis)
      const allowed = ['DELAYED_PAYMENT', 'UNDUE_REFUND', 'WRONG_ITC', 'APPELLATE']
      if (basis && !allowed.includes(basis)) {
        return NextResponse.json({ error: `Unknown interest basis "${basis}". Use one of ${allowed.join(', ')}.` }, { status: 400 })
      }
      const interest = computeInterest({
        taxAmount: number(body.taxAmount),
        dueDate,
        paidDate: optionalString(body.paidDate) ?? null,
        basis: (basis as 'DELAYED_PAYMENT' | 'UNDUE_REFUND' | 'WRONG_ITC' | 'APPELLATE') ?? 'DELAYED_PAYMENT',
        netCashLiability: body.netCashLiability === null || body.netCashLiability === undefined ? null : number(body.netCashLiability),
      })
      return NextResponse.json({ mode, interest, config })
    }

    if (mode === 'latefee') {
      const form = optionalString(body.form)
      const dueDate = optionalString(body.dueDate)
      if (!form || !dueDate) return NextResponse.json({ error: 'A return form and a due date are required to compute a late fee' }, { status: 400 })
      const lateFee = computeLateFee({
        form,
        dueDate,
        filedDate: optionalString(body.filedDate) ?? null,
        nilReturn: Boolean(body.nilReturn),
        turnover: body.turnover === null || body.turnover === undefined ? null : number(body.turnover),
      })
      return NextResponse.json({ mode, lateFee, config })
    }

    if (mode === 'predeposit') {
      const forum = optionalString(body.forum)
      if (!forum) return NextResponse.json({ error: 'An appeal forum is required to compute a pre-deposit' }, { status: 400 })
      if (!APPEAL_FORUMS.includes(forum as (typeof APPEAL_FORUMS)[number])) {
        return NextResponse.json({ error: `Unknown appeal forum "${forum}". Use one of ${APPEAL_FORUMS.join(', ')}.` }, { status: 400 })
      }
      const preDeposit = computePreDeposit({
        forum,
        disputedTax: number(body.disputedTax),
        disputedPenalty: number(body.disputedPenalty),
        disputedInterest: number(body.disputedInterest),
        disputedFee: number(body.disputedFee),
        alreadyDeposited: number(body.alreadyDeposited),
      })
      return NextResponse.json({ mode, preDeposit, config })
    }

    if (mode !== 'tax') {
      return NextResponse.json({ error: `Unknown calculation mode "${mode}". Use tax, rate, interest, latefee or predeposit.` }, { status: 400 })
    }

    const code = optionalString(body.code)
    if (!code) return NextResponse.json({ error: 'An HSN or SAC code is required to calculate tax' }, { status: 400 })

    const supplyType = optionalString(body.supplyType)
    if (supplyType && !SUPPLY_TYPES.includes(supplyType as (typeof SUPPLY_TYPES)[number])) {
      return NextResponse.json({ error: `Unknown supply type "${supplyType}". Use one of ${SUPPLY_TYPES.join(', ')}.` }, { status: 400 })
    }

    const calculation = await calculateTax({
      ownerUserId: actor.userId,
      taxableValue: number(body.taxableValue),
      code,
      codeType: optionalString(body.codeType),
      supplyType,
      supplyDate: optionalString(body.supplyDate),
      jurisdictionCode: optionalString(body.jurisdictionCode) ?? context.jurisdictionCode ?? undefined,
      reverseCharge: Boolean(body.reverseCharge),
    })

    let savedId: string | null = null
    if (body.save === true) {
      const correlationId = newCorrelationId('calc')
      // The provisions applied travel inside the input snapshot: the run table
      // stores the reproducible inputs, not a separate citation column.
      const snapshot = { ...calculation.inputSnapshot, provisionsApplied: calculation.provisionsApplied }
      const result = await db.execute(
        sql`insert into gst.calculation_runs
            (owner_user_id, company_id, jurisdiction_code, correlation_id, calculation_type,
             hsn_sac_code, supply_type, as_of_date, taxable_value, cgst_rate, sgst_rate,
             igst_rate, cess_rate, cgst_amount, sgst_amount, igst_amount, cess_amount,
             total_tax, invoice_total, rounding_policy, rule_version, input_snapshot, steps, warnings)
            values
            (${actor.userId}, ${context.companyId}, ${calculation.jurisdictionCode}, ${correlationId}, 'TAX',
             ${code}, ${calculation.supplyType}, ${calculation.supplyDate}, ${calculation.taxableValue},
             ${calculation.rate.cgstRate}, ${calculation.rate.sgstRate}, ${calculation.rate.igstRate}, ${calculation.rate.cessRate},
             ${headAmount(calculation.heads, 'CGST')}, ${headAmount(calculation.heads, 'SGST') + headAmount(calculation.heads, 'UTGST')},
             ${headAmount(calculation.heads, 'IGST')}, ${headAmount(calculation.heads, 'Compensation Cess')},
             ${calculation.totalTax}, ${calculation.invoiceTotal}, ${calculation.roundingPolicy},
             ${String(config.engineVersion)},
             ${JSON.stringify(snapshot)}::jsonb,
             ${JSON.stringify(calculation.steps)}::jsonb,
             ${JSON.stringify(calculation.warnings)}::jsonb)
            returning id`,
      )
      savedId = String((result.rows[0] as { id?: string } | undefined)?.id ?? '')
    }

    return NextResponse.json({ mode, calculation, config, savedId })
  } catch (error) {
    console.error('GST calculation failed:', error instanceof Error ? error.message.slice(0, 500) : error)
    return NextResponse.json({ error: 'The calculation could not be completed. Check the inputs, or contact your administrator.' }, { status: 500 })
  }
}

function headAmount(heads: { head: string; rounded: number }[], name: string): number {
  return heads.filter((head) => head.head === name).reduce((sum, head) => sum + head.rounded, 0)
}

// Each request runs in its own organisation context (see lib/db/tenant-context.ts).
export const POST = withTenant(handlePOST)
