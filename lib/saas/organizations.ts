import { z } from 'zod'
import { masterPool } from '@/lib/db/master'

export const ORG_STATUSES = ['Pending activation', 'Active', 'Suspended', 'Inactive', 'Archived'] as const

const optionalText = (max: number) => z.string().trim().max(max).optional().default('')

export const orgProfileSchema = z.object({
  name: z.string().trim().min(2).max(200),
  registrationNumber: optionalText(100),
  gstin: z.union([z.literal(''), z.string().trim().toUpperCase().regex(/^[0-9]{2}[A-Z0-9]{13}$/, 'GSTIN must be 15 characters')]).optional().default(''),
  pan: z.union([z.literal(''), z.string().trim().toUpperCase().regex(/^[A-Z]{5}[0-9]{4}[A-Z]$/, 'PAN format is AAAAA9999A')]).optional().default(''),
  address: optionalText(500),
  country: z.string().trim().max(100).optional().default('India'),
  state: optionalText(100),
  city: optionalText(100),
  pinCode: optionalText(20),
  contactPerson: optionalText(200),
  email: z.union([z.literal(''), z.string().trim().email().max(254)]).optional().default(''),
  mobile: z.union([z.literal(''), z.string().trim().regex(/^[+0-9 ()-]{7,20}$/, 'Mobile number looks wrong')]).optional().default(''),
  website: optionalText(255),
})

export const subscriptionSchema = z.object({
  planCode: z.string().trim().min(1).max(50),
  billingCycle: z.enum(['monthly', 'yearly', 'free']),
  subscriptionStart: z.union([z.literal(''), z.string().regex(/^\d{4}-\d{2}-\d{2}$/)]).optional().default(''),
  subscriptionExpiry: z.union([z.literal(''), z.string().regex(/^\d{4}-\d{2}-\d{2}$/)]).optional().default(''),
})

export const createOrgSchema = orgProfileSchema.merge(subscriptionSchema).extend({
  code: z.string().trim().toUpperCase().regex(/^[A-Z0-9][A-Z0-9_-]{1,19}$/, 'Code: 2-20 letters, digits, - or _'),
  /** Active right away, or wait for the Root Administrator to activate later. */
  activateNow: z.boolean().optional().default(false),
  adminName: z.string().trim().min(2).max(200),
  adminEmail: z.string().trim().toLowerCase().email().max(254),
  adminPassword: z.string().min(8, 'Temporary password: at least 8 characters').max(128),
})

export async function planByCode(code: string) {
  const { rows } = await masterPool.query<{ id: string; code: string; name: string; isFree: boolean; trialDays: number; isActive: boolean }>(
    'SELECT id, code, name, is_free AS "isFree", trial_days AS "trialDays", is_active AS "isActive" FROM subscription_plans WHERE code = $1', [code])
  return rows[0] ?? null
}

/** Start / expiry for a plan when the Root Administrator left them empty. */
export function defaultPeriod(plan: { isFree: boolean; trialDays: number }, cycle: 'monthly' | 'yearly' | 'free', start?: string, expiry?: string) {
  const startDate = start || new Date().toISOString().slice(0, 10)
  if (expiry) return { start: startDate, expiry }
  if (plan.isFree || cycle === 'free') return { start: startDate, expiry: null }
  const end = new Date(`${startDate}T00:00:00Z`)
  if (cycle === 'monthly') end.setUTCMonth(end.getUTCMonth() + 1)
  else end.setUTCFullYear(end.getUTCFullYear() + 1)
  end.setUTCDate(end.getUTCDate() - 1)
  return { start: startDate, expiry: end.toISOString().slice(0, 10) }
}

const SORTS: Record<string, string> = {
  number: 'o.org_number', name: 'lower(o.name)', status: 'o.status', plan: 'p.sort_order', expiry: 'o.subscription_expiry', created: 'o.created_at',
}

export async function listOrganizations(params: URLSearchParams) {
  const where: string[] = []
  const values: unknown[] = []
  const q = params.get('q')?.trim()
  if (q) {
    values.push(`%${q.toLowerCase()}%`)
    where.push(`(lower(o.name) LIKE $${values.length} OR lower(o.code) LIKE $${values.length} OR o.org_number::text LIKE $${values.length} OR lower(COALESCE(o.email, '')) LIKE $${values.length} OR lower(COALESCE(o.gstin, '')) LIKE $${values.length})`)
  }
  const status = params.get('status')
  if (status && (ORG_STATUSES as readonly string[]).includes(status)) { values.push(status); where.push(`o.status = $${values.length}`) }
  const plan = params.get('plan')
  if (plan) { values.push(plan); where.push(`p.code = $${values.length}`) }
  const sort = SORTS[params.get('sort') ?? 'number'] ?? SORTS.number
  const dir = params.get('dir') === 'desc' ? 'DESC' : 'ASC'
  const pageSize = Math.min(Math.max(Number(params.get('pageSize')) || 25, 1), 500)
  const page = Math.max(Number(params.get('page')) || 1, 1)
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : ''
  const from = `FROM organizations o LEFT JOIN subscription_plans p ON p.id = o.plan_id`
  const { rows: [{ total }] } = await masterPool.query<{ total: number }>(`SELECT count(*)::int AS total ${from} ${whereSql}`, values)
  const { rows } = await masterPool.query(`
    SELECT o.id, o.org_number AS "orgNumber", o.code, o.name, o.gstin, o.email, o.mobile, o.city, o.state, o.status,
      o.provisioning_status AS "provisioningStatus", o.provisioning_error AS "provisioningError", o.database_name AS "databaseName",
      p.code AS "planCode", p.name AS "planName", COALESCE(p.is_free, false) AS "isFree", o.billing_cycle AS "billingCycle",
      to_char(o.subscription_start, 'YYYY-MM-DD') AS "subscriptionStart", to_char(o.subscription_expiry, 'YYYY-MM-DD') AS "subscriptionExpiry",
      (SELECT count(*)::int FROM organization_members m WHERE m.organization_id = o.id AND m.status = 'Active') AS "activeUsers",
      p.max_users AS "maxUsers",
      (SELECT u.email FROM organization_members m JOIN "user" u ON u.id = m.user_id WHERE m.organization_id = o.id AND m.is_owner) AS "adminEmail",
      o.created_at AS "createdAt", o.activated_at AS "activatedAt"
    ${from} ${whereSql} ORDER BY ${sort} ${dir} NULLS LAST, o.org_number LIMIT ${pageSize} OFFSET ${(page - 1) * pageSize}`, values)
  return { rows, total, page, pageSize }
}
