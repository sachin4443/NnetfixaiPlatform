import { z } from 'zod'
import { connectionFor } from '@/lib/db/index'
import { masterPool } from '@/lib/db/master'
import { withTenant } from '@/lib/db/tenant-context'
import { LoginError, upsertOrganizationLogin, userUsage } from '@/lib/saas/logins'
import { defaultPeriod, ORG_STATUSES, orgProfileSchema, planByCode, subscriptionSchema } from '@/lib/saas/organizations'
import { provisionOrganization } from '@/lib/saas/provision'
import { audit, json, requireRoot, zodMessage } from '@/lib/saas/root-api'
import { getOrganization } from '@/lib/saas/tenant'

export const dynamic = 'force-dynamic'
export const maxDuration = 300

type Params = { params: Promise<{ id: string }> }
const UUID = /^[0-9a-f-]{36}$/i

async function handleGET(request: Request, { params }: Params) {
  const gate = await requireRoot(request)
  if (!gate.ok) return gate.response
  const { id } = await params
  if (!UUID.test(id)) return json({ error: 'Organisation not found.' }, 404)
  const { rows: [organization] } = await masterPool.query(`
    SELECT o.*, to_char(o.subscription_start, 'YYYY-MM-DD') AS subscription_start, to_char(o.subscription_expiry, 'YYYY-MM-DD') AS subscription_expiry,
      p.code AS plan_code, p.name AS plan_name, p.is_free, p.max_users, p.max_companies, p.storage_mb
    FROM organizations o LEFT JOIN subscription_plans p ON p.id = o.plan_id WHERE o.id = $1`, [id])
  if (!organization) return json({ error: 'Organisation not found.' }, 404)
  const { rows: members } = await masterPool.query(`
    SELECT u.email, u.name, m.role, m.status, m.is_owner AS "isOwner", u."mustChangePassword",
      (SELECT max(created_at) FROM login_events l WHERE l.user_id = u.id AND l.success) AS "lastLogin"
    FROM organization_members m JOIN "user" u ON u.id = m.user_id WHERE m.organization_id = $1 ORDER BY m.is_owner DESC, lower(u.email)`, [id])
  const { rows: events } = await masterPool.query('SELECT step, status, message, created_at AS "createdAt" FROM provisioning_events WHERE organization_id = $1 ORDER BY created_at DESC LIMIT 50', [id])
  const { rows: invoices } = await masterPool.query(`SELECT id, invoice_number AS "invoiceNumber", total, status, to_char(due_at, 'YYYY-MM-DD') AS "dueAt" FROM platform_invoices WHERE organization_id = $1 ORDER BY created_at DESC LIMIT 20`, [id])
  const { rows: auditRows } = await masterPool.query('SELECT action, actor_email AS actor, target, detail, created_at AS "createdAt" FROM platform_audit_log WHERE organization_id = $1 ORDER BY created_at DESC LIMIT 50', [id])
  const users = await userUsage(id)
  // Usage figures from the organisation's own database (counts only, no business data).
  let companies: number | null = null
  let databaseSize: string | null = null
  if (organization.provisioning_status === 'Ready') {
    try {
      const pool = connectionFor(organization.database_name).pool
      companies = (await pool.query<{ n: number }>('SELECT count(*)::int AS n FROM organization_master_companies')).rows[0]?.n ?? 0
      databaseSize = (await pool.query<{ size: string }>('SELECT pg_size_pretty(pg_database_size(current_database())) AS size')).rows[0]?.size ?? null
    } catch { /* database unreachable: shown as unknown */ }
  }
  return json({ organization, members, events, invoices, audit: auditRows, usage: { users, companies, maxCompanies: organization.max_companies, databaseSize, storageMb: organization.storage_mb } })
}

const patchSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('status'), status: z.enum(ORG_STATUSES), reason: z.string().trim().max(500).optional().default('') }),
  z.object({ action: z.literal('subscription') }).merge(subscriptionSchema),
  z.object({ action: z.literal('profile') }).merge(orgProfileSchema),
  z.object({ action: z.literal('retry'), adminName: z.string().trim().max(200).optional(), adminEmail: z.string().trim().toLowerCase().email().optional(), adminPassword: z.string().min(8).max(128).optional() }),
  z.object({ action: z.literal('reset-admin-password'), password: z.string().min(8, 'At least 8 characters').max(128) }),
])

async function handlePATCH(request: Request, { params }: Params) {
  const gate = await requireRoot(request)
  if (!gate.ok) return gate.response
  const { id } = await params
  if (!UUID.test(id)) return json({ error: 'Organisation not found.' }, 404)
  const current = await getOrganization(id)
  if (!current) return json({ error: 'Organisation not found.' }, 404)
  const parsed = patchSchema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return json({ error: zodMessage(parsed.error) }, 400)
  const body = parsed.data

  if (body.action === 'status') {
    if (body.status === 'Active' && current.provisioningStatus !== 'Ready') return json({ error: 'The organisation database is not ready yet. Retry the setup first.' }, 409)
    if (body.status !== 'Active' && !body.reason) return json({ error: 'Give a reason for this change.' }, 400)
    await masterPool.query(
      `UPDATE organizations SET status = $2, updated_at = now(),
         activated_at = CASE WHEN $2 = 'Active' THEN now() ELSE activated_at END,
         activated_by = CASE WHEN $2 = 'Active' THEN $3 ELSE activated_by END WHERE id = $1`, [id, body.status, gate.root.email])
    // Anything but Active signs every user of the organisation out right away.
    if (body.status !== 'Active') await masterPool.query('DELETE FROM session WHERE "userId" IN (SELECT user_id FROM organization_members WHERE organization_id = $1)', [id])
    await audit(gate.root, 'organization_status_changed', id, current.name, { from: current.status, to: body.status, reason: body.reason })
    return json({ status: body.status })
  }

  if (body.action === 'subscription') {
    const plan = await planByCode(body.planCode)
    if (!plan || !plan.isActive) return json({ error: 'Choose an active subscription plan.' }, 400)
    const cycle = plan.isFree ? 'free' : body.billingCycle === 'free' ? 'yearly' : body.billingCycle
    const period = defaultPeriod(plan, cycle, body.subscriptionStart, body.subscriptionExpiry)
    await masterPool.query('UPDATE organizations SET plan_id = $2, billing_cycle = $3, subscription_start = $4, subscription_expiry = $5, updated_at = now() WHERE id = $1',
      [id, plan.id, cycle, period.start, period.expiry])
    await audit(gate.root, 'organization_subscription_changed', id, current.name, { from: current.planCode, to: plan.code, cycle, ...period })
    return json({ plan: plan.code, billingCycle: cycle, ...period })
  }

  if (body.action === 'profile') {
    await masterPool.query(
      `UPDATE organizations SET name = $2, registration_number = $3, gstin = $4, pan = $5, address = $6, country = $7, state = $8, city = $9, pin_code = $10,
        contact_person = $11, email = $12, mobile = $13, website = $14, updated_at = now() WHERE id = $1`,
      [id, body.name, body.registrationNumber || null, body.gstin || null, body.pan || null, body.address || null, body.country || 'India', body.state || null,
        body.city || null, body.pinCode || null, body.contactPerson || null, body.email || null, body.mobile || null, body.website || null])
    await audit(gate.root, 'organization_profile_updated', id, body.name)
    return json({ saved: true })
  }

  if (body.action === 'retry') {
    if (current.provisioningStatus === 'Ready') return json({ error: 'This organisation is already set up.' }, 409)
    if (!current.ownerUserId && !(body.adminEmail && body.adminPassword)) return json({ error: 'Give the administrator email and a temporary password.' }, 400)
    await audit(gate.root, 'organization_provisioning_retried', id, current.name)
    const result = await provisionOrganization({ organizationId: id, adminEmail: body.adminEmail, adminName: body.adminName, adminPassword: body.adminPassword, actorEmail: gate.root.email })
    return json({ provisioned: result.ok, error: result.error ?? null }, result.ok ? 200 : 502)
  }

  // reset-admin-password
  if (!current.ownerEmail) return json({ error: 'This organisation has no administrator yet.' }, 409)
  try {
    await upsertOrganizationLogin({ organizationId: id, email: current.ownerEmail, name: current.ownerEmail, password: body.password, isOwner: true, role: 'Organisation Administrator', mustChangePassword: true })
  } catch (error) {
    if (error instanceof LoginError) return json({ error: error.message }, error.status)
    throw error
  }
  await audit(gate.root, 'organization_admin_password_reset', id, current.ownerEmail)
  return json({ reset: true, mustChangePassword: true })
}

export const GET = withTenant(handleGET)
export const PATCH = withTenant(handlePATCH)
