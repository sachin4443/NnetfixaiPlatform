import { and, desc, eq, inArray, sql } from 'drizzle-orm'
import { activeGroupId, groupCompanyIds } from '@/lib/groups/business-groups'
import { db } from '@/lib/db/index'
import { emailMessages, organizationMasterCompanies } from '@/lib/db/schema'
import { json, parseInteger, requireActor, serverError } from '@/lib/email-intelligence/api'
import { ensureEmailIntelligenceSchema } from '@/lib/email-intelligence/ddl'
import { internalDomainsOf, loadCompanyMaster } from '@/lib/email-intelligence/company-match'
import { withTenant } from '@/lib/db/tenant-context'

export const dynamic = 'force-dynamic'

/**
 * GET /api/email-intelligence/companies
 * Company scoping for Email Intelligence. Reads the canonical
 * `organization_master_companies` table — this module deliberately has no
 * company table of its own, so there is no duplicate company database to drift.
 * Each company is returned with its email volume so the UI can show which
 * entities actually have correspondence attached.
 */
async function handleGET(request: Request) {
  const context = await requireActor(request)
  if (!context.ok) return context.response
  const { actor } = context

  try {
    await ensureEmailIntelligenceSchema()
    const url = new URL(request.url)
    const limit = parseInteger(url.searchParams.get('limit'), 200, 500)
    const term = (url.searchParams.get('q') ?? '').trim().toLowerCase()

    // ?all=1 (forms that pick the group first) lists every company with its group.
    const everyGroup = url.searchParams.get('all') === '1'
    const groupId = everyGroup ? null : await activeGroupId(request, actor.id)
    const inGroup = groupId ? new Set(await groupCompanyIds(actor.id, groupId)) : null
    const groupOf = new Map((await db.select({ id: organizationMasterCompanies.id, groupId: organizationMasterCompanies.businessGroupId })
      .from(organizationMasterCompanies).where(eq(organizationMasterCompanies.ownerUserId, actor.id))).map((row) => [row.id, row.groupId]))
    const companies = (await loadCompanyMaster(actor.id)).filter((c) => !inGroup || inGroup.has(c.id))
    const filtered = term
      ? companies.filter((c) => `${c.legalName} ${c.tradeName ?? ''} ${c.companyCode ?? ''} ${c.website ?? ''} ${c.email ?? ''}`.toLowerCase().includes(term))
      : companies

    const ids = filtered.slice(0, limit).map((c) => c.id)
    const volumes = ids.length
      ? await db.select({
          companyId: emailMessages.companyId,
          total: sql<number>`count(*)::int`,
          unread: sql<number>`count(*) filter (where is_read = false)::int`,
          p0: sql<number>`count(*) filter (where priority = 'P0')::int`,
          p1: sql<number>`count(*) filter (where priority = 'P1')::int`,
          risky: sql<number>`count(*) filter (where security_risk_score >= 25)::int`,
          lastReceivedAt: sql<string | null>`max(received_at)::text`,
        }).from(emailMessages)
          .where(and(
            eq(emailMessages.ownerUserId, actor.id),
            eq(emailMessages.isDeleted, false),
            inArray(emailMessages.companyId, ids),
          ))
          .groupBy(emailMessages.companyId)
      : []
    const volumeMap = new Map(volumes.map((v) => [v.companyId, v]))

    const [unlinked] = await db.select({
      total: sql<number>`count(*)::int`,
      unread: sql<number>`count(*) filter (where is_read = false)::int`,
    }).from(emailMessages).where(and(
      eq(emailMessages.ownerUserId, actor.id),
      eq(emailMessages.isDeleted, false),
      sql`${emailMessages.companyId} IS NULL`,
    ))

    return json({
      companies: filtered.slice(0, limit).map((company) => ({
        id: company.id,
        legalName: company.legalName,
        groupId: groupOf.get(company.id) ?? null,
        tradeName: company.tradeName,
        companyCode: company.companyCode,
        website: company.website,
        email: company.email,
        gstin: company.gstin,
        pan: company.pan,
        cin: company.cin,
        groupCode: company.groupCode,
        volume: volumeMap.get(company.id) ?? { total: 0, unread: 0, p0: 0, p1: 0, risky: 0, lastReceivedAt: null },
      })),
      totalCompanies: companies.length,
      unlinkedEmails: unlinked ?? { total: 0, unread: 0 },
      internalDomains: internalDomainsOf(companies),
    })
  } catch (error) {
    return serverError('Unable to load companies.', error)
  }
}

/** POST /api/email-intelligence/companies — email volume for one company. */
async function handlePOST(request: Request) {
  const context = await requireActor(request)
  if (!context.ok) return context.response
  const { actor } = context
  try {
    await ensureEmailIntelligenceSchema()
    const body = await request.json().catch(() => null)
    const companyId = String(body?.companyId ?? '').trim()
    if (!companyId) return json({ error: 'Provide a "companyId".' }, { status: 400 })

    const [company] = await db.select().from(organizationMasterCompanies)
      .where(and(eq(organizationMasterCompanies.id, companyId), eq(organizationMasterCompanies.ownerUserId, actor.id))).limit(1)
    if (!company) return json({ error: 'Company not found in this workspace.' }, { status: 404 })

    const scope = actor.allowedCategories === '*'
      ? []
      : [inArray(emailMessages.category, actor.allowedCategories.length ? actor.allowedCategories : ['Uncategorized'])]

    const messages = await db.select({
      id: emailMessages.id, subject: emailMessages.subject, sender: emailMessages.sender,
      senderName: emailMessages.senderName, preview: emailMessages.preview,
      receivedAt: emailMessages.receivedAt, category: emailMessages.category,
      department: emailMessages.department, priority: emailMessages.priority,
      securityStatus: emailMessages.securityStatus, isRead: emailMessages.isRead,
      hasAttachments: emailMessages.hasAttachments,
    }).from(emailMessages)
      .where(and(
        eq(emailMessages.ownerUserId, actor.id),
        eq(emailMessages.companyId, companyId),
        eq(emailMessages.isDeleted, false),
        ...scope,
      ))
      .orderBy(desc(emailMessages.receivedAt)).limit(200)

    const [byCategory] = await db.select({
      categories: sql<Record<string, number>>`jsonb_object_agg(category, cnt)`,
    }).from(db.select({
      category: emailMessages.category,
      cnt: sql<number>`count(*)::int`,
    }).from(emailMessages)
      .where(and(eq(emailMessages.ownerUserId, actor.id), eq(emailMessages.companyId, companyId), eq(emailMessages.isDeleted, false), ...scope))
      .groupBy(emailMessages.category).as('category_counts'))

    return json({ company: { id: company.id, legalName: company.legalName, tradeName: company.tradeName, companyCode: company.companyCode }, messages, byCategory: byCategory?.categories ?? {} })
  } catch (error) {
    return serverError('Unable to load the company email view.', error)
  }
}

// Each request runs in its own organisation context (see lib/db/tenant-context.ts).
export const GET = withTenant(handleGET)
export const POST = withTenant(handlePOST)
