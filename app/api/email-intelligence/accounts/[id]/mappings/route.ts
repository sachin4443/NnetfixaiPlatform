import { and, eq } from 'drizzle-orm'
import { db } from '@/lib/db/index'
import { emailAccountCompanyMappings, emailAccounts, organizationMasterCompanies } from '@/lib/db/schema'
import {
  badRequest, canConfigure, forbidden, json, requireActor, serverError,
} from '@/lib/email-intelligence/api'
import { writeAudit } from '@/lib/email-intelligence/audit'
import { ensureEmailIntelligenceSchema } from '@/lib/email-intelligence/ddl'
import { ACCESS_POLICIES, DEPARTMENTS } from '@/lib/email-intelligence/constants'
import { withTenant } from '@/lib/db/tenant-context'

export const dynamic = 'force-dynamic'

type Params = { params: Promise<{ id: string }> }

/**
 * GET /api/email-intelligence/accounts/:id/mappings
 * Lists the companies this mailbox is explicitly mapped to, with the companies
 * available to map so the editor can render one request's worth of options.
 */
async function handleGET(_request: Request, { params }: Params) {
  const context = await requireActor(_request)
  if (!context.ok) return context.response
  const { actor } = context
  const { id } = await params

  try {
    await ensureEmailIntelligenceSchema()
    const [account] = await db.select({ id: emailAccounts.id, emailAddress: emailAccounts.emailAddress })
      .from(emailAccounts)
      .where(and(eq(emailAccounts.id, id), eq(emailAccounts.ownerUserId, actor.id))).limit(1)
    if (!account) return json({ error: 'Mailbox account not found.' }, { status: 404 })

    const mappings = await db.select({
      id: emailAccountCompanyMappings.id,
      accountId: emailAccountCompanyMappings.accountId,
      companyId: emailAccountCompanyMappings.companyId,
      department: emailAccountCompanyMappings.department,
      accessPolicy: emailAccountCompanyMappings.accessPolicy,
      createdAt: emailAccountCompanyMappings.createdAt,
      legalName: organizationMasterCompanies.legalName,
      companyCode: organizationMasterCompanies.companyCode,
    }).from(emailAccountCompanyMappings)
      .innerJoin(organizationMasterCompanies, and(
        eq(organizationMasterCompanies.id, emailAccountCompanyMappings.companyId),
        eq(organizationMasterCompanies.ownerUserId, emailAccountCompanyMappings.ownerUserId),
      ))
      .where(and(
        eq(emailAccountCompanyMappings.ownerUserId, actor.id),
        eq(emailAccountCompanyMappings.accountId, id),
      ))

    const companies = await db.select({
      id: organizationMasterCompanies.id,
      legalName: organizationMasterCompanies.legalName,
      companyCode: organizationMasterCompanies.companyCode,
    }).from(organizationMasterCompanies)
      .where(eq(organizationMasterCompanies.ownerUserId, actor.id))
      .limit(500)

    return json({
      account,
      mappings,
      companies,
      departments: DEPARTMENTS,
      accessPolicies: ACCESS_POLICIES,
      canConfigure: canConfigure(actor),
    })
  } catch (error) {
    return serverError('Unable to load the mailbox company mappings.', error)
  }
}

/**
 * POST /api/email-intelligence/accounts/:id/mappings
 * Maps the mailbox to a company. The pair is unique per workspace, so re-posting
 * the same company updates the department and access policy instead of creating
 * a duplicate row.
 */
async function handlePOST(request: Request, { params }: Params) {
  const context = await requireActor(request)
  if (!context.ok) return context.response
  const { actor } = context
  if (!canConfigure(actor)) return forbidden('Only Super Admin, Admin, CEO or IT Administrator may map a mailbox to a company.')
  const { id } = await params

  try {
    await ensureEmailIntelligenceSchema()
    const body = await request.json().catch(() => null)
    if (!body) return badRequest('Provide a JSON body.')

    const companyId = String(body.companyId ?? '').trim()
    if (!companyId) return badRequest('Provide a "companyId".')

    const department = String(body.department ?? '').trim()
    if (department && !DEPARTMENTS.includes(department as never)) {
      return badRequest(`Unknown department "${department}". Allowed: ${DEPARTMENTS.join(', ')}.`)
    }
    const accessPolicy = String(body.accessPolicy ?? 'owner_only')
    if (!ACCESS_POLICIES.includes(accessPolicy as never)) {
      return badRequest(`Unknown access policy "${accessPolicy}". Allowed: ${ACCESS_POLICIES.join(', ')}.`)
    }

    const [account] = await db.select({ id: emailAccounts.id, emailAddress: emailAccounts.emailAddress })
      .from(emailAccounts)
      .where(and(eq(emailAccounts.id, id), eq(emailAccounts.ownerUserId, actor.id))).limit(1)
    if (!account) return json({ error: 'Mailbox account not found.' }, { status: 404 })

    // The company must belong to this workspace, otherwise a mapping could point
    // at another tenant's entity.
    const [company] = await db.select({ id: organizationMasterCompanies.id, legalName: organizationMasterCompanies.legalName })
      .from(organizationMasterCompanies)
      .where(and(
        eq(organizationMasterCompanies.id, companyId),
        eq(organizationMasterCompanies.ownerUserId, actor.id),
      )).limit(1)
    if (!company) return json({ error: 'Company not found in this workspace.' }, { status: 404 })

    const [existing] = await db.select().from(emailAccountCompanyMappings)
      .where(and(
        eq(emailAccountCompanyMappings.ownerUserId, actor.id),
        eq(emailAccountCompanyMappings.accountId, id),
        eq(emailAccountCompanyMappings.companyId, companyId),
      )).limit(1)

    const [mapping] = await db.insert(emailAccountCompanyMappings).values({
      ownerUserId: actor.id, accountId: id, companyId, department, accessPolicy,
    }).onConflictDoUpdate({
      target: [
        emailAccountCompanyMappings.ownerUserId,
        emailAccountCompanyMappings.accountId,
        emailAccountCompanyMappings.companyId,
      ],
      set: { department, accessPolicy },
    }).returning({
      id: emailAccountCompanyMappings.id,
      companyId: emailAccountCompanyMappings.companyId,
      department: emailAccountCompanyMappings.department,
      accessPolicy: emailAccountCompanyMappings.accessPolicy,
    })

    await writeAudit({
      ownerUserId: actor.id, actor, action: 'permission_changed', entityType: 'account_mapping',
      entityId: mapping?.id ?? null, accountId: id,
      summary: existing
        ? `Updated company mapping for mailbox ${account.emailAddress} → ${company.legalName}: department "${department || 'none'}", access ${accessPolicy}.`
        : `Mapped mailbox ${account.emailAddress} to ${company.legalName}: department "${department || 'none'}", access ${accessPolicy}.`,
      before: existing ? { department: existing.department, accessPolicy: existing.accessPolicy } : null,
      after: { companyId, legalName: company.legalName, department, accessPolicy },
      request,
    })

    return json({ mapping, created: !existing }, { status: existing ? 200 : 201 })
  } catch (error) {
    return serverError('Unable to map the mailbox to a company.', error)
  }
}

/** DELETE /api/email-intelligence/accounts/:id/mappings?companyId=… — removes one mapping. */
async function handleDELETE(request: Request, { params }: Params) {
  const context = await requireActor(request)
  if (!context.ok) return context.response
  const { actor } = context
  if (!canConfigure(actor)) return forbidden('Only Super Admin, Admin, CEO or IT Administrator may remove a mailbox company mapping.')
  const { id } = await params

  try {
    await ensureEmailIntelligenceSchema()
    const url = new URL(request.url)
    const companyId = url.searchParams.get('companyId')?.trim()
    if (!companyId) return badRequest('Provide a "companyId" query parameter.')

    const [existing] = await db.select().from(emailAccountCompanyMappings)
      .where(and(
        eq(emailAccountCompanyMappings.ownerUserId, actor.id),
        eq(emailAccountCompanyMappings.accountId, id),
        eq(emailAccountCompanyMappings.companyId, companyId),
      )).limit(1)
    if (!existing) return json({ error: 'Mapping not found.' }, { status: 404 })

    await db.delete(emailAccountCompanyMappings)
      .where(and(
        eq(emailAccountCompanyMappings.ownerUserId, actor.id),
        eq(emailAccountCompanyMappings.id, existing.id),
      ))

    await writeAudit({
      ownerUserId: actor.id, actor, action: 'permission_changed', entityType: 'account_mapping',
      entityId: existing.id, accountId: id,
      summary: `Removed company mapping ${existing.companyId} from mailbox ${id}.`,
      before: { companyId: existing.companyId, department: existing.department, accessPolicy: existing.accessPolicy },
      request,
    })
    return json({ deleted: true })
  } catch (error) {
    return serverError('Unable to remove the mailbox company mapping.', error)
  }
}

// Each request runs in its own organisation context (see lib/db/tenant-context.ts).
export const GET = withTenant(handleGET)
export const POST = withTenant(handlePOST)
export const DELETE = withTenant(handleDELETE)
