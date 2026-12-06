import { z } from 'zod'
import { masterPool, masterTransaction } from '@/lib/db/master'
import { withTenant } from '@/lib/db/tenant-context'
import { audit, json, requireRoot, zodMessage } from '@/lib/saas/root-api'

export const dynamic = 'force-dynamic'

type Params = { params: Promise<{ id: string }> }

async function handleGET(request: Request, { params }: Params) {
  const gate = await requireRoot(request)
  if (!gate.ok) return gate.response
  const { id } = await params
  if (!/^[0-9a-f-]{36}$/i.test(id)) return json({ error: 'Invoice not found.' }, 404)
  const { rows: [invoice] } = await masterPool.query(
    `SELECT i.*, i.amount::float, i.tax_amount::float AS tax_amount, i.total::float, o.name AS organization, o.gstin, o.address, o.city, o.state, o.pin_code, p.name AS plan
     FROM platform_invoices i JOIN organizations o ON o.id = i.organization_id LEFT JOIN subscription_plans p ON p.id = i.plan_id WHERE i.id = $1`, [id])
  if (!invoice) return json({ error: 'Invoice not found.' }, 404)
  const { rows: payments } = await masterPool.query('SELECT amount::float, method, reference, status, recorded_by AS "recordedBy", recorded_at AS "recordedAt" FROM platform_payments WHERE invoice_id = $1 ORDER BY recorded_at', [id])
  const { rows: [seller] } = await masterPool.query(`SELECT value FROM platform_settings WHERE key = 'billing'`)
  return json({ invoice, payments, seller: seller?.value ?? {} })
}

const paymentSchema = z.object({
  action: z.literal('payment'),
  amount: z.coerce.number().positive().max(1_000_000_000),
  method: z.enum(['Bank transfer', 'UPI', 'Cheque', 'Card', 'Cash', 'Other']),
  reference: z.string().trim().max(200).optional().default(''),
  status: z.enum(['Confirmed', 'Pending', 'Failed']),
})
const cancelSchema = z.object({ action: z.literal('cancel'), reason: z.string().trim().min(3).max(500) })

/**
 * Records a payment. Only a Confirmed payment counts; when confirmed payments
 * cover the total the invoice becomes Paid and the subscription is extended to
 * the end of the invoiced period. A Pending or Failed payment changes nothing.
 */
async function handlePOST(request: Request, { params }: Params) {
  const gate = await requireRoot(request)
  if (!gate.ok) return gate.response
  const { id } = await params
  if (!/^[0-9a-f-]{36}$/i.test(id)) return json({ error: 'Invoice not found.' }, 404)
  const body = await request.json().catch(() => null)
  const cancel = cancelSchema.safeParse(body)
  if (cancel.success) {
    const result = await masterPool.query(`UPDATE platform_invoices SET status = 'Cancelled', notes = concat_ws(' | ', notes, $2::text) WHERE id = $1 AND status <> 'Paid' RETURNING organization_id`, [id, `Cancelled: ${cancel.data.reason}`])
    if (!result.rowCount) return json({ error: 'A paid invoice cannot be cancelled.' }, 409)
    await audit(gate.root, 'invoice_cancelled', result.rows[0].organization_id, id, { reason: cancel.data.reason })
    return json({ status: 'Cancelled' })
  }
  const parsed = paymentSchema.safeParse(body)
  if (!parsed.success) return json({ error: zodMessage(parsed.error) }, 400)
  const outcome = await masterTransaction(async (client) => {
    const { rows: [invoice] } = await client.query<{ status: string; total: string; organizationId: string; periodEnd: string; number: string }>(
      `SELECT status, total, organization_id AS "organizationId", to_char(period_end, 'YYYY-MM-DD') AS "periodEnd", invoice_number AS number
       FROM platform_invoices WHERE id = $1 FOR UPDATE`, [id])
    if (!invoice) return { error: 'Invoice not found.', status: 404 }
    if (invoice.status === 'Cancelled' || invoice.status === 'Paid') return { error: `Invoice is ${invoice.status.toLowerCase()}.`, status: 409 }
    await client.query('INSERT INTO platform_payments (invoice_id, amount, method, reference, status, recorded_by) VALUES ($1, $2, $3, $4, $5, $6)',
      [id, parsed.data.amount, parsed.data.method, parsed.data.reference || null, parsed.data.status, gate.root.email])
    const { rows: [{ paid }] } = await client.query<{ paid: string }>(`SELECT COALESCE(sum(amount), 0) AS paid FROM platform_payments WHERE invoice_id = $1 AND status = 'Confirmed'`, [id])
    const fullyPaid = Number(paid) + 0.005 >= Number(invoice.total)
    if (fullyPaid) {
      await client.query(`UPDATE platform_invoices SET status = 'Paid', paid_at = now() WHERE id = $1`, [id])
      await client.query(`UPDATE organizations SET subscription_expiry = GREATEST(COALESCE(subscription_expiry, $2::date), $2::date), updated_at = now() WHERE id = $1`, [invoice.organizationId, invoice.periodEnd])
    }
    return { organizationId: invoice.organizationId, number: invoice.number, paid: Number(paid), fullyPaid }
  })
  if ('error' in outcome) return json({ error: outcome.error }, outcome.status)
  await audit(gate.root, 'payment_recorded', outcome.organizationId, outcome.number, { amount: parsed.data.amount, status: parsed.data.status, method: parsed.data.method, fullyPaid: outcome.fullyPaid })
  return json({ paid: outcome.paid, invoiceStatus: outcome.fullyPaid ? 'Paid' : 'Pending' }, 201)
}

export const GET = withTenant(handleGET)
export const POST = withTenant(handlePOST)
