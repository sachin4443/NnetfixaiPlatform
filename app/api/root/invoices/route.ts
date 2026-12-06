import { z } from 'zod'
import { masterPool, masterTransaction } from '@/lib/db/master'
import { withTenant } from '@/lib/db/tenant-context'
import { audit, json, requireRoot, zodMessage } from '@/lib/saas/root-api'

export const dynamic = 'force-dynamic'

async function handleGET(request: Request) {
  const gate = await requireRoot(request)
  if (!gate.ok) return gate.response
  const params = new URL(request.url).searchParams
  const organizationId = params.get('organizationId')
  const status = params.get('status')
  const { rows } = await masterPool.query(
    `SELECT i.id, i.invoice_number AS "invoiceNumber", o.name AS organization, o.org_number AS "orgNumber", i.organization_id AS "organizationId",
       p.name AS plan, i.billing_cycle AS "billingCycle", to_char(i.period_start, 'YYYY-MM-DD') AS "periodStart", to_char(i.period_end, 'YYYY-MM-DD') AS "periodEnd",
       i.amount::float, i.tax_percent::float AS "taxPercent", i.tax_amount::float AS "taxAmount", i.total::float, i.currency,
       CASE WHEN i.status = 'Pending' AND i.due_at < current_date THEN 'Overdue' ELSE i.status END AS status,
       to_char(i.issued_at, 'YYYY-MM-DD') AS "issuedAt", to_char(i.due_at, 'YYYY-MM-DD') AS "dueAt", i.paid_at AS "paidAt",
       COALESCE((SELECT sum(amount) FROM platform_payments pp WHERE pp.invoice_id = i.id AND pp.status = 'Confirmed'), 0)::float AS paid
     FROM platform_invoices i JOIN organizations o ON o.id = i.organization_id LEFT JOIN subscription_plans p ON p.id = i.plan_id
     WHERE ($1::uuid IS NULL OR i.organization_id = $1) AND ($2::text IS NULL OR i.status = $2)
     ORDER BY i.created_at DESC LIMIT 500`, [organizationId && /^[0-9a-f-]{36}$/i.test(organizationId) ? organizationId : null, status || null])
  return json({ rows })
}

const createSchema = z.object({
  organizationId: z.string().uuid(),
  periodStart: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  notes: z.string().trim().max(500).optional().default(''),
})

/** Subscription invoice for the organisation's current plan and billing cycle. */
async function handlePOST(request: Request) {
  const gate = await requireRoot(request)
  if (!gate.ok) return gate.response
  const parsed = createSchema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return json({ error: zodMessage(parsed.error) }, 400)
  const { rows: [org] } = await masterPool.query<{ name: string; planId: string; isFree: boolean; cycle: string; monthly: string; yearly: string; tax: string; currency: string; expiry: string | null }>(
    `SELECT o.name, o.plan_id AS "planId", p.is_free AS "isFree", o.billing_cycle AS cycle, p.price_monthly AS monthly, p.price_yearly AS yearly,
       p.tax_percent AS tax, p.currency, to_char(o.subscription_expiry, 'YYYY-MM-DD') AS expiry
     FROM organizations o JOIN subscription_plans p ON p.id = o.plan_id WHERE o.id = $1`, [parsed.data.organizationId])
  if (!org) return json({ error: 'Organisation or its plan not found.' }, 404)
  if (org.isFree || org.cycle === 'free') return json({ error: 'This organisation is on a free plan; there is nothing to invoice.' }, 409)
  // Next period: from the day after the current expiry, or from today.
  const start = parsed.data.periodStart ?? (() => {
    if (!org.expiry) return new Date().toISOString().slice(0, 10)
    const d = new Date(`${org.expiry}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + 1); return d.toISOString().slice(0, 10)
  })()
  const end = new Date(`${start}T00:00:00Z`)
  if (org.cycle === 'monthly') end.setUTCMonth(end.getUTCMonth() + 1); else end.setUTCFullYear(end.getUTCFullYear() + 1)
  end.setUTCDate(end.getUTCDate() - 1)
  const amount = Number(org.cycle === 'monthly' ? org.monthly : org.yearly)
  const taxPercent = Number(org.tax)
  const taxAmount = Math.round(amount * taxPercent) / 100
  const total = Math.round((amount + taxAmount) * 100) / 100
  const invoice = await masterTransaction(async (client) => {
    const { rows: [settings] } = await client.query<{ value: { invoicePrefix?: string; dueDays?: number } }>(`SELECT value FROM platform_settings WHERE key = 'billing'`)
    const prefix = settings?.value?.invoicePrefix || 'VC'
    const dueDays = Number(settings?.value?.dueDays ?? 15)
    const { rows: [{ n }] } = await client.query<{ n: string }>(`SELECT nextval('platform_invoice_seq') AS n`)
    const number = `${prefix}-${new Date().getUTCFullYear()}-${String(n).padStart(5, '0')}`
    const { rows: [row] } = await client.query(
      `INSERT INTO platform_invoices (invoice_number, organization_id, plan_id, billing_cycle, period_start, period_end, amount, tax_percent, tax_amount, total, currency, due_at, notes, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, current_date + $12::int, $13, $14) RETURNING id, invoice_number AS "invoiceNumber", total::float`,
      [number, parsed.data.organizationId, org.planId, org.cycle, start, end.toISOString().slice(0, 10), amount, taxPercent, taxAmount, total, org.currency, dueDays, parsed.data.notes || null, gate.root.email])
    return row
  })
  await audit(gate.root, 'invoice_created', parsed.data.organizationId, invoice.invoiceNumber, { total })
  return json(invoice, 201)
}

export const GET = withTenant(handleGET)
export const POST = withTenant(handlePOST)
