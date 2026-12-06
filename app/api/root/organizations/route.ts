import { masterPool } from '@/lib/db/master'
import { withTenant } from '@/lib/db/tenant-context'
import { createOrgSchema, defaultPeriod, listOrganizations, planByCode } from '@/lib/saas/organizations'
import { provisionOrganization } from '@/lib/saas/provision'
import { audit, json, requireRoot, zodMessage } from '@/lib/saas/root-api'

export const dynamic = 'force-dynamic'
export const maxDuration = 300

async function handleGET(request: Request) {
  const gate = await requireRoot(request)
  if (!gate.ok) return gate.response
  return json(await listOrganizations(new URL(request.url).searchParams))
}

/**
 * Creates an organisation: registry row, its own database, the Organisation
 * Administrator login (temporary password, must change at first sign-in).
 * The Root Administrator chooses the plan (Free or a paid plan) and whether it
 * is Active right away or waits in 'Pending activation'.
 */
async function handlePOST(request: Request) {
  const gate = await requireRoot(request)
  if (!gate.ok) return gate.response
  const parsed = createOrgSchema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return json({ error: zodMessage(parsed.error) }, 400)
  const input = parsed.data
  const plan = await planByCode(input.planCode)
  if (!plan || !plan.isActive) return json({ error: 'Choose an active subscription plan.' }, 400)
  const cycle = plan.isFree ? 'free' : input.billingCycle === 'free' ? 'yearly' : input.billingCycle
  const period = defaultPeriod(plan, cycle, input.subscriptionStart, input.subscriptionExpiry)

  const { rows: [clash] } = await masterPool.query<{ what: string }>(
    `SELECT 'code' AS what FROM organizations WHERE code = $1
     UNION ALL SELECT 'login' FROM "user" u WHERE lower(u.email) = $2 AND (u."isRootAdmin" OR EXISTS (SELECT 1 FROM organization_members m WHERE m.user_id = u.id))
     LIMIT 1`, [input.code, input.adminEmail])
  if (clash?.what === 'code') return json({ error: `Organisation code ${input.code} is already used.` }, 409)
  if (clash?.what === 'login') return json({ error: `${input.adminEmail} already has a login in another organisation (or is the Root login). Use another email.` }, 409)

  const { rows: [organization] } = await masterPool.query<{ id: string; orgNumber: number }>(
    `WITH n AS (SELECT nextval('organization_number_seq') AS v)
     INSERT INTO organizations (org_number, code, name, registration_number, gstin, pan, address, country, state, city, pin_code, contact_person, email, mobile, website,
       plan_id, billing_cycle, subscription_start, subscription_expiry, status, database_name, created_by, activated_at, activated_by)
     SELECT n.v, $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, 'saas_org_' || n.v, $20,
       CASE WHEN $19 = 'Active' THEN now() END, CASE WHEN $19 = 'Active' THEN $20 END
     FROM n RETURNING id, org_number AS "orgNumber"`,
    [input.code, input.name, input.registrationNumber || null, input.gstin || null, input.pan || null, input.address || null, input.country || 'India',
      input.state || null, input.city || null, input.pinCode || null, input.contactPerson || null, input.email || null, input.mobile || null, input.website || null,
      plan.id, cycle, period.start, period.expiry, input.activateNow ? 'Active' : 'Pending activation', gate.root.email])
  await audit(gate.root, 'organization_created', organization.id, input.name, { code: input.code, plan: plan.code, cycle, activateNow: input.activateNow, admin: input.adminEmail })

  const result = await provisionOrganization({
    organizationId: organization.id, adminEmail: input.adminEmail, adminName: input.adminName, adminPassword: input.adminPassword, actorEmail: gate.root.email,
  })
  return json({ id: organization.id, orgNumber: organization.orgNumber, provisioned: result.ok, error: result.error ?? null }, result.ok ? 201 : 202)
}

export const GET = withTenant(handleGET)
export const POST = withTenant(handlePOST)
