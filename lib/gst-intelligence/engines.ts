import { sql, type SQL } from 'drizzle-orm'
import { companyCondition } from './scope'
import { db } from '@/lib/db/index'
import {
  BLOCKED_CREDIT_CATEGORIES,
  COMMAND_CENTRE_KPIS,
  DIMENSION_GROUPS,
  ENGINE_CONFIG_DEFAULTS,
  GST_AGENTS,
  GST_STATUTORY_FAMILIES,
  HISTORICAL_LAW_FAMILIES,
  HISTORICAL_TIMELINE,
  INTEREST_RATES,
  ITC_CONDITIONS,
  JURISDICTIONS,
  LATE_FEES,
  LIMITATION_RULES,
  MATURITY_LEVELS,
  MCP_TOOLS,
  NOTICE_WORKFLOW,
  OFFICIAL_SOURCES,
  PRE_DEPOSIT,
  RATE_SCHEDULE,
  REMEDY_CATALOGUE,
  REMEDY_OUTPUT_PARTS,
  RESEARCH_ANSWER_PARTS,
  RETURN_FORMS,
  ROUNDING_POLICIES,
  SUPPLY_TYPES,
  jurisdictionForStateCode,
  localTaxHead,
  parseGstin,
} from './constants'
import { ENTITIES } from './registry'

/**
 * The GST Intelligence computational engines.
 *
 * Every number this module shows is produced here, from live PostgreSQL rows or
 * from the statutory constants, and every result carries the provision it was
 * computed under. Nothing is estimated silently: where the engine lacks the
 * evidence to reach a conclusion it says so explicitly rather than guessing.
 *
 * Two rules shape the whole file:
 *  - Determinism. The same inputs, the same rate row and the same rounding
 *    policy always produce the same output, and the input snapshot is returned
 *    so a calculation can be reproduced years later.
 *  - No fabricated law. Provisions are cited by reference and heading. Operative
 *    wording is only ever quoted from an ingested, source-verified document.
 */

/**
 * A Postgres array literal built from bound parameters. Drizzle expands a bare
 * JS array into a tuple "($1, $2)", which `= any(...)` cannot read.
 */
export function sqlArray(values: string[], type: 'text' | 'uuid' = 'text'): SQL {
  const items = values.length ? sql.join(values.map((value) => sql`${value}`), sql`, `) : sql``
  return type === 'uuid' ? sql`array[${items}]::uuid[]` : sql`array[${items}]::text[]`
}

export type EngineActor = { userId: string; userName: string; companyId: string | null }

type Rows = Record<string, unknown>[]

async function query(statement: SQL): Promise<Rows> {
  const result = await db.execute(statement)
  return result.rows as Rows
}

function num(value: unknown, fallback = 0): number {
  if (value === null || value === undefined || value === '') return fallback
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : fallback
}

function str(value: unknown, fallback = ''): string {
  return value === null || value === undefined ? fallback : String(value)
}

function date(value: unknown): string | null {
  if (!value) return null
  const text = String(value)
  return text.length >= 10 ? text.slice(0, 10) : text
}

function daysBetween(from: string, to: string): number {
  const start = new Date(`${from}T00:00:00Z`).getTime()
  const end = new Date(`${to}T00:00:00Z`).getTime()
  if (!Number.isFinite(start) || !Number.isFinite(end)) return 0
  return Math.round((end - start) / 86_400_000)
}

function addMonths(from: string, months: number): string {
  const base = new Date(`${from}T00:00:00Z`)
  base.setUTCMonth(base.getUTCMonth() + months)
  return base.toISOString().slice(0, 10)
}

function addDays(from: string, days: number): string {
  const base = new Date(`${from}T00:00:00Z`)
  base.setUTCDate(base.getUTCDate() + days)
  return base.toISOString().slice(0, 10)
}

function today(): string {
  return new Date().toISOString().slice(0, 10)
}

// ------------------------------------------------------------------- rounding

/**
 * Spec §8.3 note 8 — the rounding policy is part of the stored calculation, not
 * a display choice, because two policies can differ by a rupee on a large invoice.
 */
export function applyRounding(value: number, policy: string, amountDecimalPlaces: number): number {
  switch (policy) {
    case 'ROUND_HALF_UP_TO_RUPEE': {
      // Half-up, not banker's rounding: GST returns round 0.5 up.
      const shifted = value >= 0 ? value + 0.5 : value - 0.5
      return Math.trunc(shifted)
    }
    case 'TRUNCATE_TO_RUPEE':
      return Math.trunc(value)
    case 'ROUND_HALF_UP_TO_PAISE': {
      const factor = 10 ** amountDecimalPlaces
      const shifted = value >= 0 ? value * factor + 0.5 : value * factor - 0.5
      return Math.trunc(shifted) / factor
    }
    case 'NO_ROUNDING':
      return value
    default:
      return Math.round(value * 100) / 100
  }
}

// --------------------------------------------------------------- engine config

export async function loadEngineConfig(ownerUserId: string): Promise<Record<string, unknown>> {
  const rows = await query(
    sql`select * from gst.engine_config where owner_user_id = ${ownerUserId} limit 1`,
  )
  const row = rows[0]
  if (!row) return { ...ENGINE_CONFIG_DEFAULTS }
  return {
    engineVersion: str(row.engine_version, ENGINE_CONFIG_DEFAULTS.engineVersion),
    defaultJurisdictionCode: str(row.jurisdiction_code ?? row.default_jurisdiction_code, ENGINE_CONFIG_DEFAULTS.defaultJurisdictionCode),
    roundingPolicy: str(row.rounding_policy, ENGINE_CONFIG_DEFAULTS.roundingPolicy),
    rateDecimalPlaces: num(row.rate_decimal_places, ENGINE_CONFIG_DEFAULTS.rateDecimalPlaces),
    amountDecimalPlaces: num(row.amount_decimal_places, ENGINE_CONFIG_DEFAULTS.amountDecimalPlaces),
    interestRatePercent: num(row.interest_rate_percent, ENGINE_CONFIG_DEFAULTS.interestRatePercent),
    undueRefundInterestPercent: num(row.undue_refund_interest_percent, ENGINE_CONFIG_DEFAULTS.undueRefundInterestPercent),
    itcTimeLimitMonths: num(row.itc_time_limit_months, ENGINE_CONFIG_DEFAULTS.itcTimeLimitMonths),
    requireExpertApproval: row.require_expert_approval === true || row.require_expert_approval === 't',
    surfaceAgentDisagreement: row.surface_agent_disagreement === true || row.surface_agent_disagreement === 't',
    publishOnlyApproved: row.publish_only_approved === true || row.publish_only_approved === 't',
    ragTopK: num(row.rag_top_k, ENGINE_CONFIG_DEFAULTS.ragTopK),
    ragMinRelevance: num(row.rag_min_relevance, ENGINE_CONFIG_DEFAULTS.ragMinRelevance),
    embeddingDimension: num(row.embedding_dimension, ENGINE_CONFIG_DEFAULTS.embeddingDimension),
    mcpGuardedDualControl: row.mcp_guarded_dual_control === true || row.mcp_guarded_dual_control === 't',
    historicalLawShownAsCurrent: row.historical_law_shown_as_current === true || row.historical_law_shown_as_current === 't',
  }
}

// ------------------------------------------------------------- rate resolution

export type ResolvedRate = {
  found: boolean
  code: string | null
  codeType: string | null
  description: string | null
  matchedAt: string | null
  supplyType: string
  cgstRate: number
  sgstRate: number
  igstRate: number
  cessRate: number
  totalRate: number
  exemptionType: string | null
  effectiveFrom: string | null
  effectiveTo: string | null
  sourceReference: string | null
  verificationStatus: string | null
  jurisdictionCode: string
  localTaxHead: string
  steps: string[]
  warnings: string[]
}

/**
 * Bitemporal rate resolution.
 *
 * Walks the HSN/SAC hierarchy from the most specific code supplied down to the
 * two-digit chapter, and at each level picks the rate row whose validity window
 * contains the supply date. The walk is returned as `steps` so a reviewer can
 * see exactly which code matched and why — a rate is never resolved silently.
 */
export async function resolveRate(input: {
  ownerUserId: string
  code: string
  codeType?: string
  supplyType?: string
  supplyDate?: string
  jurisdictionCode?: string
}): Promise<ResolvedRate> {
  const code = input.code.trim().toUpperCase()
  const supplyType = (input.supplyType ?? 'INTRA_STATE').toUpperCase()
  const supplyDate = input.supplyDate ?? today()
  const jurisdictionCode = input.jurisdictionCode ?? 'IN-CENTRAL'
  const steps: string[] = []
  const warnings: string[] = []

  if (!SUPPLY_TYPES.includes(supplyType as (typeof SUPPLY_TYPES)[number])) {
    warnings.push(`"${supplyType}" is not a recognised supply type. Falling back to INTRA_STATE.`)
  }
  const effectiveSupplyType = SUPPLY_TYPES.includes(supplyType as (typeof SUPPLY_TYPES)[number]) ? supplyType : 'INTRA_STATE'

  // Build the candidate ladder: 8 → 6 → 4 → 2 digits for HSN, heading for SAC.
  const candidates: string[] = [code]
  if (/^\d+$/.test(code)) {
    for (const length of [6, 4, 2]) {
      if (code.length > length) candidates.push(code.slice(0, length))
    }
  } else if (code.length > 4) {
    candidates.push(code.slice(0, 4))
  }
  const unique = [...new Set(candidates)]

  steps.push(`Resolving ${code} for ${effectiveSupplyType} supply dated ${supplyDate} in ${jurisdictionCode}.`)
  steps.push(`Candidate ladder: ${unique.join(' → ')}.`)

  for (const candidate of unique) {
    const rows = await query(
      sql`select r.id, r.cgst_rate, r.sgst_rate, r.igst_rate, r.cess_rate, r.exemption_type,
                 r.effective_from, r.effective_to, r.source_reference, r.verification_status,
                 r.jurisdiction_code, c.code, c.code_type, c.description
          from gst.tax_rates r
          join gst.hsn_sac_classifications c on c.id = r.classification_id
          where r.owner_user_id = ${input.ownerUserId}
            and c.code = ${candidate}
            and r.supply_type = ${effectiveSupplyType}
            and r.effective_from <= ${supplyDate}::date
            and (r.effective_to is null or r.effective_to > ${supplyDate}::date)
          order by r.effective_from desc
          limit 1`,
    )

    if (rows.length === 0) {
      steps.push(`${candidate}: no rate row valid on ${supplyDate}.`)
      continue
    }

    const row = rows[0]!
    const matchedAt = str(row.code)
    if (matchedAt !== code) {
      steps.push(`${candidate}: matched at the broader code ${matchedAt} (${str(row.code_type)}).`)
      warnings.push(`The exact code ${code} has no rate row. The rate was resolved from the broader code ${matchedAt}. Confirm the classification before relying on this.`)
    } else {
      steps.push(`${candidate}: exact match on ${str(row.code_type)} ${matchedAt}.`)
    }

    const cgstRate = num(row.cgst_rate)
    const sgstRate = num(row.sgst_rate)
    const igstRate = num(row.igst_rate)
    const cessRate = num(row.cess_rate)
    const resolvedJurisdiction = str(row.jurisdiction_code, jurisdictionCode)
    const jurisdictionSeed = JURISDICTIONS.find((item) => item.code === resolvedJurisdiction)

    steps.push(`Rate: CGST ${cgstRate}% · SGST ${sgstRate}% · IGST ${igstRate}% · Cess ${cessRate}%, effective ${date(row.effective_from)}.`)
    steps.push(`Source: ${str(row.source_reference, 'not recorded')} · verification ${str(row.verification_status, 'UNVERIFIED')}.`)

    if (str(row.verification_status) !== 'SOURCE_VERIFIED' && str(row.verification_status) !== 'LEGAL_REVIEWED') {
      warnings.push('This rate row has not been verified against an official source. Verify before filing.')
    }
    if (str(row.exemption_type) && str(row.exemption_type) !== 'NONE') {
      warnings.push(`Exemption type ${str(row.exemption_type)} applies. Read the condition in the source notification before treating the supply as taxable.`)
    }

    return {
      found: true,
      code: matchedAt,
      codeType: str(row.code_type),
      description: str(row.description),
      matchedAt,
      supplyType: effectiveSupplyType,
      cgstRate,
      sgstRate,
      igstRate,
      cessRate,
      totalRate: cgstRate + sgstRate + igstRate + cessRate,
      exemptionType: row.exemption_type ? str(row.exemption_type) : null,
      effectiveFrom: date(row.effective_from),
      effectiveTo: date(row.effective_to),
      sourceReference: row.source_reference ? str(row.source_reference) : null,
      verificationStatus: row.verification_status ? str(row.verification_status) : null,
      jurisdictionCode: resolvedJurisdiction,
      localTaxHead: jurisdictionSeed ? localTaxHead(jurisdictionSeed) : 'CGST+IGST',
      steps,
      warnings,
    }
  }

  steps.push('No rate row matched at any level of the ladder.')
  warnings.push('The classification is not in the rate schedule. Add the HSN/SAC and its rate before calculating tax.')

  return {
    found: false, code: null, codeType: null, description: null, matchedAt: null,
    supplyType: effectiveSupplyType, cgstRate: 0, sgstRate: 0, igstRate: 0, cessRate: 0,
    totalRate: 0, exemptionType: null, effectiveFrom: null, effectiveTo: null,
    sourceReference: null, verificationStatus: null, jurisdictionCode,
    localTaxHead: 'CGST+IGST', steps, warnings,
  }
}

// ------------------------------------------------------------- tax calculation

export type TaxCalculation = {
  taxableValue: number
  supplyType: string
  jurisdictionCode: string
  supplyDate: string
  rate: ResolvedRate
  roundingPolicy: string
  heads: { head: string; ratePercent: number; computed: number; rounded: number; provision: string }[]
  totalTax: number
  invoiceTotal: number
  inputSnapshot: Record<string, unknown>
  provisionsApplied: string[]
  warnings: string[]
  steps: string[]
}

/**
 * Deterministic tax calculation.
 *
 * The tax heads depend on the supply type and the destination jurisdiction: an
 * intra-state supply splits into CGST plus SGST or UTGST, an inter-state supply
 * is IGST, an import is IGST plus cess under the Customs Act, and a zero-rated
 * export carries no tax. Each head is rounded under the configured policy and
 * the input snapshot is returned so the calculation can be reproduced.
 */
export async function calculateTax(input: {
  ownerUserId: string
  taxableValue: number
  code: string
  codeType?: string
  supplyType?: string
  supplyDate?: string
  jurisdictionCode?: string
  reverseCharge?: boolean
}): Promise<TaxCalculation> {
  const config = await loadEngineConfig(input.ownerUserId)
  const roundingPolicy = str(config.roundingPolicy, ENGINE_CONFIG_DEFAULTS.roundingPolicy)
  const amountDecimalPlaces = num(config.amountDecimalPlaces, ENGINE_CONFIG_DEFAULTS.amountDecimalPlaces)
  const taxableValue = Number.isFinite(input.taxableValue) ? input.taxableValue : 0

  const rate = await resolveRate({
    ownerUserId: input.ownerUserId,
    code: input.code,
    codeType: input.codeType,
    supplyType: input.supplyType,
    supplyDate: input.supplyDate,
    jurisdictionCode: input.jurisdictionCode,
  })

  const supplyType = rate.supplyType
  const jurisdictionSeed = JURISDICTIONS.find((item) => item.code === rate.jurisdictionCode)
  const head = jurisdictionSeed ? localTaxHead(jurisdictionSeed) : 'CGST+IGST'
  const steps = [...rate.steps]
  const warnings = [...rate.warnings]
  const provisionsApplied = ['Section 9', 'Section 15', 'Section 5']

  if (taxableValue <= 0) warnings.push('The taxable value is zero or negative, so every tax head computes to zero.')
  if (input.reverseCharge) {
    provisionsApplied.push('Section 9(3)', 'Section 5(3)')
    warnings.push('Reverse charge applies: the recipient is liable to pay, and the tax is payable in cash rather than through ITC utilisation.')
    steps.push('Reverse charge declared — liability shifts to the recipient under Section 9(3) / Section 5(3).')
  }

  const heads: TaxCalculation['heads'] = []

  function pushHead(name: string, ratePercent: number, provision: string) {
    if (ratePercent === 0) return
    const computed = (taxableValue * ratePercent) / 100
    const rounded = applyRounding(computed, roundingPolicy, amountDecimalPlaces)
    heads.push({ head: name, ratePercent, computed, rounded, provision })
    steps.push(`${name} = ${taxableValue.toLocaleString('en-IN')} × ${ratePercent}% = ${computed.toFixed(amountDecimalPlaces)} → ${rounded.toLocaleString('en-IN')} after ${roundingPolicy.replaceAll('_', ' ').toLowerCase()}.`)
  }

  switch (supplyType) {
    case 'INTRA_STATE':
      pushHead('CGST', rate.cgstRate, 'Section 9(1)(a)')
      pushHead(head === 'UTGST' ? 'UTGST' : 'SGST', rate.sgstRate, head === 'UTGST' ? 'Section 7 of the UTGST Act' : 'Section 9 of the SGST Act')
      pushHead('Compensation Cess', rate.cessRate, 'Section 8, Compensation Cess Act')
      break
    case 'INTER_STATE':
      pushHead('IGST', rate.igstRate || rate.cgstRate + rate.sgstRate, 'Section 5(1)')
      pushHead('Compensation Cess', rate.cessRate, 'Section 8, Compensation Cess Act')
      provisionsApplied.push('Section 10', 'Section 12', 'Section 13')
      break
    case 'IMPORT':
      pushHead('IGST', rate.igstRate || rate.cgstRate + rate.sgstRate, 'Section 3(7), Customs Tariff Act')
      pushHead('Compensation Cess', rate.cessRate, 'Section 3, Compensation Cess Act')
      provisionsApplied.push('Section 2(10)', 'Section 7(2)')
      warnings.push('Import of goods is treated as an inter-state supply under Section 7(2). Basic customs duty is outside the GST engine and is not computed here.')
      break
    case 'EXPORT':
    case 'SEZ':
    case 'DEEMED_EXPORT':
      provisionsApplied.push('Section 16')
      warnings.push(`${supplyType.replaceAll('_', ' ').toLowerCase()} is a zero-rated supply under Section 16. No tax is payable, but the supplier must either export under bond or LUT without payment of tax, or pay tax and claim a refund.`)
      steps.push('Zero-rated supply — no tax head applies.')
      break
    default:
      pushHead('CGST', rate.cgstRate, 'Section 9(1)(a)')
      pushHead('SGST', rate.sgstRate, 'Section 9 of the SGST Act')
  }

  if (!rate.found) {
    warnings.push('No rate was resolved, so the calculation returns zero tax. This is a classification gap, not a nil-rated supply.')
  }

  const totalTax = applyRounding(heads.reduce((total, item) => total + item.rounded, 0), roundingPolicy, amountDecimalPlaces)

  return {
    taxableValue,
    supplyType,
    jurisdictionCode: rate.jurisdictionCode,
    supplyDate: input.supplyDate ?? today(),
    rate,
    roundingPolicy,
    heads,
    totalTax,
    invoiceTotal: applyRounding(taxableValue + totalTax, roundingPolicy, amountDecimalPlaces),
    inputSnapshot: {
      taxableValue,
      code: input.code,
      codeType: input.codeType ?? null,
      supplyType: input.supplyType ?? null,
      supplyDate: input.supplyDate ?? null,
      jurisdictionCode: input.jurisdictionCode ?? null,
      reverseCharge: Boolean(input.reverseCharge),
      roundingPolicy,
      amountDecimalPlaces,
      engineVersion: str(config.engineVersion),
      resolvedRate: { cgst: rate.cgstRate, sgst: rate.sgstRate, igst: rate.igstRate, cess: rate.cessRate, matchedAt: rate.matchedAt, effectiveFrom: rate.effectiveFrom },
    },
    provisionsApplied,
    warnings,
    steps,
  }
}

// ------------------------------------------------------- interest and late fee

/**
 * Section 50 — interest on delayed payment.
 *
 * The proviso to Section 50(1) restricts interest to the net cash liability: tax
 * paid by debiting the electronic credit ledger is excluded. That distinction is
 * returned explicitly because it is the single most common source of overstated
 * interest demands.
 */
export function computeInterest(input: {
  taxAmount: number
  dueDate: string
  paidDate?: string | null
  basis?: 'DELAYED_PAYMENT' | 'UNDUE_REFUND' | 'WRONG_ITC' | 'APPELLATE'
  netCashLiability?: number | null
}): {
  interest: number
  ratePercent: number
  days: number
  provision: string
  basis: string
  computedOn: number
  formula: string
  warnings: string[]
} {
  const basis = input.basis ?? 'DELAYED_PAYMENT'
  const ratePercent = basis === 'UNDUE_REFUND' || basis === 'WRONG_ITC'
    ? INTEREST_RATES.undueRefundPercent
    : basis === 'APPELLATE'
      ? INTEREST_RATES.appellatePercent
      : INTEREST_RATES.delayedPaymentPercent

  const provision = basis === 'UNDUE_REFUND' ? 'Section 50(3)'
    : basis === 'WRONG_ITC' ? 'Section 50(3)'
    : basis === 'APPELLATE' ? 'Section 114'
    : 'Section 50(1)'

  const endDate = input.paidDate ?? today()
  const days = Math.max(0, daysBetween(input.dueDate, endDate))
  const warnings: string[] = []

  // The proviso to Section 50(1) applies only to delayed payment, not to undue
  // refund or wrong ITC, where interest runs on the full amount.
  const computedOn = basis === 'DELAYED_PAYMENT' && input.netCashLiability !== null && input.netCashLiability !== undefined
    ? Math.max(0, num(input.netCashLiability))
    : Math.max(0, num(input.taxAmount))

  if (basis === 'DELAYED_PAYMENT' && computedOn < num(input.taxAmount)) {
    warnings.push(`Interest is computed on the net cash liability of ₹${computedOn.toLocaleString('en-IN')} rather than the full ₹${num(input.taxAmount).toLocaleString('en-IN')}, under the proviso to Section 50(1). Tax paid by debiting the electronic credit ledger is excluded.`)
  }
  if (basis !== 'DELAYED_PAYMENT') {
    warnings.push(`${provision} interest runs on the full amount; the net-cash-liability proviso to Section 50(1) does not apply here.`)
  }
  if (days === 0) warnings.push('No delay period: the payment date is on or before the due date, so interest is nil.')

  const interest = Math.round((computedOn * ratePercent * days) / (365 * 100) * 100) / 100

  return {
    interest,
    ratePercent,
    days,
    provision,
    basis,
    computedOn,
    formula: `${computedOn.toLocaleString('en-IN')} × ${ratePercent}% × ${days} ÷ 365`,
    warnings,
  }
}

/** Section 47 — late fee for a delayed return, with the notified statutory cap. */
export function computeLateFee(input: {
  form: string
  dueDate: string
  filedDate?: string | null
  nilReturn?: boolean
  turnover?: number | null
}): { lateFee: number; perDay: number; days: number; cap: number; capped: boolean; provision: string; formula: string; warnings: string[] } {
  const form = input.form.trim().toUpperCase()
  const nil = Boolean(input.nilReturn)
  const endDate = input.filedDate ?? today()
  const days = Math.max(0, daysBetween(input.dueDate, endDate))
  const warnings: string[] = []

  let perDay: number
  let cap: number

  if (form.startsWith('GSTR-9') || form === 'GSTR-9C') {
    perDay = LATE_FEES.annualReturnPerDay
    cap = LATE_FEES.annualReturnCap
  } else if (form.startsWith('GSTR-1')) {
    perDay = nil ? LATE_FEES.gstr1NilPerDay : LATE_FEES.gstr1PerDay
    cap = nil ? LATE_FEES.gstr1NilCap : LATE_FEES.gstr1NormalCap
  } else if (form.startsWith('GSTR-3B') || form.startsWith('GSTR-4') || form === 'CMP-08') {
    perDay = nil ? LATE_FEES.gstr3bNilPerDay : LATE_FEES.gstr3bNormalPerDay
    cap = nil ? LATE_FEES.gstr3bNilCap : LATE_FEES.gstr3bNormalCap
  } else {
    perDay = LATE_FEES.gstr3bNormalPerDay
    cap = LATE_FEES.gstr3bNormalCap
    warnings.push(`${form} has no separately notified late fee in the engine constants. The GSTR-3B fee has been applied; confirm the fee notified for this form.`)
  }

  // The notified caps are turnover-linked for GSTR-3B; the engine applies the
  // lower of the computed fee and the cap and says which one bound.
  const computed = perDay * days
  const capped = computed > cap
  if (capped) warnings.push(`The computed fee of ₹${computed.toLocaleString('en-IN')} exceeds the notified cap of ₹${cap.toLocaleString('en-IN')}, so the cap applies.`)
  if (nil) warnings.push('A nil return carries the reduced per-day fee.')
  if (input.turnover !== null && input.turnover !== undefined && num(input.turnover) > 0) {
    warnings.push(`The notified GSTR-3B cap is linked to annual turnover. Turnover of ₹${num(input.turnover).toLocaleString('en-IN')} was supplied; confirm the cap tier that applies to this registration.`)
  }

  return {
    lateFee: Math.min(computed, cap),
    perDay,
    days,
    cap,
    capped,
    provision: 'Section 47',
    formula: `${perDay} × ${days} days${capped ? `, capped at ${cap}` : ''}`,
    warnings,
  }
}

// ------------------------------------------------------------------ limitation

export type LimitationAnalysis = {
  ruleKey: string
  provision: string
  label: string
  triggerDate: string
  deadline: string
  extendedDeadline: string | null
  daysRemaining: number
  status: 'OPEN' | 'DUE_SOON' | 'EXPIRED'
  basis: string
  notes: string[]
}

/**
 * Limitation analysis across the demand and appeal windows.
 *
 * Section 73 gives three years and Section 74 five, measured from the relevant
 * date; the appeal windows run from the date the order is communicated. The
 * engine returns every applicable window rather than one, because which applies
 * depends on facts only the professional can settle.
 */
export function analyseLimitation(input: {
  ruleKey?: string
  triggerDate: string
  fraud?: boolean
}): LimitationAnalysis[] {
  const asOf = today()
  const selected = input.ruleKey ? LIMITATION_RULES.filter((rule) => rule.key === input.ruleKey) : [...LIMITATION_RULES]

  return selected.map((rule) => {
    const notes: string[] = []
    let deadline: string

    // The constants are `as const`, so each rule's period is a literal union;
    // widening to number keeps the plural test honest.
    const months = 'months' in rule ? Number(rule.months) : 0
    const years = Number(rule.years)

    if (months > 0) {
      deadline = addMonths(input.triggerDate, months)
      notes.push(`${rule.provision}: ${months} month${months === 1 ? '' : 's'} from ${rule.basis.toLowerCase()}.`)
    } else if (years > 0) {
      deadline = addMonths(input.triggerDate, years * 12)
      notes.push(`${rule.provision}: ${years} year${years === 1 ? '' : 's'} from ${rule.basis.toLowerCase()}.`)
    } else {
      deadline = input.triggerDate
      notes.push(`${rule.provision} has no separate limitation window in the engine constants.`)
    }

    let extendedDeadline: string | null = null
    const extensionMonths = 'extensionMonths' in rule ? Number(rule.extensionMonths) : 0
    if (extensionMonths > 0) {
      extendedDeadline = addMonths(deadline, extensionMonths)
      notes.push(`A further ${extensionMonths} month${extensionMonths === 1 ? '' : 's'} may be available on sufficient cause being shown.`)
    }
    if ('noticeDays' in rule && rule.noticeDays) {
      notes.push(`The show cause notice must issue at least ${rule.noticeDays} days before the deadline, and the order within ${'orderDays' in rule ? rule.orderDays : 0} days of the notice.`)
    }

    if (rule.key === 'S73_NORMAL_DEMAND' && input.fraud) {
      notes.push('Fraud, wilful misstatement or suppression is alleged, so Section 74 (five years) is the operative window rather than Section 73.')
    }
    if (rule.key === 'S74_FRAUD_DEMAND' && !input.fraud) {
      notes.push('No fraud is alleged on the facts supplied, so Section 73 (three years) is likely the operative window. Confirm before relying on the five-year date.')
    }

    const daysRemaining = daysBetween(asOf, extendedDeadline ?? deadline)
    const status: LimitationAnalysis['status'] = daysRemaining < 0 ? 'EXPIRED' : daysRemaining <= 30 ? 'DUE_SOON' : 'OPEN'
    if (status === 'EXPIRED') notes.push('The window has closed on the trigger date supplied. Condonation of delay or a writ remedy may still be available — this requires professional judgement.')

    return {
      ruleKey: rule.key,
      provision: rule.provision,
      label: rule.label,
      triggerDate: input.triggerDate,
      deadline,
      extendedDeadline,
      daysRemaining,
      status,
      basis: rule.basis,
      notes,
    }
  })
}

// ----------------------------------------------------------------- pre-deposit

/**
 * Sections 107, 112, 117 and 118 — the mandatory pre-deposit before an appeal
 * is admitted. The percentage rises with the forum, and the amount is computed
 * on the disputed tax, penalty, interest and fee.
 */
export function computePreDeposit(input: {
  forum: string
  disputedTax: number
  disputedPenalty?: number
  disputedInterest?: number
  disputedFee?: number
  alreadyDeposited?: number
}): {
  forum: string
  provision: string
  percent: number
  base: number
  required: number
  alreadyDeposited: number
  balance: number
  admissionCondition: string
  warnings: string[]
} {
  const forum = input.forum.toUpperCase()
  const base = num(input.disputedTax) + num(input.disputedPenalty) + num(input.disputedInterest) + num(input.disputedFee)
  const alreadyDeposited = num(input.alreadyDeposited)
  const warnings: string[] = []

  let percent: number
  let provision: string
  let admissionCondition: string

  switch (forum) {
    case 'APPELLATE_AUTHORITY_S107':
      percent = PRE_DEPOSIT.appellateAuthorityPercent
      provision = 'Section 107(6)'
      admissionCondition = 'The appeal is not admitted until the pre-deposit is paid and the full admitted tax, interest, penalty and fee under Section 40 has been paid.'
      break
    case 'APPELLATE_TRIBUNAL_S112':
      percent = PRE_DEPOSIT.appellateTribunalPercent
      provision = 'Section 112(8)'
      admissionCondition = 'A further pre-deposit is required at the Tribunal stage, in addition to the amount already deposited before the first appellate authority.'
      break
    case 'HIGH_COURT_S117':
      percent = PRE_DEPOSIT.highCourtPercent
      provision = 'Section 117'
      admissionCondition = 'The High Court may require a pre-deposit as a condition of hearing the appeal.'
      warnings.push('Section 117 does not fix a statutory percentage in the engine constants. The 20% figure is the commonly applied benchmark; confirm the requirement the High Court has imposed.')
      break
    case 'SUPREME_COURT_S118':
      percent = PRE_DEPOSIT.supremeCourtPercent
      provision = 'Section 118'
      admissionCondition = 'The Supreme Court may require a pre-deposit as a condition of hearing the appeal.'
      warnings.push('Section 118 does not fix a statutory percentage in the engine constants. The 20% figure is the commonly applied benchmark; confirm the requirement the Court has imposed.')
      break
    case 'ADJUDICATING_AUTHORITY':
      percent = 0
      provision = 'Section 75'
      admissionCondition = 'No pre-deposit applies at the adjudicating authority stage. A personal hearing must be offered before any adverse order.'
      break
    case 'REVISION_S108':
      percent = 0
      provision = 'Section 108'
      admissionCondition = 'Revision before the revisional authority carries no pre-deposit, but the authority may stay recovery of the disputed amount.'
      break
    case 'WRIT_JURISDICTION':
      percent = 0
      provision = 'Article 226 of the Constitution'
      admissionCondition = 'A writ petition carries no statutory pre-deposit. The alternative statutory remedy being available is the usual ground on which the High Court declines to entertain it.'
      warnings.push('Where an effective alternative remedy exists, a writ is ordinarily not entertained. This is a professional judgement, not an engine conclusion.')
      break
    default:
      percent = PRE_DEPOSIT.appellateAuthorityPercent
      provision = 'Section 107(6)'
      admissionCondition = 'The forum was not recognised; the first appellate pre-deposit has been applied.'
      warnings.push(`"${input.forum}" is not a recognised appeal forum. Confirm the forum before relying on this amount.`)
  }

  const required = Math.round(base * percent) / 100
  const balance = Math.max(0, Math.round((required - alreadyDeposited) * 100) / 100)
  if (base === 0) warnings.push('No disputed amount was supplied, so the pre-deposit computes to zero. Enter the disputed tax, penalty, interest and fee.')

  return { forum, provision, percent, base, required, alreadyDeposited, balance, admissionCondition, warnings }
}

// ------------------------------------------------------------------ ITC engine

export type ItcConditionResult = {
  key: string
  clause: string
  label: string
  evidence: string
  satisfied: boolean | null
  note: string
}

export type ItcAnalysis = {
  invoiceValue: number
  taxAmount: number
  invoiceDate: string
  claimPeriod: string
  conditions: ItcConditionResult[]
  blocked: { key: string; clause: string; label: string; appliesWhen: string; blocked: boolean; note: string }[]
  eligibleAmount: number
  reversalRequired: number
  timeLimitMonths: number
  timeLimitDeadline: string
  withinTimeLimit: boolean
  conclusion: string
  provisionsApplied: string[]
  warnings: string[]
}

/**
 * Section 16 and Section 17(5) — input tax credit eligibility.
 *
 * Every Section 16(2) condition is tested against the evidence supplied, and
 * every Section 17(5) blocked-credit category is assessed. A condition with no
 * evidence resolves to `null` — "not established" — never to "satisfied",
 * because the specification forbids the engine inventing facts.
 */
export async function analyseItc(input: {
  ownerUserId: string
  invoiceValue: number
  taxAmount: number
  invoiceDate: string
  claimPeriod?: string
  evidence?: Record<string, boolean>
  blockedCategories?: string[]
  supplierGstin?: string
  paymentMadeToSupplier?: boolean
}): Promise<ItcAnalysis> {
  const config = await loadEngineConfig(input.ownerUserId)
  const timeLimitMonths = num(config.itcTimeLimitMonths, ENGINE_CONFIG_DEFAULTS.itcTimeLimitMonths)
  const evidence = input.evidence ?? {}
  const blockedKeys = new Set((input.blockedCategories ?? []).map((key) => key.toUpperCase()))
  const warnings: string[] = []
  const provisionsApplied = ['Section 16', 'Section 16(2)', 'Section 17(5)', 'Section 41']

  const timeLimitDeadline = addMonths(input.invoiceDate, timeLimitMonths)
  const claimPeriod = input.claimPeriod ?? today()
  const withinTimeLimit = claimPeriod <= timeLimitDeadline
  if (!withinTimeLimit) {
    warnings.push(`Section 16(4): the credit was claimed on ${claimPeriod}, after the ${timeLimitMonths}-month window closing ${timeLimitDeadline}. The credit is barred unless the proviso applies.`)
    provisionsApplied.push('Section 16(4)')
  }

  if (input.supplierGstin) {
    const parsed = parseGstin(input.supplierGstin)
    if (!parsed.valid) {
      warnings.push(`The supplier GSTIN "${input.supplierGstin}" failed validation: ${parsed.reason}.`)
    } else {
      const jurisdiction = jurisdictionForStateCode(parsed.stateCode!)
      warnings.push(`Supplier GSTIN validates. State code ${parsed.stateCode}${jurisdiction ? ` — ${jurisdiction.name}` : ''}, PAN ${parsed.pan}.`)
    }
  }

  const conditions: ItcConditionResult[] = ITC_CONDITIONS.map((condition) => {
    let satisfied: boolean | null = null
    let note = 'No evidence supplied for this condition.'

    if (condition.key === 'TIME_LIMIT_OBSERVED') {
      satisfied = withinTimeLimit
      note = withinTimeLimit
        ? `Claimed within the ${timeLimitMonths}-month window; deadline ${timeLimitDeadline}.`
        : `Claimed after the ${timeLimitMonths}-month window; deadline was ${timeLimitDeadline}.`
    } else if (condition.key === 'NOT_BLOCKED_UNDER_17_5') {
      satisfied = blockedKeys.size === 0
      note = blockedKeys.size === 0
        ? 'No Section 17(5) blocked-credit category was declared.'
        : `${blockedKeys.size} blocked-credit categor${blockedKeys.size === 1 ? 'y' : 'ies'} declared — see the blocked-credit assessment below.`
    } else if (condition.key === 'PAYMENT_TO_SUPPLIER') {
      satisfied = input.paymentMadeToSupplier === undefined ? null : input.paymentMadeToSupplier
      note = input.paymentMadeToSupplier === undefined
        ? 'Payment to the supplier was not declared.'
        : input.paymentMadeToSupplier
          ? 'Payment of the invoice value with tax to the supplier is declared.'
          : 'Payment to the supplier has not been made; the proviso to Section 16(2) requires reversal with interest.'
      if (input.paymentMadeToSupplier === false) provisionsApplied.push('Section 16(2) second proviso')
    } else if (condition.key === 'SUPPLIER_DETAILS_IN_2B') {
      satisfied = evidence[condition.key] ?? null
      note = satisfied === true ? 'The invoice particulars appear in the auto-drafted GSTR-2B statement.'
        : satisfied === false ? 'The invoice particulars do not appear in GSTR-2B.'
        : 'GSTR-2B reflection was not supplied.'
      if (satisfied === false) provisionsApplied.push('Section 16(2)(aa)')
    } else {
      satisfied = evidence[condition.key] ?? null
      note = satisfied === true ? `Evidence supplied: ${condition.evidence}.`
        : satisfied === false ? `Declared as not satisfied. Required evidence: ${condition.evidence}.`
        : `Not established. Required evidence: ${condition.evidence}.`
    }

    return { key: condition.key, clause: condition.clause, label: condition.label, evidence: condition.evidence, satisfied, note }
  })

  const blocked = BLOCKED_CREDIT_CATEGORIES.map((category) => {
    const isBlocked = blockedKeys.has(category.key)
    return {
      key: category.key,
      clause: category.clause,
      label: category.label,
      appliesWhen: category.appliesWhen,
      blocked: isBlocked,
      note: isBlocked
        ? `Declared as falling within ${category.clause}. The credit is blocked unless the statutory exception in that clause applies on the facts.`
        : 'Not declared as a blocked category.',
    }
  })

  const unsatisfied = conditions.filter((condition) => condition.satisfied === false)
  const unestablished = conditions.filter((condition) => condition.satisfied === null)
  const anyBlocked = blocked.some((item) => item.blocked)

  const eligibleAmount = unsatisfied.length > 0 || anyBlocked || !withinTimeLimit ? 0 : num(input.taxAmount)
  const reversalRequired = Math.max(0, num(input.taxAmount) - eligibleAmount)

  if (reversalRequired > 0) {
    provisionsApplied.push('Section 16(4)', 'Rule 37', 'Rule 38')
    warnings.push(`₹${reversalRequired.toLocaleString('en-IN')} of the claimed credit is not eligible on the facts supplied and requires reversal with interest under Section 50(3).`)
  }
  if (unestablished.length > 0) {
    warnings.push(`${unestablished.length} Section 16(2) condition${unestablished.length === 1 ? ' is' : 's are'} not established on the evidence supplied. The engine does not treat an unestablished condition as satisfied.`)
  }

  const conclusion = eligibleAmount > 0
    ? `₹${eligibleAmount.toLocaleString('en-IN')} of input tax credit is eligible on the evidence supplied, subject to the ${unestablished.length} condition${unestablished.length === 1 ? '' : 's'} not yet established.`
    : anyBlocked
      ? 'The credit falls within a Section 17(5) blocked-credit category and is not eligible unless the statutory exception applies.'
      : unsatisfied.length > 0
        ? `The credit is not eligible: ${unsatisfied.map((condition) => condition.clause).join(', ')} ${unsatisfied.length === 1 ? 'is' : 'are'} not satisfied.`
        : 'Eligibility cannot be concluded because the Section 16(2) conditions have not been established on evidence.'

  return {
    invoiceValue: num(input.invoiceValue),
    taxAmount: num(input.taxAmount),
    invoiceDate: input.invoiceDate,
    claimPeriod,
    conditions,
    blocked,
    eligibleAmount,
    reversalRequired,
    timeLimitMonths,
    timeLimitDeadline,
    withinTimeLimit,
    conclusion,
    provisionsApplied: [...new Set(provisionsApplied)],
    warnings,
  }
}

// --------------------------------------------------------- GSTR-2B reconciliation

export type ReconciliationRow = {
  supplierGstin: string
  supplierName: string
  invoiceNumber: string
  invoiceDate: string
  bookValue: number
  bookTax: number
  gstr2bValue: number | null
  gstr2bTax: number | null
  status: string
  difference: number
  action: string
  provision: string
}

/**
 * GSTR-2B reconciliation against the books.
 *
 * Compares the purchase register with the auto-drafted statement and classifies
 * each line. The classification drives the action: a mismatch in rate or HSN is
 * a supplier correction, a line missing in 2B is a Section 16(2)(aa) bar on the
 * credit until it appears, and a duplicate is a reversal.
 */
export async function reconcileGstr2b(input: {
  ownerUserId: string
  companyId: string | null
  period?: string
}): Promise<{
  period: string
  rows: ReconciliationRow[]
  summary: { status: string; count: number; bookTax: number; gstr2bTax: number; difference: number }[]
  totals: { bookTax: number; gstr2bTax: number; eligible: number; difference: number; lines: number }
  provisionsApplied: string[]
  warnings: string[]
}> {
  const period = input.period ?? new Date().toISOString().slice(0, 7)
  const companyFilter = input.companyId ? sql` and r.company_id = ${input.companyId}` : sql``

  // The period lives on the reconciliation run; the lines hang off it.
  const rows = await query(
    sql`select i.supplier_gstin, i.supplier_name, i.invoice_number, i.invoice_date,
               i.invoice_value, i.tax_books, i.tax_2b, i.status, i.difference, i.resolution,
               r.tax_period
        from gst.reconciliation_items i
        join gst.reconciliation_runs r on r.id = i.run_id
        where i.owner_user_id = ${input.ownerUserId}${companyFilter}
          and (r.tax_period = ${period} or ${period} = '')
        order by i.invoice_date desc nulls last, i.supplier_name asc
        limit 500`,
  )

  const reconciled: ReconciliationRow[] = rows.map((row) => {
    const bookTax = num(row.tax_books)
    const gstr2bTax = row.tax_2b === null || row.tax_2b === undefined ? null : num(row.tax_2b)
    const status = str(row.status, 'PENDING_SUPPLIER')
    const difference = row.difference === null || row.difference === undefined
      ? (gstr2bTax === null ? bookTax : Math.round((bookTax - gstr2bTax) * 100) / 100)
      : num(row.difference)

    const action = str(row.resolution) || defaultReconciliationAction(status)
    const provision = reconciliationProvision(status)

    return {
      supplierGstin: str(row.supplier_gstin),
      supplierName: str(row.supplier_name),
      invoiceNumber: str(row.invoice_number),
      invoiceDate: date(row.invoice_date) ?? '',
      bookValue: num(row.invoice_value),
      bookTax,
      gstr2bValue: row.tax_2b === null || row.tax_2b === undefined ? null : num(row.tax_2b),
      gstr2bTax,
      status,
      difference,
      action,
      provision,
    }
  })

  const byStatus = new Map<string, { count: number; bookTax: number; gstr2bTax: number; difference: number }>()
  for (const row of reconciled) {
    const bucket = byStatus.get(row.status) ?? { count: 0, bookTax: 0, gstr2bTax: 0, difference: 0 }
    bucket.count += 1
    bucket.bookTax += row.bookTax
    bucket.gstr2bTax += row.gstr2bTax ?? 0
    bucket.difference += row.difference
    byStatus.set(row.status, bucket)
  }

  const totals = {
    bookTax: Math.round(reconciled.reduce((total, row) => total + row.bookTax, 0) * 100) / 100,
    gstr2bTax: Math.round(reconciled.reduce((total, row) => total + (row.gstr2bTax ?? 0), 0) * 100) / 100,
    eligible: Math.round(reconciled.filter((row) => row.status === 'MATCHED').reduce((total, row) => total + row.bookTax, 0) * 100) / 100,
    difference: Math.round(reconciled.reduce((total, row) => total + Math.abs(row.difference), 0) * 100) / 100,
    lines: reconciled.length,
  }

  const warnings: string[] = []
  if (reconciled.length === 0) {
    warnings.push(`No reconciliation lines are recorded for ${period}. Import the purchase register and the GSTR-2B statement for this period before reconciling.`)
  } else {
    const missing = reconciled.filter((row) => row.status === 'MISSING_IN_2B').length
    if (missing > 0) warnings.push(`${missing} invoice${missing === 1 ? '' : 's'} do not appear in GSTR-2B. Section 16(2)(aa) bars the credit on those lines until the supplier reports them.`)
    const duplicates = reconciled.filter((row) => row.status === 'DUPLICATE').length
    if (duplicates > 0) warnings.push(`${duplicates} duplicate line${duplicates === 1 ? '' : 's'} detected. Duplicate credit requires reversal with interest under Section 50(3).`)
  }

  return {
    period,
    rows: reconciled,
    summary: [...byStatus.entries()].map(([status, bucket]) => ({
      status,
      count: bucket.count,
      bookTax: Math.round(bucket.bookTax * 100) / 100,
      gstr2bTax: Math.round(bucket.gstr2bTax * 100) / 100,
      difference: Math.round(bucket.difference * 100) / 100,
    })).sort((a, b) => b.count - a.count),
    totals,
    provisionsApplied: ['Section 16(2)(aa)', 'Section 38', 'Section 41', 'Rule 36(4)'],
    warnings,
  }
}

function defaultReconciliationAction(status: string): string {
  switch (status) {
    case 'MATCHED': return 'Credit may be availed. Retain the invoice and the 2B reflection as evidence.'
    case 'MISMATCH_AMOUNT': return 'Obtain the supplier\'s revised invoice or a credit/debit note reconciling the amount.'
    case 'MISMATCH_RATE': return 'Confirm the applicable rate with the supplier and correct the invoice under Section 31.'
    case 'MISMATCH_HSN': return 'Resolve the classification difference; the rate follows the correct HSN.'
    case 'MISSING_IN_2B': return 'Write to the supplier to report the invoice in GSTR-1. Do not avail the credit until it appears in 2B.'
    case 'MISSING_IN_BOOKS': return 'Investigate whether the purchase was recorded; an unrecorded purchase may indicate a fictitious invoice.'
    case 'DUPLICATE': return 'Reverse the duplicate credit with interest under Section 50(3).'
    case 'PENDING_SUPPLIER': return 'Awaiting supplier confirmation. Track the ageing of this line.'
    case 'RESOLVED': return 'Closed. Retain the resolution evidence in the reconciliation record.'
    default: return 'Classify this line before taking action.'
  }
}

function reconciliationProvision(status: string): string {
  switch (status) {
    case 'MISSING_IN_2B': return 'Section 16(2)(aa)'
    case 'DUPLICATE': return 'Section 16(4) read with Section 50(3)'
    case 'MISMATCH_RATE':
    case 'MISMATCH_HSN': return 'Section 31 read with Section 15'
    case 'MISMATCH_AMOUNT': return 'Section 34'
    case 'MISSING_IN_BOOKS': return 'Section 35'
    default: return 'Section 16(2)'
  }
}

// ------------------------------------------------------------- 100D audit engine

export type DimensionResult = {
  group: string
  dimension: string
  status: string
  severity: string
  finding: string
  evidence: string
  provision: string | null
}

/**
 * The 100-dimensional audit framework.
 *
 * Ten groups of ten dimensions. Each dimension is evaluated against the live
 * record counts for the company in scope: a dimension with no underlying data
 * resolves to "Not evaluated" or "Insufficient evidence", never to "No issue",
 * because absence of records is not evidence of compliance.
 */
export async function runAuditDimensions(input: {
  ownerUserId: string
  companyId: string | null
  profile?: string
}): Promise<{
  profile: string
  dimensions: DimensionResult[]
  totals: { status: string; count: number }[]
  groupScores: { group: string; evaluated: number; issues: number; score: number }[]
  maturity: { level: string; label: string; description: string; reached: boolean }[]
  overallRisk: string
  warnings: string[]
}> {
  const profile = (input.profile ?? 'FULL_SCOPE').toUpperCase()
  const scoped = input.companyId ? sql` and company_id = ${input.companyId}` : sql``
  const warnings: string[] = []

  // Live counts drive the evaluation. Each key maps to the dimension it informs.
  // Each target is a real query, not a table name: e-invoice and e-way bill
  // coverage are flags on the invoice register rather than separate tables.
  const countTargets: { key: string; statement: SQL }[] = [
    { key: 'registration', statement: sql`select count(*)::int as total from gst.gst_registrations where owner_user_id = ${input.ownerUserId}${scoped}` },
    { key: 'invoice', statement: sql`select count(*)::int as total from gst.invoices where owner_user_id = ${input.ownerUserId}${scoped}` },
    { key: 'return', statement: sql`select count(*)::int as total from gst.returns_filed where owner_user_id = ${input.ownerUserId}${scoped}` },
    { key: 'reconciliation', statement: sql`select count(*)::int as total from gst.reconciliation_runs r where r.owner_user_id = ${input.ownerUserId}${input.companyId ? sql` and r.company_id = ${input.companyId}` : sql``}` },
    { key: 'itc', statement: sql`select count(*)::int as total from gst.itc_analyses where owner_user_id = ${input.ownerUserId}${scoped}` },
    { key: 'notice', statement: sql`select count(*)::int as total from gst.notices where owner_user_id = ${input.ownerUserId}${scoped}` },
    { key: 'appeal', statement: sql`select count(*)::int as total from gst.appeals where owner_user_id = ${input.ownerUserId}${scoped}` },
    { key: 'ewaybill', statement: sql`select count(*)::int as total from gst.invoices where owner_user_id = ${input.ownerUserId}${scoped} and e_way_bill_required = true` },
    { key: 'einvoicing', statement: sql`select count(*)::int as total from gst.invoices where owner_user_id = ${input.ownerUserId}${scoped} and e_invoice_required = true` },
    { key: 'document', statement: sql`select count(*)::int as total from gst.legal_documents where owner_user_id = ${input.ownerUserId}` },
    { key: 'provision', statement: sql`select count(*)::int as total from gst.legal_provisions where owner_user_id = ${input.ownerUserId}` },
    { key: 'amendment', statement: sql`select count(*)::int as total from gst.amendments where owner_user_id = ${input.ownerUserId}` },
    { key: 'notification', statement: sql`select count(*)::int as total from gst.legal_documents where owner_user_id = ${input.ownerUserId} and document_kind in ('NOTIFICATION','CIRCULAR','ORDER','GAZETTE')` },
    { key: 'judgment', statement: sql`select count(*)::int as total from gst.case_law where owner_user_id = ${input.ownerUserId}` },
    { key: 'rate', statement: sql`select count(*)::int as total from gst.tax_rates where owner_user_id = ${input.ownerUserId}` },
    { key: 'classification', statement: sql`select count(*)::int as total from gst.hsn_sac_classifications where owner_user_id = ${input.ownerUserId}` },
    { key: 'state', statement: sql`select count(*)::int as total from gst.jurisdictions where owner_user_id = ${input.ownerUserId}` },
    { key: 'update', statement: sql`select count(*)::int as total from gst.update_queue where owner_user_id = ${input.ownerUserId}` },
    { key: 'review', statement: sql`select count(*)::int as total from gst.review_cases where owner_user_id = ${input.ownerUserId}` },
    { key: 'audit', statement: sql`select count(*)::int as total from gst.audit_runs r where r.owner_user_id = ${input.ownerUserId}${input.companyId ? sql` and r.company_id = ${input.companyId}` : sql``}` },
  ]

  const counts: Record<string, number> = {}
  for (const target of countTargets) {
    const rows = await query(target.statement)
    counts[target.key] = num(rows[0]?.total)
  }

  const dimensions: DimensionResult[] = []

  for (const group of DIMENSION_GROUPS) {
    for (const dimension of group.dimensions) {
      dimensions.push(evaluateDimension(group.group, dimension, counts, input.companyId))
    }
  }

  const totals = new Map<string, number>()
  for (const dimension of dimensions) totals.set(dimension.status, (totals.get(dimension.status) ?? 0) + 1)

  const groupScores = DIMENSION_GROUPS.map((group) => {
    const owned = dimensions.filter((dimension) => dimension.group === group.group)
    const evaluated = owned.filter((dimension) => dimension.status !== 'Not evaluated').length
    const issues = owned.filter((dimension) => ['Data mismatch', 'Potential defect', 'Confirmed defect', 'Insufficient evidence'].includes(dimension.status)).length
    return {
      group: group.group,
      evaluated,
      issues,
      score: owned.length === 0 ? 0 : Math.round((1 - issues / owned.length) * 100),
    }
  })

  const issueCount = dimensions.filter((dimension) => ['Data mismatch', 'Potential defect', 'Confirmed defect'].includes(dimension.status)).length
  const insufficient = dimensions.filter((dimension) => dimension.status === 'Insufficient evidence').length
  const overallRisk = issueCount >= 10 ? 'CRITICAL' : issueCount >= 5 ? 'HIGH' : issueCount >= 1 ? 'MEDIUM' : insufficient >= 40 ? 'MEDIUM' : 'LOW'

  if (!input.companyId) warnings.push('No company is selected, so the company-scoped dimensions are evaluated group-wide. Select a company for a registration-level audit.')
  if (insufficient > 0) warnings.push(`${insufficient} dimension${insufficient === 1 ? '' : 's'} could not be evaluated for want of evidence. These are reported as "Insufficient evidence", not as compliant.`)
  if (counts.provision! > 0) {
    const pending = await query(
      sql`select count(*)::int as total from gst.legal_provisions
          where owner_user_id = ${input.ownerUserId} and source_text_status = 'PENDING_INGESTION'`,
    )
    const pendingCount = num(pending[0]?.total)
    if (pendingCount > 0) warnings.push(`${pendingCount} provision${pendingCount === 1 ? '' : 's'} have no ingested operative text. The engine cites their headings but cannot quote their wording until it is captured from an official source.`)
  }

  const evaluatedGroups = new Set(dimensions.filter((dimension) => dimension.status !== 'Not evaluated').map((dimension) => dimension.group))
  const maturity = MATURITY_LEVELS.map((level) => ({
    level: level.level,
    label: level.label,
    description: level.description,
    reached: maturityReached(level.level, evaluatedGroups.size, issueCount, counts),
  }))

  return {
    profile,
    dimensions,
    totals: [...totals.entries()].map(([status, count]) => ({ status, count })).sort((a, b) => b.count - a.count),
    groupScores,
    maturity,
    overallRisk,
    warnings,
  }
}

function maturityReached(level: string, evaluatedGroups: number, issueCount: number, counts: Record<string, number>): boolean {
  switch (level) {
    case '1D': return counts.provision! > 0
    case '10D': return evaluatedGroups >= 4
    case '25D': return evaluatedGroups >= 6 && counts.invoice! > 0
    case '50D': return evaluatedGroups >= 8 && counts.notice! + counts.appeal! > 0
    case '75D': return evaluatedGroups >= 9 && counts.review! > 0
    case '100D': return evaluatedGroups === 10 && counts.audit! > 0 && issueCount >= 0
    default: return false
  }
}

function evaluateDimension(group: string, dimension: string, counts: Record<string, number>, companyId: string | null): DimensionResult {
  const key = dimension.toLowerCase()
  const has = (name: string) => (counts[name] ?? 0) > 0

  // Each dimension resolves against the record set that would evidence it.
  const rules: Record<string, () => DimensionResult> = {
    act: () => legal('Act', has('document'), 'CGST Act, 2017', counts.document!),
    section: () => legal('Section', has('provision'), 'CGST Act, 2017', counts.provision!),
    rule: () => legal('Rule', has('document'), 'CGST Rules, 2017', counts.document!),
    schedule: () => legal('Schedule', has('classification'), 'Rate schedule', counts.classification!),
    amendment: () => legal('Amendment', has('amendment'), 'Amendment register', counts.amendment!),
    notification: () => legal('Notification', has('notification'), 'Notification register', counts.notification!),
    circular: () => legal('Circular', has('notification'), 'Circular register', counts.notification!),
    order: () => legal('Order', has('judgment'), 'Order register', counts.judgment!),
    'effective date': () => legal('Effective date', has('document'), 'Bitemporal validity on legal documents', counts.document!),
    interpretation: () => legal('Interpretation', has('judgment'), 'Case law register', counts.judgment!),

    'pre-gst law': () => historical('Pre-GST law', HISTORICAL_LAW_FAMILIES.length),
    vat: () => historical('VAT', HISTORICAL_LAW_FAMILIES.filter((family) => family.label.includes('VAT')).length),
    'sales tax': () => historical('Sales tax', HISTORICAL_LAW_FAMILIES.filter((family) => family.label.includes('Sales Tax')).length),
    excise: () => historical('Excise', HISTORICAL_LAW_FAMILIES.filter((family) => family.label.includes('Excise')).length),
    'service tax': () => historical('Service tax', HISTORICAL_LAW_FAMILIES.filter((family) => family.label.includes('Service Tax')).length),
    cst: () => historical('CST', HISTORICAL_LAW_FAMILIES.filter((family) => family.label.includes('Central Sales Tax')).length),
    cenvat: () => historical('CENVAT', HISTORICAL_LAW_FAMILIES.filter((family) => family.label.includes('CENVAT')).length),
    transition: () => historical('Transition', HISTORICAL_LAW_FAMILIES.filter((family) => family.family === 'GST_TRANSITION').length),
    repeal: () => historical('Repeal', HISTORICAL_LAW_FAMILIES.filter((family) => family.label.includes('Repeal')).length),
    'legacy liability': () => historical('Legacy liability', HISTORICAL_LAW_FAMILIES.length),

    supplier: () => transaction('Supplier', has('invoice'), 'Invoice register', counts.invoice!, companyId),
    recipient: () => transaction('Recipient', has('invoice'), 'Invoice register', counts.invoice!, companyId),
    goods: () => transaction('Goods', has('classification'), 'HSN classification', counts.classification!),
    services: () => transaction('Services', has('classification'), 'SAC classification', counts.classification!),
    invoice: () => transaction('Invoice', has('invoice'), 'Invoice register', counts.invoice!, companyId),
    consideration: () => transaction('Consideration', has('invoice'), 'Section 15 — value of supply', counts.invoice!, companyId),
    time: () => transaction('Time', has('invoice'), 'Sections 12 and 13 — time of supply', counts.invoice!, companyId),
    place: () => transaction('Place', has('registration'), 'Sections 10 to 13 — place of supply', counts.registration!, companyId),
    valuation: () => transaction('Valuation', has('invoice'), 'Section 15 and the Valuation Rules', counts.invoice!, companyId),
    classification: () => transaction('Classification', has('classification'), 'HSN / SAC register', counts.classification!),

    hsn: () => tax('HSN', has('classification'), 'HSN classification register', counts.classification!),
    sac: () => tax('SAC', has('classification'), 'SAC classification register', counts.classification!),
    rate: () => tax('Rate', has('rate'), 'Rate schedule', counts.rate!),
    cgst: () => tax('CGST', has('rate'), 'Section 9(1)(a)', counts.rate!),
    sgst: () => tax('SGST', has('rate'), 'SGST Act', counts.rate!),
    igst: () => tax('IGST', has('rate'), 'Section 5(1)', counts.rate!),
    cess: () => tax('Cess', has('rate'), 'Compensation Cess Act', counts.rate!),
    exemption: () => tax('Exemption', has('rate'), 'Exemption notifications', counts.rate!),
    'reverse charge': () => tax('Reverse charge', has('invoice'), 'Section 9(3) and Section 5(3)', counts.invoice!, companyId),
    interest: () => tax('Interest', has('return'), 'Section 50', counts.return!, companyId),

    eligibility: () => itc('Eligibility', has('itc'), 'Section 16', counts.itc!, companyId),
    conditions: () => itc('Conditions', has('itc'), 'Section 16(2)', counts.itc!, companyId),
    documents: () => itc('Documents', has('itc'), 'Section 16(2)(a)', counts.itc!, companyId),
    receipt: () => itc('Receipt', has('itc'), 'Section 16(2)(b)', counts.itc!, companyId),
    payment: () => itc('Payment', has('itc'), 'Section 16(2) proviso', counts.itc!, companyId),
    'supplier filing': () => itc('Supplier filing', has('reconciliation'), 'Section 16(2)(c)', counts.reconciliation!, companyId),
    'gstr-2b': () => itc('GSTR-2B', has('reconciliation'), 'Section 16(2)(aa)', counts.reconciliation!, companyId),
    reversal: () => itc('Reversal', has('itc'), 'Rules 37 and 38', counts.itc!, companyId),
    'blocked credit': () => itc('Blocked credit', has('itc'), 'Section 17(5)', counts.itc!, companyId),
    reclaim: () => itc('Reclaim', has('itc'), 'Section 16(4)', counts.itc!, companyId),

    registration: () => compliance('Registration', has('registration'), 'Section 22 to 26', counts.registration!, companyId),
    invoicing: () => compliance('Invoicing', has('invoice'), 'Section 31 and the Invoice Rules', counts.invoice!, companyId),
    'e-invoice': () => compliance('E-invoice', has('einvoicing'), 'Rule 48(4)', counts.einvoicing!, companyId),
    'e-way bill': () => compliance('E-way bill', has('ewaybill'), 'Section 68 and Rule 138', counts.ewaybill!, companyId),
    returns: () => compliance('Returns', has('return'), 'Sections 37, 39 and 44', counts.return!, companyId),
    'annual returns': () => compliance('Annual returns', has('return'), 'Section 44', counts.return!, companyId),
    records: () => compliance('Records', has('invoice'), 'Section 35', counts.invoice!, companyId),
    deadlines: () => compliance('Deadlines', has('return'), 'Section 47', counts.return!, companyId),

    'tally ledger': () => financial('Tally ledger', false, 'No accounting ledger is connected to this module'),
    'trial balance': () => financial('Trial balance', false, 'No trial balance is connected to this module'),
    bank: () => financial('Bank', false, 'No bank feed is connected to this module'),
    receivables: () => financial('Receivables', false, 'No receivables ledger is connected to this module'),
    payables: () => financial('Payables', false, 'No payables ledger is connected to this module'),
    'cash flow': () => financial('Cash flow', false, 'No cash flow data is connected to this module'),
    turnover: () => financial('Turnover', has('invoice'), 'Derived from the invoice register', counts.invoice!, companyId),
    margins: () => financial('Margins', false, 'Margin analysis needs cost data that is not connected'),
    'tax liability': () => financial('Tax liability', has('return'), 'Derived from filed returns', counts.return!, companyId),
    provisions: () => financial('Provisions', has('notice'), 'Derived from open notices and demands', counts.notice!, companyId),

    notice: () => litigation('Notice', has('notice'), 'Sections 61, 73, 74 and 74A', counts.notice!, companyId),
    allegation: () => litigation('Allegation', has('notice'), 'Notice allegation matrix', counts.notice!, companyId),
    evidence: () => litigation('Evidence', has('notice'), 'Evidence register', counts.notice!, companyId),
    adjudication: () => litigation('Adjudication', has('notice'), 'Section 75', counts.notice!, companyId),
    limitation: () => litigation('Limitation', has('notice'), 'Sections 73, 74, 107 and 112', counts.notice!, companyId),
    hearing: () => litigation('Hearing', has('appeal'), 'Section 75(4) — personal hearing', counts.appeal!, companyId),
    appeal: () => litigation('Appeal', has('appeal'), 'Sections 107 to 118', counts.appeal!, companyId),
    'pre-deposit': () => litigation('Pre-deposit', has('appeal'), 'Section 107(6) and Section 112(8)', counts.appeal!, companyId),
    precedent: () => litigation('Precedent', has('judgment'), 'Case law register', counts.judgment!),
    remedy: () => litigation('Remedy', has('notice'), 'Remedy catalogue', counts.notice!, companyId),

    'state act': () => state('State Act', has('state'), 'SGST / UTGST Acts', counts.state!),
    'sgst notification': () => state('SGST notification', has('state'), 'State notification register', counts.state!),
    'state rules': () => state('State rules', has('state'), 'State GST rules', counts.state!),
    jurisdiction: () => state('Jurisdiction', has('state'), 'Jurisdiction master', counts.state!),
    'state circular': () => state('State circular', has('state'), 'State circular register', counts.state!),
    'state court': () => state('State court', has('judgment'), 'High Court decisions', counts.judgment!),
    'local procedure': () => state('Local procedure', has('state'), 'State portal procedure', counts.state!),
    incentives: () => state('Incentives', false, 'No state incentive scheme is registered'),
    'state rates': () => state('State rates', has('rate'), 'State rate schedule', counts.rate!),
    'historical vat': () => state('Historical VAT', has('state'), 'Pre-GST state VAT laws', counts.state!),

    risk: () => intelligence('Risk', has('audit'), 'Risk engine output', counts.audit!),
    anomaly: () => intelligence('Anomaly', has('reconciliation'), 'Reconciliation anomalies', counts.reconciliation!, companyId),
    prediction: () => intelligence('Prediction', false, 'Predictive modelling needs a history of filed returns and demands'),
    scenario: () => intelligence('Scenario', has('notice'), 'Scenario modelling on open notices', counts.notice!, companyId),
    counterargument: () => intelligence('Counterargument', has('judgment'), 'Case law counterarguments', counts.judgment!),
    confidence: () => intelligence('Confidence', has('review'), 'Expert review confidence', counts.review!),
    impact: () => intelligence('Impact', has('notice'), 'Financial impact of open demands', counts.notice!, companyId),
    benchmarking: () => intelligence('Benchmarking', false, 'Benchmarking needs peer data that is not connected'),
    recommendations: () => intelligence('Recommendations', has('review'), 'Expert recommendations', counts.review!),
    'audit validation': () => intelligence('Audit validation', has('audit'), 'Audit finding register', counts.audit!),
  }

  const evaluate = rules[key]
  if (evaluate) return evaluate()

  return {
    group, dimension, status: 'Not evaluated', severity: 'INFO',
    finding: `No evaluation rule is registered for the "${dimension}" dimension in the ${group} group.`,
    evidence: 'Engine constant table',
    provision: null,
  }
}

function legal(dimension: string, present: boolean, source: string, count: number): DimensionResult {
  return present
    ? { group: 'Legal', dimension, status: 'No issue', severity: 'INFO', finding: `${count} record${count === 1 ? '' : 's'} indexed from the ${source}.`, evidence: source, provision: null }
    : { group: 'Legal', dimension, status: 'Insufficient evidence', severity: 'MEDIUM', finding: `The ${source} has no indexed records, so the legal position on ${dimension.toLowerCase()} cannot be established.`, evidence: source, provision: null }
}

function historical(dimension: string, families: number): DimensionResult {
  return families > 0
    ? { group: 'Historical', dimension, status: 'No issue', severity: 'INFO', finding: `${families} historical law famil${families === 1 ? 'y' : 'ies'} registered covering ${dimension}. Historical law is never presented as current law.`, evidence: 'Historical law family register', provision: 'Section 173 and Section 174' }
    : { group: 'Historical', dimension, status: 'Insufficient evidence', severity: 'LOW', finding: `No historical law family is registered for ${dimension}.`, evidence: 'Historical law family register', provision: 'Section 173' }
}

function transaction(dimension: string, present: boolean, source: string, count: number, companyId?: string | null): DimensionResult {
  if (!present) {
    return { group: 'Transaction', dimension, status: companyId ? 'Insufficient evidence' : 'Not evaluated', severity: companyId ? 'MEDIUM' : 'INFO', finding: companyId ? `No transaction records exist for the selected company, so ${dimension.toLowerCase()} cannot be tested.` : 'Select a company to evaluate the transaction dimensions.', evidence: source, provision: null }
  }
  return { group: 'Transaction', dimension, status: 'Observation', severity: 'LOW', finding: `${count} record${count === 1 ? '' : 's'} available. ${dimension} is testable; run the calculation engine on the specific transaction to reach a conclusion.`, evidence: source, provision: null }
}

function tax(dimension: string, present: boolean, source: string, count: number, companyId?: string | null): DimensionResult {
  if (!present) {
    return { group: 'Tax calculation', dimension, status: companyId ? 'Insufficient evidence' : 'Not evaluated', severity: companyId ? 'MEDIUM' : 'INFO', finding: `${source} has no records, so ${dimension} cannot be resolved.`, evidence: source, provision: null }
  }
  return { group: 'Tax calculation', dimension, status: 'No issue', severity: 'INFO', finding: `${count} record${count === 1 ? '' : 's'} in the ${source}. ${dimension} is resolvable by the rate engine.`, evidence: source, provision: null }
}

function itc(dimension: string, present: boolean, source: string, count: number, companyId: string | null): DimensionResult {
  if (!present) {
    return { group: 'ITC', dimension, status: companyId ? 'Insufficient evidence' : 'Not evaluated', severity: companyId ? 'HIGH' : 'INFO', finding: companyId ? `No ITC or reconciliation records exist for the selected company, so ${dimension.toLowerCase()} cannot be tested. Unverified ITC is the largest single exposure in a GST audit.` : 'Select a company to evaluate the ITC dimensions.', evidence: source, provision: 'Section 16' }
  }
  return { group: 'ITC', dimension, status: 'Requires professional review', severity: 'MEDIUM', finding: `${count} record${count === 1 ? '' : 's'} available. Run the ITC engine on the specific invoice to test ${dimension.toLowerCase()} against ${source}.`, evidence: source, provision: 'Section 16' }
}

function compliance(dimension: string, present: boolean, source: string, count: number, companyId: string | null): DimensionResult {
  if (!present) {
    return { group: 'Compliance', dimension, status: companyId ? 'Insufficient evidence' : 'Not evaluated', severity: companyId ? 'MEDIUM' : 'INFO', finding: companyId ? `No records evidence ${dimension.toLowerCase()} for the selected company.` : 'Select a company to evaluate the compliance dimensions.', evidence: source, provision: null }
  }
  return { group: 'Compliance', dimension, status: 'Observation', severity: 'LOW', finding: `${count} record${count === 1 ? '' : 's'} evidence ${dimension.toLowerCase()}. Test the specific period against ${source}.`, evidence: source, provision: null }
}

function financial(dimension: string, present: boolean, source: string, count?: number, companyId?: string | null): DimensionResult {
  if (!present) {
    return { group: 'Financial', dimension, status: 'Not evaluated', severity: 'INFO', finding: `${source}. Connect the accounting source to evaluate this dimension.`, evidence: source, provision: null }
  }
  // A company-derived figure counted across every company in scope is not the
  // figure for the company being audited, so it is reported as unscoped.
  if (companyId === null) {
    return { group: 'Financial', dimension, status: 'Not evaluated', severity: 'INFO', finding: `${source}, but no company is selected. Select a company before relying on this figure.`, evidence: source, provision: null }
  }
  return { group: 'Financial', dimension, status: 'Observation', severity: 'LOW', finding: `${count} record${count === 1 ? '' : 's'} available. ${source}.`, evidence: source, provision: null }
}

function litigation(dimension: string, present: boolean, source: string, count: number, companyId?: string | null): DimensionResult {
  if (!present) {
    return { group: 'Litigation', dimension, status: companyId ? 'No issue' : 'Not evaluated', severity: 'INFO', finding: companyId ? `No ${dimension.toLowerCase()} records exist for the selected company, so there is nothing adverse on this dimension.` : 'Select a company to evaluate the litigation dimensions.', evidence: source, provision: null }
  }
  return { group: 'Litigation', dimension, status: 'Potential defect', severity: 'HIGH', finding: `${count} ${dimension.toLowerCase()} record${count === 1 ? '' : 's'} require analysis. Run the notice or appeal engine to establish limitation, exposure and remedy.`, evidence: source, provision: null }
}

function state(dimension: string, present: boolean, source: string, count?: number): DimensionResult {
  return present
    ? { group: 'State', dimension, status: 'No issue', severity: 'INFO', finding: `${count} jurisdiction record${count === 1 ? '' : 's'} registered. ${source} is within the engine's coverage.`, evidence: source, provision: null }
    : { group: 'State', dimension, status: 'Insufficient evidence', severity: 'MEDIUM', finding: `${source} is not registered, so the state position on ${dimension.toLowerCase()} cannot be established.`, evidence: source, provision: null }
}

function intelligence(dimension: string, present: boolean, source: string, count?: number, companyId?: string | null): DimensionResult {
  if (!present) {
    return { group: 'Intelligence', dimension, status: 'Not evaluated', severity: 'INFO', finding: `${source}.`, evidence: source, provision: null }
  }
  if (companyId === null) {
    return { group: 'Intelligence', dimension, status: 'Not evaluated', severity: 'INFO', finding: `${source} is company-specific and no company is selected, so the records in scope span every company.`, evidence: source, provision: null }
  }
  return { group: 'Intelligence', dimension, status: 'Observation', severity: 'LOW', finding: `${count} record${count === 1 ? '' : 's'} feed ${source}.`, evidence: source, provision: null }
}

// ------------------------------------------------------------- command centre

export type CommandInsights = {
  kpis: { key: string; label: string; value: string; detail: string; tone: 'success' | 'info' | 'warning' | 'danger' | 'neutral' }[]
  attention: { kind: string; label: string; detail: string; due: string | null; severity: string; jurisdiction: string | null }[]
  jurisdictionCoverage: { total: number; states: number; unionTerritories: number; central: number; monitoringEnabled: number; termsReviewed: number; percent: number }
  legalLibrary: { documents: number; provisions: number; provisionsVerified: number; provisionsPendingText: number; amendments: number; notifications: number; judgments: number; relationships: number }
  rateSchedule: { classifications: number; rates: number; verified: number; unverified: number }
  compliance: { registrations: number; invoices: number; returnsFiled: number; openTasks: number; overdueTasks: number; upcomingTasks: number }
  exposure: { openNotices: number; noticeTax: number; noticePenalty: number; noticeInterest: number; appeals: number; appealDisputed: number; reconciliationDifferences: number; itcReversal: number }
  review: { pending: number; inReview: number; approved: number; returned: number; experts: number }
  updates: { queued: number; reviewPending: number; published: number; rejected: number; sources: number }
  counts: Record<string, number>
}

/** The twelve Command Center KPIs, each computed from live rows. */
export async function computeCommandInsights(actor: EngineActor): Promise<CommandInsights> {
  const ownerUserId = actor.userId
  const companyFilter = actor.companyId ? sql` and company_id = ${actor.companyId}` : sql``
  const hasCompany = Boolean(actor.companyId)

  const [
    documents, provisions, provisionText, amendments, notifications, judgments, relationships,
    classifications, rates, rateVerified,
    registrations, invoices, returnsFiled, tasks, notices, noticeAmounts, appeals, appealAmounts,
    reconciliation, itcReversal, reviews, experts, updates, sources, jurisdictions, auditFindings, research,
  ] = await Promise.all([
    query(sql`select count(*)::int as total from gst.legal_documents where owner_user_id = ${ownerUserId}`),
    query(sql`select count(*)::int as total from gst.legal_provisions where owner_user_id = ${ownerUserId}`),
    query(sql`select source_text_status, count(*)::int as total from gst.legal_provisions where owner_user_id = ${ownerUserId} group by source_text_status`),
    query(sql`select count(*)::int as total from gst.amendments where owner_user_id = ${ownerUserId}`),
    query(sql`select count(*)::int as total from gst.legal_documents where owner_user_id = ${ownerUserId} and document_kind in ('NOTIFICATION','CIRCULAR','ORDER','GAZETTE')`),
    query(sql`select count(*)::int as total from gst.case_law where owner_user_id = ${ownerUserId}`),
    query(sql`select count(*)::int as total from gst.legal_relationships where owner_user_id = ${ownerUserId}`),
    query(sql`select count(*)::int as total from gst.hsn_sac_classifications where owner_user_id = ${ownerUserId}`),
    query(sql`select count(*)::int as total from gst.tax_rates where owner_user_id = ${ownerUserId}`),
    query(sql`select verification_status, count(*)::int as total from gst.tax_rates where owner_user_id = ${ownerUserId} group by verification_status`),
    query(sql`select count(*)::int as total from gst.gst_registrations where owner_user_id = ${ownerUserId}${hasCompany ? companyFilter : sql``}`),
    query(sql`select count(*)::int as total from gst.invoices where owner_user_id = ${ownerUserId}${hasCompany ? companyFilter : sql``}`),
    query(sql`select count(*)::int as total from gst.returns_filed where owner_user_id = ${ownerUserId}${hasCompany ? companyFilter : sql``}`),
    query(sql`select status, count(*)::int as total from gst.compliance_tasks where owner_user_id = ${ownerUserId}${hasCompany ? companyFilter : sql``} group by status`),
    query(sql`select count(*)::int as total from gst.notices where owner_user_id = ${ownerUserId}${hasCompany ? companyFilter : sql``} and status not in ('CLOSED', 'REPLIED')`),
    query(sql`select coalesce(sum(demand_tax),0)::float as tax, coalesce(sum(demand_penalty),0)::float as penalty, coalesce(sum(demand_interest),0)::float as interest
              from gst.notices where owner_user_id = ${ownerUserId}${hasCompany ? companyFilter : sql``} and status not in ('CLOSED', 'REPLIED')`),
    query(sql`select count(*)::int as total from gst.appeals where owner_user_id = ${ownerUserId}${hasCompany ? companyFilter : sql``} and status not in ('ALLOWED', 'DISMISSED', 'WITHDRAWN')`),
    query(sql`select coalesce(sum(disputed_tax + disputed_interest + disputed_penalty + disputed_fee),0)::float as total
              from gst.appeals where owner_user_id = ${ownerUserId}${hasCompany ? companyFilter : sql``} and status not in ('ALLOWED', 'DISMISSED', 'WITHDRAWN')`),
    query(sql`select count(*)::int as total from gst.reconciliation_items i
              join gst.reconciliation_runs r on r.id = i.run_id
              where i.owner_user_id = ${ownerUserId}${hasCompany ? sql` and r.company_id = ${actor.companyId}` : sql``}
                and i.status not in ('MATCHED', 'RESOLVED')`),
    query(sql`select coalesce(sum(reversal_required),0)::float as total from gst.itc_analyses where owner_user_id = ${ownerUserId}${hasCompany ? companyFilter : sql``}`),
    query(sql`select status, count(*)::int as total from gst.review_cases where owner_user_id = ${ownerUserId} group by status`),
    query(sql`select count(*)::int as total from gst.expert_profiles where owner_user_id = ${ownerUserId} and verification_status = 'VERIFIED'`),
    query(sql`select state, count(*)::int as total from gst.update_queue where owner_user_id = ${ownerUserId} group by state`),
    query(sql`select count(*)::int as total from gst.legal_sources where owner_user_id = ${ownerUserId}`),
    query(sql`select jurisdiction_type, monitoring_enabled, robots_and_terms_reviewed as terms_reviewed, count(*)::int as total from gst.jurisdictions where owner_user_id = ${ownerUserId} group by jurisdiction_type, monitoring_enabled, robots_and_terms_reviewed`),
    query(sql`select count(*)::int as total from gst.audit_findings f
              join gst.audit_runs r on r.id = f.run_id
              where f.owner_user_id = ${ownerUserId}${hasCompany ? sql` and r.company_id = ${actor.companyId}` : sql``}
                and f.status in ('OPEN', 'ACKNOWLEDGED', 'IN_REMEDIATION')`),
    query(sql`select count(*)::int as total from gst.research_runs where owner_user_id = ${ownerUserId}${hasCompany ? companyFilter : sql``}`),
  ])

  const total = (rows: Rows) => num(rows[0]?.total)
  const byKey = (rows: Rows, key: string) => num(rows.find((row) => str(row.status ?? row.state ?? row.source_text_status ?? row.verification_status) === key)?.total)

  const provisionTextRows = provisionText as { source_text_status?: string; total?: number }[]
  const provisionsVerified = provisionTextRows.filter((row) => ['SOURCE_VERIFIED', 'LEGAL_REVIEWED'].includes(str(row.source_text_status))).reduce((sum, row) => sum + num(row.total), 0)
  const provisionsPendingText = num(provisionTextRows.find((row) => str(row.source_text_status) === 'PENDING_INGESTION')?.total)

  const rateRows = rateVerified as { verification_status?: string; total?: number }[]
  const ratesVerified = rateRows.filter((row) => ['SOURCE_VERIFIED', 'LEGAL_REVIEWED'].includes(str(row.verification_status))).reduce((sum, row) => sum + num(row.total), 0)

  const taskRows = tasks as { status?: string; total?: number }[]
  const openTasks = taskRows.filter((row) => ['OPEN', 'IN_PROGRESS', 'BLOCKED'].includes(str(row.status))).reduce((sum, row) => sum + num(row.total), 0)
  const overdueTasks = num(taskRows.find((row) => str(row.status) === 'OVERDUE')?.total)

  const reviewRows = reviews as { status?: string; total?: number }[]
  const pendingReviews = reviewRows.filter((row) => ['PENDING', 'ASSIGNED'].includes(str(row.status))).reduce((sum, row) => sum + num(row.total), 0)
  const inReview = num(reviewRows.find((row) => str(row.status) === 'IN_REVIEW')?.total)
  const approvedReviews = num(reviewRows.find((row) => str(row.status) === 'APPROVED')?.total)
  const returnedReviews = reviewRows.filter((row) => ['RETURNED', 'REJECTED'].includes(str(row.status))).reduce((sum, row) => sum + num(row.total), 0)

  const updateRows = updates as { state?: string; total?: number }[]
  const queuedUpdates = updateRows.filter((row) => ['DISCOVERED', 'QUARANTINED', 'PARSED', 'CLASSIFIED', 'DIFF_READY', 'IMPACT_ANALYSIS'].includes(str(row.state))).reduce((sum, row) => sum + num(row.total), 0)
  const reviewPendingUpdates = num(updateRows.find((row) => str(row.state) === 'REVIEW_PENDING')?.total)
  const publishedUpdates = num(updateRows.find((row) => str(row.state) === 'PUBLISHED')?.total)
  const rejectedUpdates = updateRows.filter((row) => ['REJECTED', 'DUPLICATE', 'WITHDRAWN', 'PARSER_FAILED'].includes(str(row.state))).reduce((sum, row) => sum + num(row.total), 0)

  const jurisdictionRows = jurisdictions as { jurisdiction_type?: string; monitoring_enabled?: unknown; terms_reviewed?: unknown; total?: number }[]
  const jurisdictionTotal = jurisdictionRows.reduce((sum, row) => sum + num(row.total), 0)
  const states = jurisdictionRows.filter((row) => str(row.jurisdiction_type) === 'STATE').reduce((sum, row) => sum + num(row.total), 0)
  const unionTerritories = jurisdictionRows.filter((row) => str(row.jurisdiction_type) === 'UNION_TERRITORY').reduce((sum, row) => sum + num(row.total), 0)
  const central = jurisdictionRows.filter((row) => str(row.jurisdiction_type) === 'CENTRAL').reduce((sum, row) => sum + num(row.total), 0)
  const monitoringEnabled = jurisdictionRows.filter((row) => row.monitoring_enabled === true || row.monitoring_enabled === 't').reduce((sum, row) => sum + num(row.total), 0)
  const termsReviewed = jurisdictionRows.filter((row) => row.terms_reviewed === true || row.terms_reviewed === 't').reduce((sum, row) => sum + num(row.total), 0)

  const openNotices = total(notices)
  const noticeTax = num(noticeAmounts[0]?.tax)
  const noticePenalty = num(noticeAmounts[0]?.penalty)
  const noticeInterest = num(noticeAmounts[0]?.interest)
  const reconciliationDifferences = total(reconciliation)
  const auditExceptions = total(auditFindings)

  const upcoming = await query(
    sql`select task_type, form, provision, tax_period, due_date, status, jurisdiction_code from gst.compliance_tasks
        where owner_user_id = ${ownerUserId}${hasCompany ? companyFilter : sql``}
          and status in ('OPEN', 'IN_PROGRESS', 'BLOCKED', 'OVERDUE')
          and due_date is not null
        order by due_date asc limit 12`,
  )
  const asOf = today()

  const attention: CommandInsights['attention'] = []
  for (const row of upcoming as { task_type?: string; form?: string; provision?: string; tax_period?: string; due_date?: string; status?: string; jurisdiction_code?: string }[]) {
    const due = date(row.due_date)!
    const daysLeft = daysBetween(asOf, due)
    const form = str(row.form)
    attention.push({
      kind: str(row.task_type),
      label: [form || str(row.task_type), str(row.tax_period) ? `period ${str(row.tax_period)}` : null, str(row.provision)].filter(Boolean).join(' · '),
      detail: daysLeft < 0 ? `${Math.abs(daysLeft)} day${Math.abs(daysLeft) === 1 ? '' : 's'} overdue` : daysLeft === 0 ? 'Due today' : `Due in ${daysLeft} day${daysLeft === 1 ? '' : 's'}`,
      due,
      severity: daysLeft < 0 ? 'CRITICAL' : daysLeft <= 7 ? 'HIGH' : 'MEDIUM',
      jurisdiction: row.jurisdiction_code ? str(row.jurisdiction_code) : null,
    })
  }
  if (openNotices > 0) {
    attention.push({
      kind: 'NOTICE',
      label: `${openNotices} open GST notice${openNotices === 1 ? '' : 's'}`,
      detail: `Disputed tax ₹${noticeTax.toLocaleString('en-IN')} · penalty ₹${noticePenalty.toLocaleString('en-IN')} · interest ₹${noticeInterest.toLocaleString('en-IN')}`,
      due: null, severity: noticeTax > 0 ? 'CRITICAL' : 'HIGH', jurisdiction: null,
    })
  }
  if (pendingReviews > 0) {
    attention.push({ kind: 'REVIEW', label: `${pendingReviews} draft${pendingReviews === 1 ? '' : 's'} awaiting expert approval`, detail: 'No advice may be published until a verified expert approves it.', due: null, severity: 'HIGH', jurisdiction: null })
  }
  if (reconciliationDifferences > 0) {
    attention.push({ kind: 'RECONCILIATION', label: `${reconciliationDifferences} GSTR-2B difference${reconciliationDifferences === 1 ? '' : 's'}`, detail: 'Section 16(2)(aa) bars credit on lines missing from 2B.', due: null, severity: 'HIGH', jurisdiction: null })
  }
  if (provisionsPendingText > 0) {
    attention.push({ kind: 'LEGAL_LIBRARY', label: `${provisionsPendingText} provision${provisionsPendingText === 1 ? '' : 's'} without ingested text`, detail: 'Headings are registered; operative wording must be captured from India Code or the CBIC portal before it can be quoted.', due: null, severity: 'MEDIUM', jurisdiction: null })
  }
  if (monitoringEnabled === 0) {
    attention.push({ kind: 'SOURCE_MONITORING', label: 'Automatic legal update monitoring is not enabled', detail: `${sources.length ? total(sources) : OFFICIAL_SOURCES.length} official sources are registered. Enable monitoring only after reviewing robots.txt and each portal's terms of use.`, due: null, severity: 'MEDIUM', jurisdiction: null })
  }
  if (auditExceptions > 0) {
    attention.push({ kind: 'AUDIT', label: `${auditExceptions} open audit finding${auditExceptions === 1 ? '' : 's'}`, detail: 'From the 100-dimensional audit engine.', due: null, severity: 'HIGH', jurisdiction: null })
  }

  const severityOrder: Record<string, number> = { CRITICAL: 0, HIGH: 1, MEDIUM: 2, LOW: 3, INFO: 4 }
  attention.sort((a, b) => (severityOrder[a.severity] ?? 9) - (severityOrder[b.severity] ?? 9))

  const kpis: CommandInsights['kpis'] = COMMAND_CENTRE_KPIS.map((label) => {
    switch (label) {
      case 'Total indexed legal documents':
        return { key: 'documents', label, value: String(total(documents)), detail: `${GST_STATUTORY_FAMILIES.length} GST families · ${HISTORICAL_LAW_FAMILIES.length} historical families`, tone: total(documents) > 0 ? 'success' : 'warning' } as const
      case 'Verified legal provisions':
        return { key: 'provisions', label, value: `${provisionsVerified} / ${total(provisions)}`, detail: provisionsPendingText > 0 ? `${provisionsPendingText} awaiting text ingestion` : 'All provisions carry ingested text', tone: provisionsVerified > 0 ? 'success' : 'warning' } as const
      case 'Pending amendments':
        return { key: 'amendments', label, value: String(total(amendments)), detail: 'Amendments registered against their parent provisions', tone: 'info' } as const
      case 'Pending expert approvals':
        return { key: 'reviews', label, value: String(pendingReviews + inReview), detail: `${pendingReviews} pending · ${inReview} in review · ${approvedReviews} approved`, tone: pendingReviews > 0 ? 'warning' : 'success' } as const
      case 'State coverage':
        return { key: 'coverage', label, value: `${jurisdictionTotal} / ${JURISDICTIONS.length}`, detail: `${states} states · ${unionTerritories} UTs · ${central} central`, tone: jurisdictionTotal >= JURISDICTIONS.length ? 'success' : 'warning' } as const
      case 'Latest notification':
        return { key: 'notifications', label, value: String(total(notifications)), detail: 'Notifications and circulars in the register', tone: 'info' } as const
      case 'Upcoming compliance deadlines':
        return { key: 'deadlines', label, value: String(openTasks + overdueTasks), detail: overdueTasks > 0 ? `${overdueTasks} overdue` : 'None overdue', tone: overdueTasks > 0 ? 'danger' : openTasks > 0 ? 'warning' : 'success' } as const
      case 'GST audit exceptions':
        return { key: 'audit', label, value: String(auditExceptions), detail: 'Open findings from the 100D engine', tone: auditExceptions > 0 ? 'danger' : 'success' } as const
      case 'Open GST notices':
        return { key: 'notices', label, value: String(openNotices), detail: noticeTax > 0 ? `Disputed tax ₹${noticeTax.toLocaleString('en-IN')}` : 'No disputed tax recorded', tone: openNotices > 0 ? 'danger' : 'success' } as const
      case 'ITC reconciliation differences':
        return { key: 'reconciliation', label, value: String(reconciliationDifferences), detail: 'Lines not matched to GSTR-2B', tone: reconciliationDifferences > 0 ? 'warning' : 'success' } as const
      case 'Legal research activity':
        return { key: 'research', label, value: String(total(research)), detail: 'Research runs recorded', tone: 'info' } as const
      case 'MCP integration health':
        return { key: 'mcp', label, value: `${MCP_TOOLS.filter((tool) => !tool.guarded).length} / ${MCP_TOOLS.length}`, detail: `${MCP_TOOLS.filter((tool) => tool.guarded).length} guarded tools require dual control`, tone: 'info' } as const
      default:
        return { key: label, label, value: '—', detail: '', tone: 'neutral' } as const
    }
  })

  const counts: Record<string, number> = {}
  for (const entity of ENTITIES) {
    counts[entity.key] = 0
  }
  const countParts = ENTITIES.map((entity) => {
    const scoped = hasCompany ? companyCondition(entity, actor.companyId) : null
    return sql`select ${entity.key} as entity, count(*)::int as total from ${sql.join(entity.table.split('.').map((part) => sql.identifier(part)), sql`.`)}
               where owner_user_id = ${ownerUserId}${scoped ? sql` and ${scoped}` : sql``}`
  })
  const countRows = await query(sql.join(countParts, sql` union all `))
  for (const row of countRows as { entity: string; total: number }[]) counts[row.entity] = num(row.total)

  return {
    kpis,
    attention,
    jurisdictionCoverage: {
      total: jurisdictionTotal, states, unionTerritories, central, monitoringEnabled, termsReviewed,
      percent: JURISDICTIONS.length === 0 ? 0 : Math.round((jurisdictionTotal / JURISDICTIONS.length) * 100),
    },
    legalLibrary: {
      documents: total(documents), provisions: total(provisions), provisionsVerified,
      provisionsPendingText, amendments: total(amendments), notifications: total(notifications),
      judgments: total(judgments), relationships: total(relationships),
    },
    rateSchedule: { classifications: total(classifications), rates: total(rates), verified: ratesVerified, unverified: total(rates) - ratesVerified },
    compliance: { registrations: total(registrations), invoices: total(invoices), returnsFiled: total(returnsFiled), openTasks, overdueTasks, upcomingTasks: upcoming.length },
    exposure: {
      openNotices, noticeTax, noticePenalty, noticeInterest,
      appeals: total(appeals), appealDisputed: num(appealAmounts[0]?.total),
      reconciliationDifferences, itcReversal: num(itcReversal[0]?.total),
    },
    review: { pending: pendingReviews, inReview, approved: approvedReviews, returned: returnedReviews, experts: total(experts) },
    updates: { queued: queuedUpdates, reviewPending: reviewPendingUpdates, published: publishedUpdates, rejected: rejectedUpdates, sources: total(sources) },
    counts,
  }
}

// ------------------------------------------------------------- return calendar

/**
 * Builds the statutory return calendar from the notified forms.
 *
 * Due dates are computed from the form's notified day for the period, adjusted
 * for the monthly or quarterly filing option. Where a notification fixes a
 * different date for a particular period, the engine flags it rather than
 * asserting the computed date.
 */
export function computeReturnCalendar(input: {
  periods?: number
  filingFrequency?: 'MONTHLY' | 'QUARTERLY'
  fromDate?: string
}): { form: string; provision: string; description: string; period: string; dueDate: string; frequency: string; daysFromToday: number; status: string; warnings: string[] }[] {
  const periods = Math.min(Math.max(input.periods ?? 6, 1), 24)
  const frequency = input.filingFrequency ?? 'MONTHLY'
  const asOf = today()
  const start = input.fromDate ? new Date(`${input.fromDate}T00:00:00Z`) : new Date(`${asOf.slice(0, 7)}-01T00:00:00Z`)
  const out: { form: string; provision: string; description: string; period: string; dueDate: string; frequency: string; daysFromToday: number; status: string; warnings: string[] }[] = []

  for (let index = 0; index < periods; index += 1) {
    const periodStart = new Date(start)
    periodStart.setUTCMonth(periodStart.getUTCMonth() + (frequency === 'QUARTERLY' ? index * 3 : index))
    const periodLabel = frequency === 'QUARTERLY'
      ? `Q${Math.floor(periodStart.getUTCMonth() / 3) + 1} ${periodStart.getUTCFullYear()}`
      : periodStart.toISOString().slice(0, 7)

    for (const form of RETURN_FORMS) {
      if (form.frequency === 'AUTO_DRAFTED' || form.frequency === 'AS_APPLICABLE' || form.frequency === 'TRANSITIONAL' || form.frequency === 'FINAL') continue
      if (form.frequency === 'ANNUAL' && frequency === 'MONTHLY' && periodStart.getUTCMonth() !== 2) continue
      if (form.frequency === 'QUARTERLY' && frequency !== 'QUARTERLY') continue

      const dueDay = frequency === 'QUARTERLY' ? form.quarterlyDueDay : form.normalDueDay
      if (dueDay <= 0) continue

      // The due date falls in the month following the period for monthly filers.
      const dueMonth = new Date(periodStart)
      dueMonth.setUTCMonth(dueMonth.getUTCMonth() + (form.frequency === 'ANNUAL' ? 12 : 1))
      const lastDay = new Date(Date.UTC(dueMonth.getUTCFullYear(), dueMonth.getUTCMonth() + 1, 0)).getUTCDate()
      const dueDate = `${dueMonth.toISOString().slice(0, 7)}-${String(Math.min(dueDay, lastDay)).padStart(2, '0')}`
      const daysFromToday = daysBetween(asOf, dueDate)

      const warnings: string[] = []
      if (form.form === 'GSTR-1' || form.form === 'GSTR-3B') {
        warnings.push('The notified due date varies by state for QRMP filers. Confirm the date notified for this registration before relying on the computed one.')
      }
      if (form.frequency === 'ANNUAL') warnings.push('The annual return due date is 31 December following the financial year, subject to notification.')

      out.push({
        form: form.form,
        provision: form.provision,
        description: form.description,
        period: periodLabel,
        dueDate,
        frequency: form.frequency,
        daysFromToday,
        status: daysFromToday < 0 ? 'PASSED' : daysFromToday <= 7 ? 'DUE_SOON' : 'UPCOMING',
        warnings,
      })
    }
  }

  return out.sort((a, b) => a.dueDate.localeCompare(b.dueDate))
}

// ------------------------------------------------------------- remedy research

/**
 * Remedy research from the statutory catalogue.
 *
 * The engine returns the remedy structure the specification requires — all
 * fifteen parts — populated from the catalogue, the limitation rules and the
 * live record counts. Parts that need facts the engine does not have are
 * returned as explicit gaps, never filled in.
 */
export async function researchRemedy(input: {
  ownerUserId: string
  companyId: string | null
  problem: string
  disputedAmount?: number
  triggerDate?: string
  fraud?: boolean
}): Promise<{
  problem: string
  matched: { problem: string; response: string; category: string; forum: string; provisions: readonly string[] } | null
  parts: Record<string, string>
  limitation: LimitationAnalysis[]
  preDeposit: ReturnType<typeof computePreDeposit> | null
  interest: ReturnType<typeof computeInterest> | null
  evidenceGaps: string[]
  relatedRecords: { kind: string; count: number }[]
  reviewRequired: boolean
  warnings: string[]
}> {
  const problem = input.problem.trim()
  const normalised = problem.toLowerCase()
  const matched = REMEDY_CATALOGUE.find((remedy) => remedy.problem.toLowerCase() === normalised)
    ?? REMEDY_CATALOGUE.find((remedy) => normalised.includes(remedy.problem.toLowerCase().split(' ')[0]!) || remedy.problem.toLowerCase().split(' ').some((word) => word.length > 3 && normalised.includes(word)))
    ?? null

  const warnings: string[] = []
  const evidenceGaps: string[] = []
  const triggerDate = input.triggerDate ?? today()
  const disputedAmount = num(input.disputedAmount)

  if (!matched) {
    warnings.push(`"${problem}" does not match an entry in the statutory remedy catalogue. The analysis below is generic; a professional must identify the applicable remedy.`)
    evidenceGaps.push('The problem has not been classified against the remedy catalogue.')
  }

  const limitation = analyseLimitation({ triggerDate, fraud: input.fraud })
  const demandRules = limitation.filter((rule) => ['S73_NORMAL_DEMAND', 'S74_FRAUD_DEMAND', 'S74A_AMENDED_FRAMEWORK'].includes(rule.ruleKey))
  const appealRules = matched?.forum ? limitation.filter((rule) => rule.ruleKey.includes(matched.forum.replace('APPELLATE_AUTHORITY_S107', 'S107').replace('APPELLATE_TRIBUNAL_S112', 'S112').replace('ADJUDICATING_AUTHORITY', 'S73'))) : []

  const preDeposit = matched?.forum && disputedAmount > 0
    ? computePreDeposit({ forum: matched.forum, disputedTax: disputedAmount })
    : null

  const interest = disputedAmount > 0
    ? computeInterest({ taxAmount: disputedAmount, dueDate: triggerDate, basis: input.fraud ? 'WRONG_ITC' : 'DELAYED_PAYMENT' })
    : null

  const companyFilter = input.companyId ? sql` and company_id = ${input.companyId}` : sql``
  const hasCompany = Boolean(input.companyId)
  const [notices, appeals, invoices, itc, reconciliation] = await Promise.all([
    query(sql`select count(*)::int as total from gst.notices where owner_user_id = ${input.ownerUserId}${hasCompany ? companyFilter : sql``}`),
    query(sql`select count(*)::int as total from gst.appeals where owner_user_id = ${input.ownerUserId}${hasCompany ? companyFilter : sql``}`),
    query(sql`select count(*)::int as total from gst.invoices where owner_user_id = ${input.ownerUserId}${hasCompany ? companyFilter : sql``}`),
    query(sql`select count(*)::int as total from gst.itc_analyses where owner_user_id = ${input.ownerUserId}${hasCompany ? companyFilter : sql``}`),
    query(sql`select count(*)::int as total from gst.reconciliation_items i
              join gst.reconciliation_runs r on r.id = i.run_id
              where i.owner_user_id = ${input.ownerUserId}${hasCompany ? sql` and r.company_id = ${input.companyId}` : sql``}`),
  ])

  const relatedRecords = [
    { kind: 'Notices', count: num(notices[0]?.total) },
    { kind: 'Appeals', count: num(appeals[0]?.total) },
    { kind: 'Invoices', count: num(invoices[0]?.total) },
    { kind: 'ITC analyses', count: num(itc[0]?.total) },
    { kind: 'Reconciliation lines', count: num(reconciliation[0]?.total) },
  ]

  if (num(invoices[0]?.total) === 0) evidenceGaps.push('No invoices are recorded for the company in scope, so the transaction facts cannot be established from the module.')
  if (num(notices[0]?.total) === 0 && matched?.category === 'REPLY_TO_NOTICE') evidenceGaps.push('No notice is registered. Upload the notice so its allegations, sections and amounts can be extracted.')

  const config = await loadEngineConfig(input.ownerUserId)
  const reviewRequired = Boolean(config.requireExpertApproval)

  const parts: Record<string, string> = {}
  for (const part of REMEDY_OUTPUT_PARTS) {
    parts[part] = remedyPart(part, { matched, problem, disputedAmount, triggerDate, limitation: demandRules, appealRules, preDeposit, interest, evidenceGaps, reviewRequired, relatedRecords })
  }

  if (reviewRequired) warnings.push('Engine configuration requires expert approval before any remedy advice is published. This output is a draft for professional review.')

  return { problem, matched, parts, limitation, preDeposit, interest, evidenceGaps, relatedRecords, reviewRequired, warnings }
}

function remedyPart(part: string, context: {
  matched: { problem: string; response: string; category: string; forum: string; provisions: readonly string[] } | null
  problem: string
  disputedAmount: number
  triggerDate: string
  limitation: LimitationAnalysis[]
  appealRules: LimitationAnalysis[]
  preDeposit: ReturnType<typeof computePreDeposit> | null
  interest: ReturnType<typeof computeInterest> | null
  evidenceGaps: string[]
  reviewRequired: boolean
  relatedRecords: { kind: string; count: number }[]
}): string {
  const { matched } = context
  switch (part) {
    case 'Problem identification':
      return matched ? `${matched.problem} — ${matched.response}.` : `${context.problem}. The problem has not been matched to an entry in the statutory remedy catalogue.`
    case 'Applicable legal provision':
      return matched ? matched.provisions.join('; ') : 'Not established — the problem has not been classified.'
    case 'Relevant rule':
      return matched?.category === 'REVERSAL_AND_PAYMENT' ? 'Rule 37 (reversal on non-payment to supplier); Rule 38 (reversal by banking companies and insurers)'
        : matched?.category === 'RECTIFICATION' ? 'Rule 88A (interest and late fee); Rule 88C (set-off of credit)'
        : matched?.category === 'APPEAL' ? 'Rule 108 (appeal to the appellate authority); Rule 112 (appeal to the Tribunal)'
        : matched?.category === 'REVOCATION' ? 'Rule 23 (revocation of cancellation)'
        : matched?.category === 'CLASSIFICATION_CORRECTION' ? 'Rule 46 (invoice contents, including HSN/SAC)'
        : 'Identify the rule under the applicable section before advising.'
    case 'Notification and circular references':
      return 'No notification or circular is cited automatically. Search the notification register for the instrument applicable to the transaction date before advising.'
    case 'Relevant judgments':
      return 'No judgment is cited automatically. Search the case law register for decisions on the identified provisions; a precedent is only persuasive within its forum\'s jurisdiction.'
    case 'Facts established':
      return context.relatedRecords.filter((record) => record.count > 0).map((record) => `${record.kind}: ${record.count}`).join('; ') || 'No facts are established from the module records.'
    case 'Missing evidence':
      return context.evidenceGaps.length > 0 ? context.evidenceGaps.join('; ') : 'No evidence gap identified from the module records. Confirm the documentary evidence independently.'
    case 'Available remedy':
      return matched ? `${matched.response}, before the ${matched.forum.replaceAll('_', ' ').toLowerCase()}.` : 'The available remedy cannot be determined until the problem is classified.'
    case 'Eligibility conditions':
      return matched?.category === 'REVOCATION' ? 'Revocation is available only where the cancellation was for a default in furnishing a return, and only after the default return and any interest, penalty and late fee have been paid.'
        : matched?.category === 'APPEAL' ? 'The appeal must be filed within the limitation window and the mandatory pre-deposit must be paid before it is admitted.'
        : matched?.category === 'REVERSAL_AND_PAYMENT' ? 'Reversal must be made in the return for the period in which the default is identified, with interest from the date the credit was wrongly availed.'
        : 'Establish the conditions under the identified provision before proceeding.'
    case 'Limitation period':
      return context.limitation.length > 0
        ? context.limitation.map((rule) => `${rule.provision}: ${rule.label} — deadline ${rule.deadline}${rule.extendedDeadline ? ` (extendable to ${rule.extendedDeadline})` : ''}, ${rule.status.toLowerCase()}`).join('; ')
        : 'No limitation window computed — supply the trigger date.'
    case 'Estimated financial exposure':
      if (context.disputedAmount <= 0) return 'No disputed amount supplied, so exposure cannot be quantified.'
      const interestText = context.interest ? ` Interest under ${context.interest.provision} at ${context.interest.ratePercent}% for ${context.interest.days} day${context.interest.days === 1 ? '' : 's'}: ₹${context.interest.interest.toLocaleString('en-IN')}.` : ''
      const depositText = context.preDeposit ? ` Mandatory pre-deposit under ${context.preDeposit.provision}: ₹${context.preDeposit.required.toLocaleString('en-IN')}.` : ''
      return `Disputed amount ₹${context.disputedAmount.toLocaleString('en-IN')}.${interestText}${depositText}`
    case 'Risks and counterarguments':
      return 'The department may contend the extended limitation applies where suppression is alleged, and may resist any condonation of delay. The assessee may contend the shorter window applies and that the demand is time-barred. Which prevails turns on the facts and requires professional judgement.'
    case 'Required documents':
      return matched?.category === 'REPLY_TO_NOTICE' ? 'The notice, the tax invoices, the filed returns with acknowledgements, the payment challans, the books of account for the period, and the GSTR-2B statements.'
        : matched?.category === 'APPEAL' ? 'The impugned order, the appeal form, the pre-deposit challan, the grounds of appeal with supporting evidence, and the certified copy of the order appealed against.'
        : matched?.category === 'REVERSAL_AND_PAYMENT' ? 'The invoices, the payment evidence to the supplier, the GSTR-2B statements, and the return in which the reversal is made.'
        : 'Identify the documents required by the applicable provision and rule.'
    case 'Draft response':
      return 'No draft is generated automatically. A draft reply is produced only from the extracted notice allegations and the identified provisions, and only for professional review.'
    case 'Professional review status':
      return context.reviewRequired ? 'Pending expert review. Engine configuration requires approval by a verified expert before this advice may be published.' : 'Expert review is not mandated by the current engine configuration, but professional sign-off is still required before any filing.'
    default:
      return 'Not established.'
  }
}

// ------------------------------------------------------------- law as of date

/**
 * "Law as of a date" — the bitemporal query the specification requires.
 *
 * Returns the documents and provisions whose validity window contains the date,
 * together with the amendments that had taken effect by then. A repealed
 * instrument is returned as repealed, never as current.
 */
export async function computeLawAsOf(input: { ownerUserId: string; asOfDate: string; jurisdictionCode?: string }): Promise<{
  asOfDate: string
  jurisdictionCode: string
  documents: { id: string; code: string; title: string; kind: string; family: string; authorityLevel: number; legalEffect: string; effectiveFrom: string | null; effectiveTo: string | null; isCurrent: boolean }[]
  amendmentsInForce: { id: string; reference: string; type: string; effectiveFrom: string | null; summary: string | null; retrospective: boolean }[]
  notificationsInForce: { code: string; number: string; title: string; kind: string; effectiveFrom: string | null; jurisdictionCode: string | null }[]
  provisionsInForce: number
  provisions: { id: string; reference: string; heading: string; documentCode: string; versionNumber: number | null; versionFrom: string | null; versionTo: string | null; verification: string; wording: string }[]
  warnings: string[]
}> {
  const jurisdictionCode = input.jurisdictionCode ?? 'IN-CENTRAL'
  const asOfDate = input.asOfDate

  const documents = await query(
    sql`select id, document_code, title, document_kind, statutory_family, authority_level, legal_effect,
               effective_from, effective_to, is_current
        from gst.legal_documents
        where owner_user_id = ${input.ownerUserId}
          and (effective_from is null or effective_from <= ${asOfDate}::date)
          and (effective_to is null or effective_to > ${asOfDate}::date)
        order by authority_level asc, original_date desc
        limit 200`,
  )

  // An amendment has no reference of its own; it is identified by the document
  // that made it, so the join supplies the citation.
  const amendments = await query(
    sql`select a.id, a.amendment_type, a.effective_from, a.diff_summary, a.jurisdiction_code, a.retrospective,
               d.document_code, d.title, d.reference_number
        from gst.amendments a
        join gst.legal_documents d on d.id = a.amending_document_id
        where a.owner_user_id = ${input.ownerUserId}
          and a.effective_from is not null and a.effective_from <= ${asOfDate}::date
        order by a.effective_from desc limit 60`,
  )

  const notifications = await query(
    sql`select document_code, title, reference_number, effective_from, jurisdiction_code, document_kind
        from gst.legal_documents
        where owner_user_id = ${input.ownerUserId}
          and document_kind in ('NOTIFICATION', 'CIRCULAR', 'ORDER', 'GAZETTE', 'PRESS_RELEASE')
          and effective_from is not null and effective_from <= ${asOfDate}::date
        order by effective_from desc limit 60`,
  )

  // A provision carries no validity window of its own: its wording lives in
  // provision_versions. A provision is in force on the date when its document
  // is, and when it either has no recorded version yet or one version covers
  // that date. The covering version is returned so the wording is the one that
  // applied then, not today's.
  const provisions = await query(
    sql`select p.id, p.provision_reference, p.heading, d.document_code,
               v.version_number, v.effective_from as version_from, v.effective_to as version_to,
               v.verification_status, left(coalesce(v.operative_text, p.notes, ''), 240) as wording
        from gst.legal_provisions p
        join gst.legal_documents d on d.id = p.document_id
        left join lateral (
          select pv.version_number, pv.effective_from, pv.effective_to, pv.verification_status, pv.operative_text
          from gst.provision_versions pv
          where pv.provision_id = p.id
            and pv.effective_from <= ${asOfDate}::date
            and (pv.effective_to is null or pv.effective_to > ${asOfDate}::date)
          order by pv.effective_from desc limit 1
        ) v on true
        where p.owner_user_id = ${input.ownerUserId}
          and (d.effective_from is null or d.effective_from <= ${asOfDate}::date)
          and (d.effective_to is null or d.effective_to > ${asOfDate}::date)
          and (v.version_number is not null
               or not exists (select 1 from gst.provision_versions x where x.provision_id = p.id))
        order by d.document_code asc, p.ordinal asc nulls last
        limit 400`,
  )

  const warnings: string[] = []
  const repealed = documents.filter((row) => str(row.legal_effect) === 'REPEALED' || str(row.legal_effect) === 'SUPERSEDED')
  if (repealed.length > 0) warnings.push(`${repealed.length} instrument${repealed.length === 1 ? '' : 's'} in force on ${asOfDate} ${repealed.length === 1 ? 'has since been' : 'have since been'} repealed or superseded. They are shown with their status at that date and must not be presented as current law.`)
  if (documents.length === 0) warnings.push(`No legal document has a validity window containing ${asOfDate}. The library may not yet carry effective dates for the instruments relevant to that period.`)

  return {
    asOfDate,
    jurisdictionCode,
    documents: documents.map((row) => ({
      id: str(row.id), code: str(row.document_code), title: str(row.title), kind: str(row.document_kind),
      family: str(row.statutory_family), authorityLevel: num(row.authority_level), legalEffect: str(row.legal_effect),
      effectiveFrom: date(row.effective_from), effectiveTo: date(row.effective_to),
      isCurrent: row.is_current === true || row.is_current === 't',
    })),
    amendmentsInForce: amendments.map((row) => ({
      id: str(row.id),
      reference: str(row.reference_number) || str(row.document_code),
      type: str(row.amendment_type),
      effectiveFrom: date(row.effective_from),
      summary: row.diff_summary ? str(row.diff_summary) : null,
      retrospective: row.retrospective === true || row.retrospective === 't',
    })),
    notificationsInForce: notifications.map((row) => ({
      code: str(row.document_code),
      number: str(row.reference_number) || str(row.document_code),
      title: str(row.title),
      kind: str(row.document_kind),
      effectiveFrom: date(row.effective_from),
      jurisdictionCode: row.jurisdiction_code ? str(row.jurisdiction_code) : null,
    })),
    provisionsInForce: provisions.length,
    provisions: provisions.slice(0, 150).map((row) => ({
      id: str(row.id),
      reference: str(row.provision_reference),
      heading: str(row.heading),
      documentCode: str(row.document_code),
      versionNumber: row.version_number === null || row.version_number === undefined ? null : num(row.version_number),
      versionFrom: date(row.version_from),
      versionTo: date(row.version_to),
      verification: row.verification_status ? str(row.verification_status) : 'NO_VERSION_RECORDED',
      wording: str(row.wording),
    })),
    warnings,
  }
}

// --------------------------------------------------------- authority hierarchy

/** The statutory authority hierarchy, with the live document count at each level. */
export async function computeAuthorityHierarchy(input: { ownerUserId: string }): Promise<{
  levels: { level: number; family: string; label: string; legalEffect: string; documents: number; note: string }[]
  warnings: string[]
}> {
  const rows = await query(
    sql`select statutory_family, authority_level, count(*)::int as total
        from gst.legal_documents where owner_user_id = ${input.ownerUserId}
        group by statutory_family, authority_level order by authority_level asc`,
  )
  const counts = new Map<string, number>()
  for (const row of rows as { statutory_family?: string; total?: number }[]) {
    counts.set(str(row.statutory_family), (counts.get(str(row.statutory_family)) ?? 0) + num(row.total))
  }

  const all = [...GST_STATUTORY_FAMILIES, ...HISTORICAL_LAW_FAMILIES.map((family) => ({
    family: family.family, label: family.label, authorityLevel: 2, legalEffect: 'REPEALED' as const,
  }))]

  const levels = all
    .map((family) => ({
      level: family.authorityLevel,
      family: family.family,
      label: family.label,
      legalEffect: family.legalEffect,
      documents: counts.get(family.family) ?? 0,
      note: authorityNote(family.authorityLevel, family.legalEffect),
    }))
    .sort((a, b) => a.level - b.level || a.label.localeCompare(b.label))

  const warnings: string[] = []
  const missing = levels.filter((level) => level.documents === 0)
  if (missing.length > 0) warnings.push(`${missing.length} authorit${missing.length === 1 ? 'y level has' : 'y levels have'} no indexed documents yet: ${missing.slice(0, 6).map((level) => level.label).join(', ')}${missing.length > 6 ? '…' : ''}.`)
  warnings.push('Where a circular conflicts with a notification, the notification prevails. Where a notification conflicts with the Act or the Rules, the Act and the Rules prevail. A Council recommendation is not operative until the Government implements it by notification.')

  return { levels, warnings }
}

function authorityNote(level: number, legalEffect: string): string {
  if (legalEffect === 'REPEALED') return 'Repealed with effect from the appointed day. Retained for historical and transition analysis only.'
  switch (level) {
    case 1: return 'The Constitution is the supreme authority. Articles 246A, 269A and 279A enable GST.'
    case 2: return 'An Act of Parliament or a State Legislature binds absolutely within its field.'
    case 3: return 'Rules are subordinate legislation made under the Act and bind within the scope the Act delegates.'
    case 4: return 'A notification is the instrument by which an exemption, a rate or an appointment takes legal effect.'
    case 5: return 'A judgment binds within the forum\'s jurisdiction and is persuasive elsewhere. A Supreme Court decision binds throughout India under Article 141.'
    case 6: return 'A circular explains the department\'s understanding. It binds the department but not the assessee, and cannot override the Act.'
    case 7: return 'A Council recommendation is not law until the Government implements it by notification.'
    case 8: return 'A portal advisory and an FAQ are technical guidance with no independent legal force.'
    case 9: return 'Commentary is persuasive only and is never cited as authority.'
    default: return 'Authority level not classified.'
  }
}

// --------------------------------------------------------- jurisdiction coverage

/** State and UT coverage, with the local tax head and the historical VAT law. */
export async function computeJurisdictionCoverage(input: { ownerUserId: string }): Promise<{
  jurisdictions: {
    code: string; name: string; type: string; gstStateCode: string | null; hasLegislature: boolean
    localTaxHead: string; sgstAct: string | null; historicalVatLaw: string | null; website: string | null
    monitoringEnabled: boolean; termsReviewed: boolean; sourceCoverage: string; documents: number; notes: string | null
  }[]
  totals: { registered: number; expected: number; states: number; unionTerritories: number; central: number; monitoringEnabled: number; termsReviewed: number; percent: number }
  warnings: string[]
}> {
  const rows = await query(
    sql`select j.*, (select count(*)::int from gst.legal_documents d
                     where d.owner_user_id = j.owner_user_id and d.jurisdiction_code = j.jurisdiction_code) as documents
        from gst.jurisdictions j where j.owner_user_id = ${input.ownerUserId}
        order by j.jurisdiction_type asc, j.name asc`,
  )

  const jurisdictions = rows.map((row) => {
    const seed = JURISDICTIONS.find((item) => item.code === str(row.jurisdiction_code))
    return {
      code: str(row.jurisdiction_code),
      name: str(row.name),
      type: str(row.jurisdiction_type),
      gstStateCode: row.gst_state_code ? str(row.gst_state_code) : null,
      hasLegislature: row.has_legislature === true || row.has_legislature === 't',
      localTaxHead: str(row.local_tax_head) || (seed ? localTaxHead(seed) : 'CGST+IGST'),
      sgstAct: row.sgst_act ? str(row.sgst_act) : null,
      historicalVatLaw: row.historical_vat_law ? str(row.historical_vat_law) : null,
      website: row.official_website ? str(row.official_website) : null,
      monitoringEnabled: row.monitoring_enabled === true || row.monitoring_enabled === 't',
      termsReviewed: row.robots_and_terms_reviewed === true || row.robots_and_terms_reviewed === 't',
      sourceCoverage: str(row.source_coverage, 'NOT_ASSESSED'),
      documents: num(row.documents),
      notes: row.coverage_notes ? str(row.coverage_notes) : null,
    }
  })

  const states = jurisdictions.filter((item) => item.type === 'STATE').length
  const unionTerritories = jurisdictions.filter((item) => item.type === 'UNION_TERRITORY').length
  const central = jurisdictions.filter((item) => item.type === 'CENTRAL').length
  const monitoringEnabled = jurisdictions.filter((item) => item.monitoringEnabled).length
  const termsReviewed = jurisdictions.filter((item) => item.termsReviewed).length

  const warnings: string[] = []
  if (jurisdictions.length < JURISDICTIONS.length) warnings.push(`${JURISDICTIONS.length - jurisdictions.length} jurisdiction${JURISDICTIONS.length - jurisdictions.length === 1 ? '' : 's'} from the statutory list are not yet registered.`)
  if (monitoringEnabled === 0) warnings.push('Automatic monitoring is disabled for every jurisdiction. This is deliberate: no portal is crawled until its robots.txt and terms of use have been reviewed and recorded.')
  if (termsReviewed === 0) warnings.push('No jurisdiction has a recorded robots.txt and terms-of-use review. Complete that review before enabling monitoring.')
  const withoutLegislature = jurisdictions.filter((item) => item.type === 'UNION_TERRITORY' && !item.hasLegislature)
  if (withoutLegislature.length > 0) warnings.push(`${withoutLegislature.length} Union Territory ${withoutLegislature.length === 1 ? 'has' : 'have'} no legislature and therefore no SGST Act: UTGST applies instead — ${withoutLegislature.map((item) => item.name).join(', ')}.`)

  return {
    jurisdictions,
    totals: {
      registered: jurisdictions.length, expected: JURISDICTIONS.length, states, unionTerritories, central,
      monitoringEnabled, termsReviewed,
      percent: JURISDICTIONS.length === 0 ? 0 : Math.round((jurisdictions.length / JURISDICTIONS.length) * 100),
    },
    warnings,
  }
}

// ------------------------------------------------------------- state comparison

/** Compares jurisdictions on the dimensions that actually differ between them. */
export async function computeStateComparison(input: { ownerUserId: string; jurisdictionCodes?: string[] }): Promise<{
  rows: { code: string; name: string; type: string; localTaxHead: string; sgstAct: string | null; historicalVatLaw: string | null; documents: number; rates: number; monitoringEnabled: boolean }[]
  differences: { dimension: string; detail: string }[]
  warnings: string[]
}> {
  const codes = input.jurisdictionCodes ?? []
  const filter = codes.length > 0
    ? sql` and j.jurisdiction_code = any(${sqlArray(codes)})`
    : sql``

  const rows = await query(
    sql`select j.jurisdiction_code, j.name, j.jurisdiction_type, j.local_tax_head, j.sgst_act,
               j.historical_vat_law, j.monitoring_enabled,
               (select count(*)::int from gst.legal_documents d where d.owner_user_id = j.owner_user_id and d.jurisdiction_code = j.jurisdiction_code) as documents,
               (select count(*)::int from gst.tax_rates r where r.owner_user_id = j.owner_user_id and r.jurisdiction_code = j.jurisdiction_code) as rates
        from gst.jurisdictions j
        where j.owner_user_id = ${input.ownerUserId}${filter}
        order by j.jurisdiction_type asc, j.name asc
        limit 60`,
  )

  const comparison = rows.map((row) => ({
    code: str(row.jurisdiction_code),
    name: str(row.name),
    type: str(row.jurisdiction_type),
    localTaxHead: str(row.local_tax_head),
    sgstAct: row.sgst_act ? str(row.sgst_act) : null,
    historicalVatLaw: row.historical_vat_law ? str(row.historical_vat_law) : null,
    documents: num(row.documents),
    rates: num(row.rates),
    monitoringEnabled: row.monitoring_enabled === true || row.monitoring_enabled === 't',
  }))

  const differences: { dimension: string; detail: string }[] = []
  const heads = new Set(comparison.map((item) => item.localTaxHead))
  if (heads.size > 1) differences.push({ dimension: 'Local tax head', detail: `Jurisdictions differ: ${[...heads].join(', ')}. Union Territories without a legislature levy UTGST rather than SGST.` })

  const withVat = comparison.filter((item) => item.historicalVatLaw)
  if (withVat.length > 0 && withVat.length < comparison.length) {
    differences.push({ dimension: 'Historical VAT law', detail: `${withVat.length} of ${comparison.length} jurisdictions have a registered pre-GST VAT law. Legacy proceedings under those laws continue independently of GST.` })
  }

  const withRates = comparison.filter((item) => item.rates > 0)
  if (withRates.length > 0 && withRates.length < comparison.length) {
    differences.push({ dimension: 'State rate schedule', detail: `${comparison.length - withRates.length} jurisdiction${comparison.length - withRates.length === 1 ? '' : 's'} have no state-specific rate rows. The central schedule applies until a state notification is indexed.` })
  }

  const withDocuments = comparison.filter((item) => item.documents > 0)
  if (withDocuments.length < comparison.length) {
    differences.push({ dimension: 'Indexed legal documents', detail: `${comparison.length - withDocuments.length} jurisdiction${comparison.length - withDocuments.length === 1 ? '' : 's'} have no indexed documents, so their state position cannot be established from this module.` })
  }

  const warnings: string[] = []
  if (comparison.length === 0) warnings.push('No jurisdictions are registered. Run the reference data seed before comparing states.')
  warnings.push('GST rates are uniform across India because the Council recommends one rate schedule. What differs between states is the SGST Act, the state rules, state-specific notifications, the local procedure and the High Court that has jurisdiction.')

  return { rows: comparison, differences, warnings }
}

// ------------------------------------------------------------ historical timeline

/** The pre-GST to GST transition timeline, with the live record counts. */
export async function computeHistoricalTimeline(input: { ownerUserId: string }): Promise<{
  events: { period: string; framework: string; coverage: string }[]
  families: { family: string; label: string; scope: string; period: string; documents: number }[]
  warnings: string[]
}> {
  const rows = await query(
    sql`select statutory_family, count(*)::int as total from gst.legal_documents
        where owner_user_id = ${input.ownerUserId} group by statutory_family`,
  )
  const counts = new Map<string, number>()
  for (const row of rows as { statutory_family?: string; total?: number }[]) counts.set(str(row.statutory_family), num(row.total))

  // The timeline is a fixed statutory narrative in declaration order; the live
  // document counts hang off the families below, not off these eras.
  const events = HISTORICAL_TIMELINE.map((event) => ({
    period: event.period,
    framework: event.framework,
    coverage: event.coverage,
  }))

  const families = HISTORICAL_LAW_FAMILIES.map((family) => ({
    family: family.family,
    label: family.label,
    scope: family.scope,
    period: family.period,
    documents: counts.get(family.family) ?? 0,
  }))

  const warnings: string[] = [
    'Historical law is retained for transition credit, legacy proceedings and the interpretation of repealed provisions. It is never presented as current law.',
    'Section 173 repeals the enumerated pre-GST enactments with effect from the appointed day, and Section 174 saves pending proceedings, investigations and liabilities under the repealed laws.',
  ]
  const withoutDocuments = families.filter((family) => family.documents === 0)
  if (withoutDocuments.length > 0) warnings.push(`${withoutDocuments.length} historical famil${withoutDocuments.length === 1 ? 'y has' : 'ies have'} no indexed documents: ${withoutDocuments.slice(0, 5).map((family) => family.label).join(', ')}${withoutDocuments.length > 5 ? '…' : ''}.`)

  return { events, families, warnings }
}

// ------------------------------------------------------------------ MCP catalogue

/** The MCP tool catalogue with its declared side effects and guard status. */
export async function computeMcpCatalogue(input: { ownerUserId: string }): Promise<{
  tools: { name: string; purpose: string; sideEffect: string; guarded: boolean; invocations: number; lastInvoked: string | null; status: string }[]
  totals: { tools: number; guarded: number; readOnly: number; invocations: number; failed: number }
  dualControl: boolean
  warnings: string[]
}> {
  const config = await loadEngineConfig(input.ownerUserId)
  const dualControl = Boolean(config.mcpGuardedDualControl)

  const rows = await query(
    sql`select tool_name, count(*)::int as total, max(invoked_at) as last_invoked,
               count(*) filter (where result_status = 'FAILED')::int as failed
        from gst.mcp_tool_invocations where owner_user_id = ${input.ownerUserId}
        group by tool_name`,
  )
  const byTool = new Map<string, { total: number; last: string | null; failed: number }>()
  for (const row of rows as { tool_name?: string; total?: number; last_invoked?: string; failed?: number }[]) {
    byTool.set(str(row.tool_name), { total: num(row.total), last: date(row.last_invoked), failed: num(row.failed) })
  }

  const tools = MCP_TOOLS.map((tool) => {
    const usage = byTool.get(tool.name)
    return {
      name: tool.name,
      purpose: tool.purpose,
      sideEffect: tool.sideEffect,
      guarded: tool.guarded,
      invocations: usage?.total ?? 0,
      lastInvoked: usage?.last ?? null,
      status: tool.guarded ? (dualControl ? 'GUARDED_DUAL_CONTROL' : 'GUARDED') : usage ? 'ACTIVE' : 'AVAILABLE',
    }
  })

  const totals = {
    tools: tools.length,
    guarded: tools.filter((tool) => tool.guarded).length,
    readOnly: tools.filter((tool) => tool.sideEffect === 'Read').length,
    invocations: tools.reduce((sum, tool) => sum + tool.invocations, 0),
    failed: [...byTool.values()].reduce((sum, usage) => sum + usage.failed, 0),
  }

  const warnings: string[] = [
    'The guarded tools — publish legal content, file a return, pay tax and post a voucher — are never exposed to a model as unrestricted tools. Each requires an explicit human authorisation recorded in the invocation log.',
    'No MCP server is connected in this deployment. The catalogue declares the contract each tool would expose; invocation counts stay at zero until a server is registered.',
  ]
  if (dualControl) warnings.push('Dual control is enabled: a guarded invocation needs two distinct authorised users — one to initiate and one to approve.')

  return { tools, totals, dualControl, warnings }
}

// ---------------------------------------------------------------- knowledge graph

/** Traverses the knowledge graph from a seed entity, as `gst.get_graph_context` would. */
export async function computeKnowledgeGraph(input: {
  ownerUserId: string
  entityKey?: string
  depth?: number
}): Promise<{
  seed: { id: string; type: string; key: string; label: string } | null
  nodes: { id: string; type: string; key: string; label: string; jurisdiction: string | null }[]
  edges: { from: string; to: string; relation: string; weight: number; evidence: string | null }[]
  totals: { nodes: number; edges: number; byType: Record<string, number>; byRelation: Record<string, number> }
  warnings: string[]
}> {
  const depth = Math.min(Math.max(input.depth ?? 2, 1), 4)
  const warnings: string[] = []

  let seedRow: Rows[number] | null = null
  if (input.entityKey) {
    const rows = await query(
      sql`select id, entity_type, entity_key, label, jurisdiction_code from gst.knowledge_entities
          where owner_user_id = ${input.ownerUserId} and (entity_key = ${input.entityKey} or label ilike ${`%${input.entityKey}%`})
          limit 1`,
    )
    seedRow = rows[0] ?? null
    if (!seedRow) warnings.push(`No knowledge entity matches "${input.entityKey}". The whole graph is returned instead.`)
  }

  const visited = new Set<string>()
  const nodes: { id: string; type: string; key: string; label: string; jurisdiction: string | null }[] = []
  const edges: { from: string; to: string; relation: string; weight: number; evidence: string | null }[] = []

  async function expand(entityId: string, level: number) {
    if (level > depth || visited.has(entityId)) return
    visited.add(entityId)

    const nodeRows = await query(
      sql`select id, entity_type, entity_key, label, jurisdiction_code from gst.knowledge_entities
          where owner_user_id = ${input.ownerUserId} and id = ${entityId} limit 1`,
    )
    for (const row of nodeRows) {
      nodes.push({ id: str(row.id), type: str(row.entity_type), key: str(row.entity_key), label: str(row.label), jurisdiction: row.jurisdiction_code ? str(row.jurisdiction_code) : null })
    }

    const edgeRows = await query(
      sql`select from_entity_id, to_entity_id, relation_type, weight, evidence from gst.knowledge_edges
          where owner_user_id = ${input.ownerUserId} and (from_entity_id = ${entityId} or to_entity_id = ${entityId})
          limit 200`,
    )
    for (const row of edgeRows) {
      const from = str(row.from_entity_id)
      const to = str(row.to_entity_id)
      if (!edges.some((edge) => edge.from === from && edge.to === to && edge.relation === str(row.relation_type))) {
        edges.push({ from, to, relation: str(row.relation_type), weight: num(row.weight, 1), evidence: row.evidence ? str(row.evidence) : null })
      }
      await expand(from === entityId ? to : from, level + 1)
    }
  }

  if (seedRow) {
    await expand(str(seedRow.id), 1)
  } else {
    const roots = await query(
      sql`select id from gst.knowledge_entities where owner_user_id = ${input.ownerUserId} and entity_type = 'ACT' limit 5`,
    )
    for (const row of roots) await expand(str(row.id), 1)
    if (roots.length === 0) {
      const any = await query(sql`select id from gst.knowledge_entities where owner_user_id = ${input.ownerUserId} limit 20`)
      for (const row of any) await expand(str(row.id), 1)
    }
  }

  const byType: Record<string, number> = {}
  for (const node of nodes) byType[node.type] = (byType[node.type] ?? 0) + 1
  const byRelation: Record<string, number> = {}
  for (const edge of edges) byRelation[edge.relation] = (byRelation[edge.relation] ?? 0) + 1

  if (nodes.length === 0) warnings.push('The knowledge graph is empty. Run the reference data seed to populate the Act, section and remedy entities.')
  if (nodes.length > 400) warnings.push(`The traversal returned ${nodes.length} nodes at depth ${depth}. Reduce the depth or seed from a specific entity for a readable graph.`)

  return {
    seed: seedRow ? { id: str(seedRow.id), type: str(seedRow.entity_type), key: str(seedRow.entity_key), label: str(seedRow.label) } : null,
    nodes, edges,
    totals: { nodes: nodes.length, edges: edges.length, byType, byRelation },
    warnings,
  }
}

// ------------------------------------------------------------- update queue

/** The automatic legal update pipeline state, per the specification's state machine. */
export async function computeUpdateQueue(input: { ownerUserId: string }): Promise<{
  states: { state: string; count: number; description: string }[]
  sources: { code: string; name: string; authority: string; jurisdiction: string; type: string; cadence: string; reliability: string; termsReviewed: boolean; health: string; baseUrl: string | null }[]
  recent: { id: string; title: string; state: string; priority: string; eventType: string; discoveredAt: string | null; jurisdiction: string | null }[]
  totals: { queued: number; reviewPending: number; published: number; rejected: number; sources: number; monitoringEnabled: number }
  warnings: string[]
}> {
  const [stateRows, sourceRows, recentRows, jurisdictionRows] = await Promise.all([
    query(sql`select state, count(*)::int as total from gst.update_queue where owner_user_id = ${input.ownerUserId} group by state`),
    query(sql`select source_code, name, authority, jurisdiction_code, source_type, monitoring_cadence, reliability, terms_reviewed, health, base_url
              from gst.legal_sources where owner_user_id = ${input.ownerUserId} order by reliability asc, name asc`),
    query(sql`select id, title, state, priority, event_type, detected_at, jurisdiction_code from gst.update_queue
              where owner_user_id = ${input.ownerUserId} order by detected_at desc nulls last limit 25`),
    query(sql`select count(*)::int as total from gst.jurisdictions where owner_user_id = ${input.ownerUserId} and monitoring_enabled = true`),
  ])

  const counts = new Map<string, number>()
  for (const row of stateRows as { state?: string; total?: number }[]) counts.set(str(row.state), num(row.total))

  const stateDescriptions: Record<string, string> = {
    DISCOVERED: 'A change was detected at a monitored source and has not yet been validated.',
    QUARANTINED: 'Held pending validation because the source or the content could not be trusted automatically.',
    SOURCE_VERIFIED: 'The content has been confirmed against the official source.',
    PARSED: 'The document has been parsed into structured provisions.',
    CLASSIFIED: 'The statutory family, authority level and legal effect have been assigned.',
    DIFF_READY: 'A version diff against the superseded text has been produced.',
    IMPACT_ANALYSIS: 'The provisions, rates and companies the change affects have been identified.',
    REVIEW_PENDING: 'Awaiting approval by a verified expert before publication.',
    APPROVED: 'Approved by a verified expert.',
    PUBLISHED: 'Published to the authoritative RAG index and available to the research agents.',
    DUPLICATE: 'Matched an update already in the pipeline.',
    REJECTED: 'Rejected on review, with the reason recorded.',
    PARSER_FAILED: 'The parser could not produce structured provisions; manual ingestion is required.',
    SOURCE_UNAVAILABLE: 'The official source could not be reached.',
    WITHDRAWN: 'The instrument was withdrawn by the issuing authority.',
  }

  const states = (['DISCOVERED', 'QUARANTINED', 'SOURCE_VERIFIED', 'PARSED', 'CLASSIFIED', 'DIFF_READY', 'IMPACT_ANALYSIS', 'REVIEW_PENDING', 'APPROVED', 'PUBLISHED', 'DUPLICATE', 'REJECTED', 'PARSER_FAILED', 'SOURCE_UNAVAILABLE', 'WITHDRAWN'] as const)
    .map((state) => ({ state, count: counts.get(state) ?? 0, description: stateDescriptions[state] ?? '' }))

  const sources = sourceRows.map((row) => ({
    code: str(row.source_code), name: str(row.name), authority: str(row.authority),
    jurisdiction: str(row.jurisdiction_code), type: str(row.source_type), cadence: str(row.monitoring_cadence),
    reliability: str(row.reliability), termsReviewed: row.terms_reviewed === true || row.terms_reviewed === 't',
    health: str(row.health, 'UNKNOWN'), baseUrl: row.base_url ? str(row.base_url) : null,
  }))

  const recent = recentRows.map((row) => ({
    id: str(row.id), title: str(row.title), state: str(row.state), priority: str(row.priority),
    eventType: str(row.event_type), discoveredAt: date(row.detected_at),
    jurisdiction: row.jurisdiction_code ? str(row.jurisdiction_code) : null,
  }))

  const monitoringEnabled = num(jurisdictionRows[0]?.total)
  const totals = {
    queued: states.filter((state) => ['DISCOVERED', 'QUARANTINED', 'SOURCE_VERIFIED', 'PARSED', 'CLASSIFIED', 'DIFF_READY', 'IMPACT_ANALYSIS'].includes(state.state)).reduce((sum, state) => sum + state.count, 0),
    reviewPending: counts.get('REVIEW_PENDING') ?? 0,
    published: counts.get('PUBLISHED') ?? 0,
    rejected: states.filter((state) => ['REJECTED', 'DUPLICATE', 'WITHDRAWN', 'PARSER_FAILED'].includes(state.state)).reduce((sum, state) => sum + state.count, 0),
    sources: sources.length,
    monitoringEnabled,
  }

  const warnings: string[] = []
  if (monitoringEnabled === 0) warnings.push(`No jurisdiction has monitoring enabled, so the pipeline discovers nothing automatically. ${sources.length} official source${sources.length === 1 ? '' : 's'} are registered and ready to be enabled once their robots.txt and terms of use have been reviewed.`)
  if (sources.every((source) => !source.termsReviewed)) warnings.push('No source has a recorded terms-of-use review. Automatic retrieval must not begin before that review is completed and recorded per source.')
  if (totals.queued + totals.reviewPending + totals.published === 0) warnings.push('The update queue is empty. Legal changes are therefore not being detected automatically; the library reflects only what has been ingested manually.')

  return { states, sources, recent, totals, warnings }
}

// ------------------------------------------------------------- expert panel

/** Certification dashboard: what is awaiting which expert, and what is blocked. */
export async function computeCertificationDashboard(input: { ownerUserId: string }): Promise<{
  experts: { id: string; name: string; category: string; verificationStatus: string; specialisations: string[]; assigned: number; approved: number; returned: number }[]
  reviews: { id: string; reviewType: string; title: string; status: string; priority: string; requestedAt: string | null; dueAt: string | null; expert: string | null; subject: string | null }[]
  totals: { pending: number; inReview: number; approved: number; returned: number; rejected: number; escalated: number; verifiedExperts: number; blockedPublications: number }
  byType: { reviewType: string; pending: number; approved: number }[]
  warnings: string[]
}> {
  const config = await loadEngineConfig(input.ownerUserId)
  // A review case carries the workflow state; the expert's decision is a
  // separate row written when they actually rule on it.
  const [expertRows, reviewRows, decisionRows] = await Promise.all([
    query(sql`select id, display_name, category, verification_status, specialisations from gst.expert_profiles
              where owner_user_id = ${input.ownerUserId} order by verification_status asc, display_name asc`),
    query(sql`select c.id, c.review_type, c.title, c.status, c.priority, c.requested_at, c.due_at,
                     c.subject_table, c.subject_id, c.assigned_expert_id, e.display_name as expert_name
              from gst.review_cases c
              left join gst.expert_profiles e on e.id = c.assigned_expert_id
              where c.owner_user_id = ${input.ownerUserId}
              order by c.requested_at desc limit 100`),
    query(sql`select expert_id, decision, count(*)::int as total from gst.expert_reviews
              where owner_user_id = ${input.ownerUserId} group by expert_id, decision`),
  ])

  const reviews = reviewRows.map((row) => ({
    id: str(row.id), reviewType: str(row.review_type), title: str(row.title),
    status: str(row.status), priority: str(row.priority),
    requestedAt: date(row.requested_at), dueAt: date(row.due_at),
    expert: row.expert_name ? str(row.expert_name) : null,
    subject: row.subject_table ? `${str(row.subject_table)}${row.subject_id ? ` · ${str(row.subject_id).slice(0, 8)}` : ''}` : null,
  }))

  const decisionsByExpert = new Map<string, { approved: number; returned: number }>()
  for (const row of decisionRows as { expert_id?: string; decision?: string; total?: number }[]) {
    const id = str(row.expert_id)
    const entry = decisionsByExpert.get(id) ?? { approved: 0, returned: 0 }
    const decision = str(row.decision)
    if (decision === 'APPROVE' || decision === 'APPROVE_WITH_COMMENTS') entry.approved += num(row.total)
    if (decision === 'RETURN_FOR_REVISION' || decision === 'REJECT') entry.returned += num(row.total)
    decisionsByExpert.set(id, entry)
  }

  const experts = expertRows.map((row) => {
    const id = str(row.id)
    const decisions = decisionsByExpert.get(id) ?? { approved: 0, returned: 0 }
    return {
      id,
      name: str(row.display_name),
      category: str(row.category),
      verificationStatus: str(row.verification_status),
      specialisations: Array.isArray(row.specialisations) ? (row.specialisations as string[]) : [],
      assigned: reviewRows.filter((review) => str(review.assigned_expert_id ?? '') === id).length,
      approved: decisions.approved,
      returned: decisions.returned,
    }
  })

  const countBy = (statuses: string[]) => reviews.filter((review) => statuses.includes(review.status)).length
  const totals = {
    pending: countBy(['PENDING', 'ASSIGNED']),
    inReview: countBy(['IN_REVIEW']),
    approved: countBy(['APPROVED']),
    returned: countBy(['RETURNED']),
    rejected: countBy(['REJECTED']),
    escalated: countBy(['ESCALATED']),
    verifiedExperts: experts.filter((expert) => expert.verificationStatus === 'VERIFIED').length,
    blockedPublications: countBy(['PENDING', 'ASSIGNED', 'IN_REVIEW', 'RETURNED', 'ESCALATED']),
  }

  const types = [...new Set(reviews.map((review) => review.reviewType))]
  const byType = types.map((reviewType) => ({
    reviewType,
    pending: reviews.filter((review) => review.reviewType === reviewType && ['PENDING', 'ASSIGNED', 'IN_REVIEW'].includes(review.status)).length,
    approved: reviews.filter((review) => review.reviewType === reviewType && review.status === 'APPROVED').length,
  })).sort((a, b) => b.pending - a.pending)

  const warnings: string[] = []
  if (Boolean(config.requireExpertApproval) && totals.verifiedExperts === 0) {
    warnings.push('Engine configuration requires expert approval before advice is published, but no verified expert is registered. Every draft is therefore blocked. Register and verify an expert profile to unblock publication.')
  }
  if (totals.blockedPublications > 0) warnings.push(`${totals.blockedPublications} item${totals.blockedPublications === 1 ? '' : 's'} cannot be published until review completes.`)
  if (experts.some((expert) => expert.verificationStatus === 'SUSPENDED')) warnings.push('A suspended expert profile exists. Reviews assigned to a suspended expert must be reassigned.')
  if (experts.length > 0 && totals.verifiedExperts < experts.length) warnings.push(`${experts.length - totals.verifiedExperts} expert profile${experts.length - totals.verifiedExperts === 1 ? '' : 's'} are not yet verified and cannot approve a review.`)

  return { experts, reviews, totals, byType, warnings }
}

// ------------------------------------------------------------- multi-agent reasoning

/**
 * Multi-agent reasoning surface.
 *
 * The twelve agents are declared with the dimensions each owns. The engine does
 * not simulate their conclusions: it reports which agents would be engaged for
 * the issue, what each would examine, and where their conclusions could diverge.
 * Fabricating agent output would be exactly the kind of invented analysis the
 * specification forbids.
 */
export async function computeMultiAgentReasoning(input: {
  ownerUserId: string
  companyId: string | null
  issue?: string
}): Promise<{
  issue: string
  agents: { key: string; name: string; focus: string; dimensions: string[]; engaged: boolean; reason: string; evidenceAvailable: number }[]
  orchestrator: { consolidates: string; disagreementPolicy: string }
  maturity: { level: string; label: string; description: string; reached: boolean }[]
  warnings: string[]
}> {
  const issue = (input.issue ?? '').trim()
  const normalised = issue.toLowerCase()
  const companyFilter = input.companyId ? sql` and company_id = ${input.companyId}` : sql``
  const hasCompany = Boolean(input.companyId)

  // One statement per agent: the evidence each agent would reason over. The
  // reconciliation lines carry their company on the parent run, so that agent
  // needs a join rather than a plain filter.
  const runScoped = hasCompany ? sql` and r.company_id = ${input.companyId}` : sql``
  const evidenceTargets: Record<string, SQL> = {
    legal_research: sql`select count(*)::int as total from gst.legal_provisions where owner_user_id = ${input.ownerUserId}`,
    historical_law: sql`select count(*)::int as total from gst.legal_documents where owner_user_id = ${input.ownerUserId}`,
    rate_classification: sql`select count(*)::int as total from gst.tax_rates where owner_user_id = ${input.ownerUserId}`,
    itc: sql`select count(*)::int as total from gst.itc_analyses where owner_user_id = ${input.ownerUserId}${hasCompany ? companyFilter : sql``}`,
    return: sql`select count(*)::int as total from gst.returns_filed where owner_user_id = ${input.ownerUserId}${hasCompany ? companyFilter : sql``}`,
    accounting_reconciliation: sql`select count(*)::int as total from gst.reconciliation_items i join gst.reconciliation_runs r on r.id = i.run_id where i.owner_user_id = ${input.ownerUserId}${runScoped}`,
    notice_litigation: sql`select count(*)::int as total from gst.notices where owner_user_id = ${input.ownerUserId}${hasCompany ? companyFilter : sql``}`,
    state_law: sql`select count(*)::int as total from gst.jurisdictions where owner_user_id = ${input.ownerUserId}`,
    case_law: sql`select count(*)::int as total from gst.case_law where owner_user_id = ${input.ownerUserId}`,
    risk_fraud: sql`select count(*)::int as total from gst.audit_findings where owner_user_id = ${input.ownerUserId}`,
    auditor_validation: sql`select count(*)::int as total from gst.expert_reviews where owner_user_id = ${input.ownerUserId}`,
    orchestrator: sql`select count(*)::int as total from gst.research_runs where owner_user_id = ${input.ownerUserId}${hasCompany ? companyFilter : sql``}`,
  }

  const evidence: Record<string, number> = {}
  for (const [key, statement] of Object.entries(evidenceTargets)) {
    const rows = await query(statement)
    evidence[key] = num(rows[0]?.total)
  }

  const keywords: Record<string, string[]> = {
    legal_research: ['section', 'act', 'rule', 'notification', 'provision', 'law', 'circular'],
    historical_law: ['pre-gst', 'vat', 'excise', 'service tax', 'cenvat', 'transition', 'repeal', 'legacy', 'tran-1'],
    rate_classification: ['rate', 'hsn', 'sac', 'classification', 'cess', 'exemption', 'nil'],
    itc: ['itc', 'input tax credit', 'credit', 'reversal', 'blocked', '17(5)', '2b'],
    return: ['return', 'gstr', '3b', 'gstr-1', 'filing', 'due date', 'late fee'],
    accounting_reconciliation: ['reconcil', 'tally', 'ledger', 'books', 'purchase register', 'mismatch'],
    notice_litigation: ['notice', 'demand', 'show cause', 'appeal', 'adjudicat', 'penalty', 'limitation', 'pre-deposit', 'tribunal'],
    state_law: ['state', 'sgst', 'utgst', 'jurisdiction', 'karnataka', 'maharashtra', 'local'],
    case_law: ['judgment', 'precedent', 'supreme court', 'high court', 'tribunal', 'case law', 'ruling'],
    risk_fraud: ['risk', 'fraud', 'anomaly', 'fake', 'exposure', 'scenario'],
    auditor_validation: ['audit', 'evidence', 'verification', 'review', 'certif'],
  }

  const agents = GST_AGENTS.map((agent) => {
    const matched = agent.key === 'orchestrator'
      ? Boolean(issue)
      : (keywords[agent.key] ?? []).some((word) => normalised.includes(word))
    const available = evidence[agent.key] ?? 0
    const engaged = issue ? matched : available > 0
    const reason = !issue
      ? available > 0 ? `Engaged because ${available} relevant record${available === 1 ? '' : 's'} exist in scope.` : 'Not engaged — no relevant records in scope and no issue supplied.'
      : matched ? `Engaged because the issue matches this agent's focus: ${agent.focus}.` : 'Not engaged — the issue does not fall within this agent\'s dimensions.'
    return { key: agent.key, name: agent.name, focus: agent.focus, dimensions: [...agent.dimensions], engaged, reason, evidenceAvailable: available }
  })

  const config = await loadEngineConfig(input.ownerUserId)
  const warnings: string[] = []
  if (!issue) warnings.push('No issue was supplied, so engagement is inferred from the records in scope. State the issue for a targeted agent panel.')
  const engagedCount = agents.filter((agent) => agent.engaged).length
  if (engagedCount === 0) warnings.push('No agent is engaged. Supply an issue or add records in scope before running multi-agent reasoning.')
  if (engagedCount >= 75 / 12 * 10) warnings.push('A broad issue engages most of the panel. Narrow it for a sharper analysis.')
  warnings.push('Agent conclusions are not simulated here. Each agent runs against the live records and the ingested legal text; where the text has not been ingested the agent reports an evidence gap rather than a conclusion.')

  const evaluatedGroups = new Set(agents.filter((agent) => agent.engaged).flatMap((agent) => agent.dimensions)).size
  const maturity = MATURITY_LEVELS.map((level) => ({
    level: level.level, label: level.label, description: level.description,
    reached: level.level === '1D' ? evidence.legal_research! > 0
      : level.level === '10D' ? evaluatedGroups >= 10
      : level.level === '25D' ? evaluatedGroups >= 25
      : level.level === '50D' ? evaluatedGroups >= 40
      : level.level === '75D' ? engagedCount >= 6
      : level.level === '100D' ? engagedCount >= 10 && evidence.auditor_validation! > 0
      : false,
  }))

  return {
    issue: issue || 'No issue supplied — engagement inferred from the records in scope.',
    agents,
    orchestrator: {
      consolidates: 'The Chief GST Intelligence Orchestrator collects each agent\'s conclusion with its citations and confidence, and produces one answer with the disagreements visible.',
      disagreementPolicy: Boolean(config.surfaceAgentDisagreement)
        ? 'Disagreement is surfaced, not averaged. Where two agents reach different conclusions the answer presents both with their authorities and flags the issue for expert resolution.'
        : 'Disagreement surfacing is disabled in the engine configuration. Enable it: an averaged conclusion hides the conflict a professional needs to see.',
    },
    maturity,
    warnings,
  }
}

// ------------------------------------------------------------- engine health

/** Engine health across the surfaces that must be operational for the module to be trusted. */
export async function computeEngineHealth(input: { ownerUserId: string }): Promise<{
  checks: { key: string; label: string; status: 'HEALTHY' | 'DEGRADED' | 'UNAVAILABLE'; detail: string; action: string }[]
  overall: 'HEALTHY' | 'DEGRADED' | 'UNAVAILABLE'
  score: number
  warnings: string[]
}> {
  const config = await loadEngineConfig(input.ownerUserId)
  const [documents, provisions, pendingText, rates, verifiedRates, jurisdictions, monitoring, experts, sources] = await Promise.all([
    query(sql`select count(*)::int as total from gst.legal_documents where owner_user_id = ${input.ownerUserId}`),
    query(sql`select count(*)::int as total from gst.legal_provisions where owner_user_id = ${input.ownerUserId}`),
    query(sql`select count(*)::int as total from gst.legal_provisions where owner_user_id = ${input.ownerUserId} and source_text_status = 'PENDING_INGESTION'`),
    query(sql`select count(*)::int as total from gst.tax_rates where owner_user_id = ${input.ownerUserId}`),
    query(sql`select count(*)::int as total from gst.tax_rates where owner_user_id = ${input.ownerUserId} and verification_status in ('SOURCE_VERIFIED','LEGAL_REVIEWED')`),
    query(sql`select count(*)::int as total from gst.jurisdictions where owner_user_id = ${input.ownerUserId}`),
    query(sql`select count(*)::int as total from gst.jurisdictions where owner_user_id = ${input.ownerUserId} and monitoring_enabled = true`),
    query(sql`select count(*)::int as total from gst.expert_profiles where owner_user_id = ${input.ownerUserId} and verification_status = 'VERIFIED'`),
    query(sql`select count(*)::int as total from gst.legal_sources where owner_user_id = ${input.ownerUserId}`),
  ])

  const total = (rows: Rows) => num(rows[0]?.total)
  const documentCount = total(documents)
  const provisionCount = total(provisions)
  const pendingTextCount = total(pendingText)
  const rateCount = total(rates)
  const verifiedRateCount = total(verifiedRates)
  const jurisdictionCount = total(jurisdictions)
  const monitoringCount = total(monitoring)
  const expertCount = total(experts)
  const sourceCount = total(sources)

  const checks: { key: string; label: string; status: 'HEALTHY' | 'DEGRADED' | 'UNAVAILABLE'; detail: string; action: string }[] = [
    {
      key: 'legal_library', label: 'Legal knowledge library',
      status: documentCount > 0 ? 'HEALTHY' : 'UNAVAILABLE',
      detail: `${documentCount} document${documentCount === 1 ? '' : 's'} and ${provisionCount} provision${provisionCount === 1 ? '' : 's'} indexed.`,
      action: documentCount > 0 ? 'None.' : 'Run the reference data seed to index the statutory families.',
    },
    {
      key: 'provision_text', label: 'Provision operative text',
      status: pendingTextCount === 0 && provisionCount > 0 ? 'HEALTHY' : pendingTextCount > 0 ? 'DEGRADED' : 'UNAVAILABLE',
      detail: provisionCount === 0 ? 'No provisions registered.' : `${pendingTextCount} of ${provisionCount} provision${pendingTextCount === 1 ? '' : 's'} have no ingested operative text.`,
      action: pendingTextCount > 0 ? 'Ingest the operative text from India Code or the CBIC portal. Until then the engine cites headings only and never quotes wording.' : 'None.',
    },
    {
      key: 'rate_schedule', label: 'Rate schedule',
      status: rateCount > 0 && verifiedRateCount === rateCount ? 'HEALTHY' : rateCount > 0 ? 'DEGRADED' : 'UNAVAILABLE',
      detail: `${verifiedRateCount} of ${rateCount} rate row${rateCount === 1 ? '' : 's'} verified against an official source.`,
      action: verifiedRateCount < rateCount ? 'Verify the unverified rate rows against the rate notification before relying on them.' : 'None.',
    },
    {
      key: 'jurisdiction_coverage', label: 'Jurisdiction coverage',
      status: jurisdictionCount >= JURISDICTIONS.length ? 'HEALTHY' : jurisdictionCount > 0 ? 'DEGRADED' : 'UNAVAILABLE',
      detail: `${jurisdictionCount} of ${JURISDICTIONS.length} statutory jurisdictions registered.`,
      action: jurisdictionCount < JURISDICTIONS.length ? 'Run the reference data seed to register the remaining jurisdictions.' : 'None.',
    },
    {
      key: 'source_monitoring', label: 'Automatic legal update monitoring',
      status: monitoringCount > 0 ? 'HEALTHY' : sourceCount > 0 ? 'DEGRADED' : 'UNAVAILABLE',
      detail: `${sourceCount} official source${sourceCount === 1 ? '' : 's'} registered; ${monitoringCount} jurisdiction${monitoringCount === 1 ? '' : 's'} with monitoring enabled.`,
      action: monitoringCount === 0 ? 'Review each portal\'s robots.txt and terms of use, record the review, then enable monitoring. Retrieval must not begin before that review.' : 'None.',
    },
    {
      key: 'expert_panel', label: 'Expert review panel',
      status: expertCount > 0 ? 'HEALTHY' : Boolean(config.requireExpertApproval) ? 'UNAVAILABLE' : 'DEGRADED',
      detail: `${expertCount} verified expert${expertCount === 1 ? '' : 's'}. Expert approval is ${Boolean(config.requireExpertApproval) ? 'required' : 'not required'} by configuration.`,
      action: expertCount === 0 && Boolean(config.requireExpertApproval) ? 'Register and verify an expert profile, or every draft stays blocked from publication.' : 'None.',
    },
    {
      key: 'calculation_engine', label: 'Calculation engine',
      status: 'HEALTHY',
      detail: `Rounding policy ${str(config.roundingPolicy).replaceAll('_', ' ').toLowerCase()}, ${num(config.amountDecimalPlaces)} decimal places, engine version ${str(config.engineVersion)}.`,
      action: 'None. Every calculation stores its input snapshot and can be reproduced.',
    },
    {
      key: 'mcp', label: 'MCP integration',
      status: 'DEGRADED',
      detail: `${MCP_TOOLS.length} tools declared, ${MCP_TOOLS.filter((tool) => tool.guarded).length} guarded. No MCP server is connected in this deployment.`,
      action: 'Register an MCP server to expose the catalogue. Guarded tools require dual control and an explicit human authorisation per invocation.',
    },
    {
      key: 'historical_separation', label: 'Historical / current law separation',
      status: Boolean(config.historicalLawShownAsCurrent) ? 'UNAVAILABLE' : 'HEALTHY',
      detail: Boolean(config.historicalLawShownAsCurrent) ? 'Configuration would present historical law as current law.' : 'Historical law is separated from current law and labelled with its period.',
      action: Boolean(config.historicalLawShownAsCurrent) ? 'Disable "historical law shown as current" in the engine configuration immediately.' : 'None.',
    },
    {
      key: 'audit_framework', label: '100-dimensional audit framework',
      status: 'HEALTHY',
      detail: `${DIMENSION_GROUPS.length} groups × ${DIMENSION_GROUPS[0]!.dimensions.length} dimensions = ${DIMENSION_GROUPS.reduce((sum, group) => sum + group.dimensions.length, 0)} dimensions registered.`,
      action: 'None. Dimensions without evidence report "Insufficient evidence" rather than "No issue".',
    },
  ]

  const weights: Record<string, number> = { HEALTHY: 1, DEGRADED: 0.5, UNAVAILABLE: 0 }
  const score = Math.round((checks.reduce((sum, check) => sum + (weights[check.status] ?? 0), 0) / checks.length) * 100)
  const overall = checks.some((check) => check.status === 'UNAVAILABLE') ? 'UNAVAILABLE'
    : checks.some((check) => check.status === 'DEGRADED') ? 'DEGRADED' : 'HEALTHY'

  const warnings = checks.filter((check) => check.status !== 'HEALTHY').map((check) => `${check.label}: ${check.detail} ${check.action}`)

  return { checks, overall, score, warnings }
}

// ------------------------------------------------------------- requirement traceability

/** The requirement traceability matrix, derived from the menus and the field dictionary. */
export async function computeRequirementTraceability(input: { ownerUserId: string }): Promise<{
  rows: { id: string; requirementId: string; mainMenu: string; submenu: string; heading: string; parameter: string | null; databaseTable: string | null; apiEndpoint: string | null; validationRule: string | null; aiIntegration: string | null; testCase: string | null; priority: string; status: string; reviewer: string | null; evidence: string | null }[]
  totals: { requirements: number; complete: number; inProgress: number; planned: number; critical: number; byMenu: Record<string, number> }
  warnings: string[]
}> {
  const rows = await query(
    sql`select id, requirement_id, main_menu, submenu, heading, parameter, database_table, api_endpoint,
               validation_rule, ai_integration, test_case, priority, status, reviewer, evidence
        from gst.requirement_traceability where owner_user_id = ${input.ownerUserId}
        order by main_menu asc, requirement_id asc limit 500`,
  )

  const mapped = rows.map((row) => ({
    id: str(row.id), requirementId: str(row.requirement_id), mainMenu: str(row.main_menu),
    submenu: str(row.submenu), heading: str(row.heading),
    parameter: row.parameter ? str(row.parameter) : null,
    databaseTable: row.database_table ? str(row.database_table) : null,
    apiEndpoint: row.api_endpoint ? str(row.api_endpoint) : null,
    validationRule: row.validation_rule ? str(row.validation_rule) : null,
    aiIntegration: row.ai_integration ? str(row.ai_integration) : null,
    testCase: row.test_case ? str(row.test_case) : null,
    priority: str(row.priority), status: str(row.status),
    reviewer: row.reviewer ? str(row.reviewer) : null,
    evidence: row.evidence ? str(row.evidence) : null,
  }))

  const byMenu: Record<string, number> = {}
  for (const row of mapped) byMenu[row.mainMenu] = (byMenu[row.mainMenu] ?? 0) + 1

  const totals = {
    requirements: mapped.length,
    complete: mapped.filter((row) => row.status === 'Complete').length,
    inProgress: mapped.filter((row) => row.status === 'In progress').length,
    planned: mapped.filter((row) => row.status === 'Planned').length,
    critical: mapped.filter((row) => row.priority === 'Critical').length,
    byMenu,
  }

  const warnings: string[] = []
  if (mapped.length === 0) warnings.push('The traceability matrix is empty. Run the reference data seed to derive it from the 15 menus and the field dictionary.')
  const withoutTable = mapped.filter((row) => !row.databaseTable)
  if (withoutTable.length > 0) warnings.push(`${withoutTable.length} requirement${withoutTable.length === 1 ? '' : 's'} have no database table recorded.`)
  const withoutTest = mapped.filter((row) => !row.testCase)
  if (withoutTest.length > 0) warnings.push(`${withoutTest.length} requirement${withoutTest.length === 1 ? '' : 's'} have no test case recorded.`)

  return { rows: mapped, totals, warnings }
}

// ------------------------------------------------------------- notice analysis

/**
 * Notice intelligence: classification, allegation extraction, limitation and exposure.
 *
 * The engine classifies from the notice type and the sections cited, computes the
 * limitation window and the financial exposure, and walks the twelve-step
 * workflow marking which steps the module can complete and which need a human.
 */
export async function analyseNotice(input: {
  ownerUserId: string
  companyId: string | null
  noticeId?: string
  noticeType?: string
  sectionsCited?: string[]
  taxAmount?: number
  penaltyAmount?: number
  interestAmount?: number
  noticeDate?: string
  relevantDate?: string
  fraud?: boolean
}): Promise<{
  noticeType: string
  classification: { provision: string; label: string; basis: string; severity: string }
  allegations: { section: string; label: string; provision: string }[]
  limitation: LimitationAnalysis[]
  exposure: { tax: number; penalty: number; interest: number; preDeposit: number; total: number; formula: string }
  workflow: { step: number; description: string; status: 'COMPLETE' | 'AVAILABLE' | 'REQUIRES_HUMAN'; detail: string }[]
  remedies: { problem: string; response: string; category: string; forum: string; provisions: string[] }[]
  provisionsApplied: string[]
  warnings: string[]
}> {
  const noticeType = (input.noticeType ?? 'SHOW_CAUSE').toUpperCase()
  const sectionsCited = input.sectionsCited ?? []
  const tax = num(input.taxAmount)
  const penalty = num(input.penaltyAmount)
  const interest = num(input.interestAmount)
  const noticeDate = input.noticeDate ?? today()
  const relevantDate = input.relevantDate ?? noticeDate
  const warnings: string[] = []

  const classification = classifyNotice(noticeType, sectionsCited, input.fraud)
  const allegations = sectionsCited.map((section) => ({
    section,
    label: allegationLabel(section),
    provision: `CGST Act, 2017 — ${section.startsWith('Section') ? section : `Section ${section}`}`,
  }))

  const ruleKey = noticeType === 'DEMAND_S74' || noticeType === 'DEMAND_S74A' || input.fraud ? 'S74_FRAUD_DEMAND'
    : noticeType === 'DEMAND_S73' ? 'S73_NORMAL_DEMAND'
    : noticeType === 'S54_REFUND' || noticeType === 'REFUND_DEFICIENCY' ? 'S54_REFUND_CLAIM'
    : noticeType === 'CANCELLATION_S29' ? 'S30_REVOCATION'
    : undefined

  const limitation = analyseLimitation({ ruleKey, triggerDate: relevantDate, fraud: input.fraud })
  const preDeposit = computePreDeposit({ forum: 'APPELLATE_AUTHORITY_S107', disputedTax: tax, disputedPenalty: penalty, disputedInterest: interest })

  const exposure = {
    tax, penalty, interest,
    preDeposit: preDeposit.required,
    total: Math.round((tax + penalty + interest) * 100) / 100,
    formula: `tax ${tax.toLocaleString('en-IN')} + penalty ${penalty.toLocaleString('en-IN')} + interest ${interest.toLocaleString('en-IN')}`,
  }

  const workflow = NOTICE_WORKFLOW.map((description, index) => noticeWorkflowStep(index + 1, description, input, warnings))

  const remedies = REMEDY_CATALOGUE.filter((remedy) => remedy.category === 'REPLY_TO_NOTICE' || remedy.category === 'APPEAL' || remedy.category === 'REVOCATION' || remedy.category === 'RECTIFICATION')
    .map((remedy) => ({ problem: remedy.problem, response: remedy.response, category: remedy.category, forum: remedy.forum, provisions: [...remedy.provisions] }))

  const provisionsApplied = [...new Set(['Section 75', classification.provision, ...sectionsCited.map((section) => section.startsWith('Section') ? section : `Section ${section}`)])]

  if (tax === 0 && penalty === 0) warnings.push('No disputed amount was supplied, so the exposure and the pre-deposit compute to zero. Enter the amounts stated in the notice.')
  const expired = limitation.filter((rule) => rule.status === 'EXPIRED')
  if (expired.length > 0) warnings.push(`${expired.length} limitation window${expired.length === 1 ? '' : 's'} have already closed on the relevant date supplied: ${expired.map((rule) => rule.provision).join(', ')}.`)
  const dueSoon = limitation.filter((rule) => rule.status === 'DUE_SOON')
  if (dueSoon.length > 0) warnings.push(`${dueSoon.length} window${dueSoon.length === 1 ? '' : 's'} close within 30 days: ${dueSoon.map((rule) => `${rule.provision} on ${rule.deadline}`).join(', ')}.`)
  warnings.push('Section 75(4) requires a personal hearing to be offered before any adverse order is passed. Section 75(5) requires the order to be a speaking order with reasons.')

  return { noticeType, classification, allegations, limitation, exposure, workflow, remedies, provisionsApplied, warnings }
}

function classifyNotice(noticeType: string, sectionsCited: string[], fraud?: boolean) {
  const cited = sectionsCited.map((section) => section.toLowerCase()).join(' ')
  switch (noticeType) {
    case 'SCRUTINY_S61':
      return { provision: 'Section 61', label: 'Scrutiny of returns', basis: 'The proper officer examines the return and may require an explanation. No demand arises at this stage unless the explanation is unsatisfactory.', severity: 'MEDIUM' }
    case 'DEMAND_S73':
      return { provision: 'Section 73', label: 'Determination of tax not paid — reasons other than fraud', basis: 'Three years from the relevant date. The notice must issue at least 90 days before the limitation expires.', severity: 'HIGH' }
    case 'DEMAND_S74':
      return { provision: 'Section 74', label: 'Determination of tax — fraud, wilful misstatement or suppression', basis: 'Five years from the relevant date. The extended period applies only where suppression is established, not merely alleged.', severity: 'CRITICAL' }
    case 'DEMAND_S74A':
      return { provision: 'Section 74A', label: 'Determination of tax under the amended framework', basis: 'Applies to the relevant periods under the amended framework. Confirm which periods the notice covers.', severity: 'CRITICAL' }
    case 'SUMMONS_S70':
      return { provision: 'Section 70', label: 'Summon to attend and give evidence', basis: 'A summon is not a demand. Attendance and production of the documents specified are required.', severity: 'MEDIUM' }
    case 'INSPECTION_S67':
      return { provision: 'Section 67', label: 'Inspection, search and seizure', basis: 'Inspection requires written authorisation by an officer of at least the rank of Joint Commissioner.', severity: 'HIGH' }
    case 'SEIZURE_S129':
      return { provision: 'Section 129', label: 'Detention, seizure and release of goods and conveyances', basis: 'Release is available on payment of the tax and penalty specified, or on furnishing the security the section allows.', severity: 'CRITICAL' }
    case 'PROVISIONAL_ATTACHMENT_S83':
      return { provision: 'Section 83', label: 'Provisional attachment of property', basis: 'Attachment requires the prior approval of the Commissioner and ceases to have effect after one year unless proceedings continue.', severity: 'CRITICAL' }
    case 'AUDIT_S65':
      return { provision: 'Section 65', label: 'Audit by the department', basis: 'The department may audit any registered person. Information is called for under Section 35 records.', severity: 'HIGH' }
    case 'SPECIAL_AUDIT_S66':
      return { provision: 'Section 66', label: 'Special audit by a chartered accountant nominated by the department', basis: 'Ordered where the value or complexity of the case warrants it. The nominated auditor reports to the department.', severity: 'HIGH' }
    case 'ASSESSMENT_S62':
      return { provision: 'Section 62', label: 'Assessment of an unregistered person', basis: 'Best judgement assessment where a taxable person is unregistered.', severity: 'HIGH' }
    case 'ASSESSMENT_S63':
      return { provision: 'Section 63', label: 'Assessment of a person who has not filed a return', basis: 'Best judgement assessment after a notice under Section 46.', severity: 'HIGH' }
    case 'REFUND_DEFICIENCY':
      return { provision: 'Section 54', label: 'Refund deficiency memo', basis: 'A deficiency memo is not a rejection. The application may be corrected and refiled, and the limitation runs from the original relevant date.', severity: 'MEDIUM' }
    case 'CANCELLATION_S29':
      return { provision: 'Section 29', label: 'Cancellation of registration', basis: 'Revocation under Section 30 is available within thirty days of the cancellation order, extendable by a further thirty days.', severity: 'CRITICAL' }
    case 'E_WAY_BILL_S129':
      return { provision: 'Section 129 read with Section 68', label: 'E-way bill contravention', basis: 'Penalty depends on whether the goods are taxable and whether the transporter or the owner pays.', severity: 'HIGH' }
    default:
      return { provision: cited.includes('74') ? 'Section 74' : cited.includes('73') ? 'Section 73' : 'Section 75', label: 'Show cause notice', basis: 'Classify the notice against its section before computing limitation. The sections cited are: ' + (sectionsCited.join(', ') || 'none supplied'), severity: fraud ? 'CRITICAL' : 'HIGH' }
  }
}

function allegationLabel(section: string): string {
  const normalised = section.replace(/^section\s*/i, '').trim()
  const labels: Record<string, string> = {
    '16': 'Wrongful availment of input tax credit',
    '16(2)': 'Input tax credit claimed without satisfying a Section 16(2) condition',
    '16(2)(aa)': 'Input tax credit claimed on an invoice not reflected in GSTR-2B',
    '16(4)': 'Input tax credit claimed beyond the statutory time limit',
    '17(5)': 'Input tax credit claimed within a blocked-credit category',
    '15': 'Understated value of supply',
    '9': 'Short payment of central tax',
    '5': 'Short payment of integrated tax',
    '31': 'Invoice not issued, or issued without the prescribed particulars',
    '35': 'Accounts and records not maintained as required',
    '37': 'Outward supplies not furnished in GSTR-1',
    '39': 'Return not furnished',
    '44': 'Annual return not furnished',
    '47': 'Late fee not paid with the return',
    '50': 'Interest not paid on delayed payment of tax',
    '54': 'Refund wrongly sanctioned or claimed',
    '68': 'Goods transported without a valid e-way bill',
    '73': 'Tax not paid or short paid for reasons other than fraud',
    '74': 'Tax not paid or short paid by fraud, wilful misstatement or suppression',
    '122': 'Penalty for the contraventions specified in that section',
    '125': 'General penalty for contraventions not separately provided for',
    '129': 'Detention and seizure of goods and conveyances',
    '130': 'Confiscation of goods and conveyances',
    '140': 'Transitional credit wrongly claimed',
  }
  return labels[normalised] ?? `Contravention of Section ${normalised}`
}

function noticeWorkflowStep(step: number, description: string, input: Record<string, unknown>, warnings: string[]): { step: number; description: string; status: 'COMPLETE' | 'AVAILABLE' | 'REQUIRES_HUMAN'; detail: string } {
  switch (step) {
    case 1: return { step, description, status: 'REQUIRES_HUMAN', detail: 'Upload the notice PDF or scan through the notice register. The module stores the document; it does not fetch it.' }
    case 2: return { step, description, status: 'AVAILABLE', detail: 'OCR and classification run on the uploaded document. No document is attached to this analysis, so the step is available but not executed.' }
    case 3: return { step, description, status: input.noticeType ? 'COMPLETE' : 'AVAILABLE', detail: input.noticeType ? `Classified as ${String(input.noticeType)}.` : 'Supply the notice type, GSTIN, tax period, section and reference number.' }
    case 4: return { step, description, status: 'COMPLETE', detail: `Allegations extracted from the sections cited: ${Array.isArray(input.sectionsCited) && input.sectionsCited.length > 0 ? (input.sectionsCited as string[]).join(', ') : 'none supplied'}.` }
    case 5: return { step, description, status: 'AVAILABLE', detail: 'The applicable historical law is retrieved by the bitemporal query for the tax period. Confirm the period.' }
    case 6: return { step, description, status: 'AVAILABLE', detail: 'Notifications and precedents are searched from the indexed registers. Only ingested, source-verified text is cited.' }
    case 7: return { step, description, status: input.companyId ? 'AVAILABLE' : 'REQUIRES_HUMAN', detail: input.companyId ? 'Books, returns and evidence for the company in scope are matched against the allegations.' : 'Select a company before the notice can be matched against its books and returns.' }
    case 8: return { step, description, status: 'COMPLETE', detail: 'Legal grounds, defences and remedies are identified from the remedy catalogue and the limitation rules.' }
    case 9: return { step, description, status: 'COMPLETE', detail: 'Statutory deadlines and financial exposure are computed from the relevant date and the disputed amounts.' }
    case 10: return { step, description, status: 'REQUIRES_HUMAN', detail: 'A draft reply is generated only from the extracted allegations and the identified provisions, and is stored as a draft for review. It is never filed automatically.' }
    case 11: return { step, description, status: 'REQUIRES_HUMAN', detail: 'Approval by a verified auditor or tax advocate is recorded in the expert review register before the reply leaves the module.' }
    case 12: return { step, description, status: 'REQUIRES_HUMAN', detail: 'Filing is performed by an authorised person on the GST portal. The module never files on the portal; gst.file_return is a guarded tool requiring explicit human authorisation.' }
    default: return { step, description, status: 'AVAILABLE', detail: '' }
  }
}

// ------------------------------------------------------------- surface dispatch

export type GstSurface =
  | 'command' | 'engine-health' | 'authority-hierarchy' | 'jurisdiction-coverage'
  | 'state-comparison' | 'historical-timeline' | 'law-as-of' | 'return-calendar'
  | 'reconciliation' | 'itc' | 'notice' | 'remedy' | 'audit' | 'multi-agent'
  | 'mcp' | 'knowledge-graph' | 'update-queue' | 'certification' | 'traceability'

/** Dispatches an analytical surface request to its engine. */
export async function runSurface(surface: GstSurface, actor: EngineActor, params: URLSearchParams): Promise<unknown> {
  const ownerUserId = actor.userId
  const companyId = actor.companyId

  switch (surface) {
    case 'command':
      return computeCommandInsights(actor)
    case 'engine-health':
      return computeEngineHealth({ ownerUserId })
    case 'authority-hierarchy':
      return computeAuthorityHierarchy({ ownerUserId })
    case 'jurisdiction-coverage':
      return computeJurisdictionCoverage({ ownerUserId })
    case 'state-comparison': {
      const codes = params.getAll('jurisdictionCode')
      return computeStateComparison({ ownerUserId, jurisdictionCodes: codes.length > 0 ? codes : undefined })
    }
    case 'historical-timeline':
      return computeHistoricalTimeline({ ownerUserId })
    case 'law-as-of':
      return computeLawAsOf({
        ownerUserId,
        asOfDate: params.get('asOfDate') ?? today(),
        jurisdictionCode: params.get('jurisdictionCode') ?? undefined,
      })
    case 'return-calendar':
      return computeReturnCalendar({
        periods: Number(params.get('periods') ?? 6) || 6,
        filingFrequency: (params.get('frequency') as 'MONTHLY' | 'QUARTERLY') ?? 'MONTHLY',
        fromDate: params.get('fromDate') ?? undefined,
      })
    case 'reconciliation':
      return reconcileGstr2b({ ownerUserId, companyId, period: params.get('period') ?? undefined })
    case 'itc':
      return analyseItc({
        ownerUserId,
        invoiceValue: Number(params.get('invoiceValue') ?? 0) || 0,
        taxAmount: Number(params.get('taxAmount') ?? 0) || 0,
        invoiceDate: params.get('invoiceDate') ?? today(),
        claimPeriod: params.get('claimPeriod') ?? undefined,
        supplierGstin: params.get('supplierGstin') ?? undefined,
        paymentMadeToSupplier: params.get('paymentMade') === null ? undefined : params.get('paymentMade') === 'true',
        blockedCategories: params.getAll('blocked'),
      })
    case 'notice':
      return analyseNotice({
        ownerUserId, companyId,
        noticeType: params.get('noticeType') ?? undefined,
        sectionsCited: params.getAll('section'),
        taxAmount: Number(params.get('taxAmount') ?? 0) || 0,
        penaltyAmount: Number(params.get('penaltyAmount') ?? 0) || 0,
        interestAmount: Number(params.get('interestAmount') ?? 0) || 0,
        noticeDate: params.get('noticeDate') ?? undefined,
        relevantDate: params.get('relevantDate') ?? undefined,
        fraud: params.get('fraud') === 'true',
      })
    case 'remedy':
      return researchRemedy({
        ownerUserId, companyId,
        problem: params.get('problem') ?? '',
        disputedAmount: Number(params.get('disputedAmount') ?? 0) || 0,
        triggerDate: params.get('triggerDate') ?? undefined,
        fraud: params.get('fraud') === 'true',
      })
    case 'audit':
      return runAuditDimensions({ ownerUserId, companyId, profile: params.get('profile') ?? undefined })
    case 'multi-agent':
      return computeMultiAgentReasoning({ ownerUserId, companyId, issue: params.get('issue') ?? undefined })
    case 'mcp':
      return computeMcpCatalogue({ ownerUserId })
    case 'knowledge-graph':
      return computeKnowledgeGraph({
        ownerUserId,
        entityKey: params.get('entityKey') ?? undefined,
        depth: Number(params.get('depth') ?? 2) || 2,
      })
    case 'update-queue':
      return computeUpdateQueue({ ownerUserId })
    case 'certification':
      return computeCertificationDashboard({ ownerUserId })
    case 'traceability':
      return computeRequirementTraceability({ ownerUserId })
    default:
      throw new Error(`Unknown analytical surface: ${surface}`)
  }
}

export const GST_SURFACES: GstSurface[] = [
  'command', 'engine-health', 'authority-hierarchy', 'jurisdiction-coverage', 'state-comparison',
  'historical-timeline', 'law-as-of', 'return-calendar', 'reconciliation', 'itc', 'notice',
  'remedy', 'audit', 'multi-agent', 'mcp', 'knowledge-graph', 'update-queue', 'certification', 'traceability',
]

/** Exposed for the research route: the answer structure every AI response must carry. */
export const RESEARCH_STRUCTURE = {
  answerParts: [...RESEARCH_ANSWER_PARTS],
  agents: GST_AGENTS.map((agent) => ({ key: agent.key, name: agent.name, focus: agent.focus })),
  roundingPolicies: [...ROUNDING_POLICIES],
  supplyTypes: [...SUPPLY_TYPES],
  rateScheduleSize: RATE_SCHEDULE.length,
}
