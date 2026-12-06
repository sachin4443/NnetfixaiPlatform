import { NextResponse } from 'next/server'
import { masterPool } from '@/lib/db/master'
import { pool } from '@/lib/db/index'
import { withTenant } from '@/lib/db/tenant-context'
import { apiAuthError } from '@/lib/require-api-user'
import { userUsage } from '@/lib/saas/logins'
import { denied, requireOrgUser } from '@/lib/saas/org-api'
import { orgProfileSchema } from '@/lib/saas/organizations'
import { platformAudit } from '@/lib/db/master'

export const dynamic = 'force-dynamic'

/** The organisation's profile, subscription and usage (its own record only). */
async function handleGET(request: Request) {
  const user = await requireOrgUser(request)
  if (!user) return apiAuthError(request)
  const { rows: [organization] } = await masterPool.query(`
    SELECT o.id, o.org_number AS "orgNumber", o.code, o.name, o.registration_number AS "registrationNumber", o.gstin, o.pan, o.address, o.country, o.state, o.city,
      o.pin_code AS "pinCode", o.contact_person AS "contactPerson", o.email, o.mobile, o.website, o.status,
      p.name AS plan, p.is_free AS "isFree", o.billing_cycle AS "billingCycle", to_char(o.subscription_start, 'YYYY-MM-DD') AS "subscriptionStart",
      to_char(o.subscription_expiry, 'YYYY-MM-DD') AS "subscriptionExpiry", p.max_users AS "maxUsers", p.max_companies AS "maxCompanies", p.storage_mb AS "storageMb"
    FROM organizations o LEFT JOIN subscription_plans p ON p.id = o.plan_id WHERE o.id = $1`, [user.organization.id])
  const users = await userUsage(user.organization.id)
  const companies = (await pool.query<{ n: number }>('SELECT count(*)::int AS n FROM organization_master_companies')).rows[0]?.n ?? 0
  const size = (await pool.query<{ bytes: string; pretty: string }>('SELECT pg_database_size(current_database())::text AS bytes, pg_size_pretty(pg_database_size(current_database())) AS pretty')).rows[0]
  const { rows: invoices } = await masterPool.query(
    `SELECT invoice_number AS "invoiceNumber", total::float, CASE WHEN status = 'Pending' AND due_at < current_date THEN 'Overdue' ELSE status END AS status,
       to_char(due_at, 'YYYY-MM-DD') AS "dueAt", to_char(period_start, 'YYYY-MM-DD') AS "periodStart", to_char(period_end, 'YYYY-MM-DD') AS "periodEnd"
     FROM platform_invoices WHERE organization_id = $1 ORDER BY created_at DESC LIMIT 24`, [user.organization.id])
  return NextResponse.json({
    organization, canEdit: user.manage, invoices,
    usage: { users, companies, maxCompanies: organization?.maxCompanies ?? null, storageBytes: Number(size?.bytes ?? 0), storage: size?.pretty ?? null, storageMb: organization?.storageMb ?? null },
  })
}

async function handlePATCH(request: Request) {
  const user = await requireOrgUser(request)
  if (!user) return apiAuthError(request)
  if (!user.manage) return denied()
  const parsed = orgProfileSchema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues.map((i) => i.message).join('; ') }, { status: 400 })
  const p = parsed.data
  await masterPool.query(
    `UPDATE organizations SET name = $2, registration_number = $3, gstin = $4, pan = $5, address = $6, country = $7, state = $8, city = $9, pin_code = $10,
      contact_person = $11, email = $12, mobile = $13, website = $14, updated_at = now() WHERE id = $1`,
    [user.organization.id, p.name, p.registrationNumber || null, p.gstin || null, p.pan || null, p.address || null, p.country || 'India', p.state || null,
      p.city || null, p.pinCode || null, p.contactPerson || null, p.email || null, p.mobile || null, p.website || null])
  await platformAudit({ actorUserId: user.actorId, actorEmail: user.email, action: 'organization_profile_updated', organizationId: user.organization.id, target: p.name })
  return NextResponse.json({ saved: true })
}

export const GET = withTenant(handleGET)
export const PATCH = withTenant(handlePATCH)
