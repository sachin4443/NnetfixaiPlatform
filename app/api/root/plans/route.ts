import { z } from 'zod'
import { masterPool } from '@/lib/db/master'
import { withTenant } from '@/lib/db/tenant-context'
import { audit, json, requireRoot, zodMessage } from '@/lib/saas/root-api'

export const dynamic = 'force-dynamic'

const limit = z.union([z.null(), z.coerce.number().int().min(1).max(1_000_000)])
const planSchema = z.object({
  code: z.string().trim().toLowerCase().regex(/^[a-z0-9][a-z0-9_-]{1,29}$/),
  name: z.string().trim().min(2).max(100),
  description: z.string().trim().max(500).optional().default(''),
  isFree: z.boolean(),
  priceMonthly: z.coerce.number().min(0).max(100_000_000),
  priceYearly: z.coerce.number().min(0).max(1_000_000_000),
  taxPercent: z.coerce.number().min(0).max(100).optional().default(18),
  trialDays: z.coerce.number().int().min(0).max(365).optional().default(0),
  maxCompanies: limit,
  maxUsers: limit,
  storageMb: limit,
  isActive: z.boolean().optional().default(true),
  sortOrder: z.coerce.number().int().min(0).max(1000).optional().default(10),
})

const SELECT = `SELECT p.id, p.code, p.name, p.description, p.is_free AS "isFree", p.price_monthly::float AS "priceMonthly", p.price_yearly::float AS "priceYearly",
  p.tax_percent::float AS "taxPercent", p.trial_days AS "trialDays", p.max_companies AS "maxCompanies", p.max_users AS "maxUsers", p.storage_mb AS "storageMb",
  p.is_active AS "isActive", p.sort_order AS "sortOrder", (SELECT count(*)::int FROM organizations o WHERE o.plan_id = p.id) AS organizations
  FROM subscription_plans p`

async function handleGET(request: Request) {
  const gate = await requireRoot(request)
  if (!gate.ok) return gate.response
  return json({ plans: (await masterPool.query(`${SELECT} ORDER BY p.sort_order, p.name`)).rows })
}

/** Create a plan, or update the plan with the same code. */
async function handlePUT(request: Request) {
  const gate = await requireRoot(request)
  if (!gate.ok) return gate.response
  const parsed = planSchema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return json({ error: zodMessage(parsed.error) }, 400)
  const p = parsed.data
  const priceMonthly = p.isFree ? 0 : p.priceMonthly
  const priceYearly = p.isFree ? 0 : p.priceYearly
  const { rows: [saved] } = await masterPool.query<{ id: string; inserted: boolean }>(
    `INSERT INTO subscription_plans (code, name, description, is_free, price_monthly, price_yearly, tax_percent, trial_days, max_companies, max_users, storage_mb, is_active, sort_order)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
     ON CONFLICT (code) DO UPDATE SET name = EXCLUDED.name, description = EXCLUDED.description, is_free = EXCLUDED.is_free, price_monthly = EXCLUDED.price_monthly,
       price_yearly = EXCLUDED.price_yearly, tax_percent = EXCLUDED.tax_percent, trial_days = EXCLUDED.trial_days, max_companies = EXCLUDED.max_companies,
       max_users = EXCLUDED.max_users, storage_mb = EXCLUDED.storage_mb, is_active = EXCLUDED.is_active, sort_order = EXCLUDED.sort_order, updated_at = now()
     RETURNING id, (xmax = 0) AS inserted`,
    [p.code, p.name, p.description, p.isFree, priceMonthly, priceYearly, p.taxPercent, p.trialDays, p.maxCompanies, p.maxUsers, p.storageMb, p.isActive, p.sortOrder])
  await audit(gate.root, saved.inserted ? 'plan_created' : 'plan_updated', null, p.code, { ...p, priceMonthly, priceYearly })
  return json({ id: saved.id, created: saved.inserted }, saved.inserted ? 201 : 200)
}

export const GET = withTenant(handleGET)
export const PUT = withTenant(handlePUT)
