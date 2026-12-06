import { and, desc, eq, inArray, sql } from 'drizzle-orm'
import { db } from '@/lib/db/index'
import { emailAccounts, emailMessages, organizationMasterCompanies } from '@/lib/db/schema'
import { badRequest, json, parseBoolean, parseDate, parseInteger, requireActor, serverError } from '@/lib/email-intelligence/api'
import { ensureEmailIntelligenceSchema } from '@/lib/email-intelligence/ddl'
import { FOLDERS } from '@/lib/email-intelligence/constants'
import { AI_RATE_RULES, checkRateLimit, rateLimitResponse } from '@/lib/email-intelligence/rate-limit'
import { withTenant } from '@/lib/db/tenant-context'

export const dynamic = 'force-dynamic'

/**
 * GET /api/email-intelligence/messages
 * Permission-scoped message list. The category allowlist derived from the
 * caller's directory role is applied to every query, so a Finance Manager can
 * never page into Legal or HR mail even by crafting query parameters.
 */
async function handleGET(request: Request) {
  const context = await requireActor(request)
  if (!context.ok) return context.response
  const { actor } = context

  try {
    await ensureEmailIntelligenceSchema()
    const url = new URL(request.url)
    const limit = parseInteger(url.searchParams.get('limit'), 50, 200)
    const offset = Math.max(0, Number(url.searchParams.get('offset') ?? 0) || 0)
    const folder = url.searchParams.get('folder')
    const category = url.searchParams.get('category')
    const department = url.searchParams.get('department')
    const priority = url.searchParams.get('priority')
    const securityStatus = url.searchParams.get('securityStatus')
    const companyId = url.searchParams.get('companyId')
    const accountId = url.searchParams.get('accountId')
    const threadUuid = url.searchParams.get('threadUuid')
    const term = url.searchParams.get('q') ?? ''
    const unreadOnly = parseBoolean(url.searchParams.get('unreadOnly'))
    const starredOnly = parseBoolean(url.searchParams.get('starredOnly'))
    const hasAttachment = url.searchParams.get('hasAttachment')
    const actionRequired = url.searchParams.get('actionRequired')
    const dateFrom = parseDate(url.searchParams.get('dateFrom'))
    const dateTo = parseDate(url.searchParams.get('dateTo'))

    if (folder && !FOLDERS.includes(folder as never)) return badRequest(`Unknown folder "${folder}".`)

    const conditions = [eq(emailMessages.ownerUserId, actor.id), eq(emailMessages.isDeleted, false)]
    if (actor.allowedCategories !== '*') {
      conditions.push(inArray(emailMessages.category, actor.allowedCategories.length ? actor.allowedCategories : ['Uncategorized']))
    }
    if (folder) conditions.push(eq(emailMessages.folder, folder))
    if (category) conditions.push(eq(emailMessages.category, category))
    if (department) conditions.push(eq(emailMessages.department, department))
    if (priority) conditions.push(eq(emailMessages.priority, priority))
    if (securityStatus) conditions.push(eq(emailMessages.securityStatus, securityStatus))
    if (companyId) conditions.push(eq(emailMessages.companyId, companyId))
    if (accountId) conditions.push(eq(emailMessages.accountId, accountId))
    if (threadUuid) conditions.push(eq(emailMessages.threadUuid, threadUuid))
    if (unreadOnly) conditions.push(eq(emailMessages.isRead, false))
    if (starredOnly) conditions.push(eq(emailMessages.isStarred, true))
    if (hasAttachment === 'true') conditions.push(eq(emailMessages.hasAttachments, true))
    if (hasAttachment === 'false') conditions.push(eq(emailMessages.hasAttachments, false))
    if (actionRequired === 'true') conditions.push(eq(emailMessages.needsReview, true))
    if (dateFrom) conditions.push(sql`${emailMessages.receivedAt} >= ${dateFrom}`)
    if (dateTo) conditions.push(sql`${emailMessages.receivedAt} <= ${dateTo}`)
    if (term.trim()) {
      const needle = `%${term.trim().toLowerCase()}%`
      conditions.push(sql`(lower(${emailMessages.subject}) like ${needle} or lower(${emailMessages.sender}) like ${needle} or lower(${emailMessages.senderName}) like ${needle} or lower(${emailMessages.preview}) like ${needle})`)
    }

    const where = and(...conditions)
    const [countRow] = await db.select({ total: sql<number>`count(*)::int` }).from(emailMessages).where(where)

    const rows = await db.select({
      id: emailMessages.id,
      accountId: emailMessages.accountId,
      companyId: emailMessages.companyId,
      threadUuid: emailMessages.threadUuid,
      sender: emailMessages.sender,
      senderName: emailMessages.senderName,
      senderDomain: emailMessages.senderDomain,
      subject: emailMessages.subject,
      preview: emailMessages.preview,
      receivedAt: emailMessages.receivedAt,
      isRead: emailMessages.isRead,
      isStarred: emailMessages.isStarred,
      category: emailMessages.category,
      secondaryCategory: emailMessages.secondaryCategory,
      department: emailMessages.department,
      priority: emailMessages.priority,
      folder: emailMessages.folder,
      labels: emailMessages.labels,
      securityStatus: emailMessages.securityStatus,
      securityRiskScore: emailMessages.securityRiskScore,
      hasAttachments: emailMessages.hasAttachments,
      attachmentCount: emailMessages.attachmentCount,
      aiStatus: emailMessages.aiStatus,
      needsReview: emailMessages.needsReview,
      source: emailMessages.source,
      direction: emailMessages.direction,
      legalHold: emailMessages.legalHold,
    })
      .from(emailMessages)
      .where(where)
      .orderBy(desc(emailMessages.receivedAt))
      .limit(limit)
      .offset(offset)

    const companyIds = [...new Set(rows.map((r) => r.companyId).filter((v): v is string => Boolean(v)))]
    const companies = companyIds.length
      ? await db.select({ id: organizationMasterCompanies.id, legalName: organizationMasterCompanies.legalName })
          .from(organizationMasterCompanies).where(inArray(organizationMasterCompanies.id, companyIds))
      : []
    const companyMap = new Map(companies.map((c) => [c.id, c.legalName]))

    return json({
      messages: rows.map((row) => ({ ...row, companyName: row.companyId ? companyMap.get(row.companyId) ?? null : null })),
      total: countRow?.total ?? 0,
      limit,
      offset,
      role: actor.role,
      categoryScope: actor.allowedCategories,
    })
  } catch (error) {
    return serverError('Unable to load emails.', error)
  }
}

/** POST /api/email-intelligence/messages — manual single-message ingestion. */
async function handlePOST(request: Request) {
  const context = await requireActor(request)
  if (!context.ok) return context.response
  const { actor } = context
  try {
    const body = await request.json().catch(() => null)
    if (!body?.raw || typeof body.raw !== 'string') return badRequest('Provide the raw RFC 5322 message in "raw".')
    if (!body.accountId || typeof body.accountId !== 'string') return badRequest('Provide the target "accountId".')

    const [account] = await db.select({ id: emailAccounts.id }).from(emailAccounts)
      .where(and(eq(emailAccounts.id, body.accountId), eq(emailAccounts.ownerUserId, actor.id))).limit(1)
    if (!account) return badRequest('That mailbox account does not belong to this workspace.')

    if (typeof body.folder === 'string' && !FOLDERS.includes(body.folder as never)) {
      return badRequest(`Unknown folder "${body.folder}".`)
    }

    const budget = await checkRateLimit(actor.id, AI_RATE_RULES.ingest)
    if (!budget.ok) return rateLimitResponse(budget, 'manual message ingestion')

    const { ingestRawEml } = await import('@/lib/email-intelligence/pipeline')
    const outcome = await ingestRawEml({
      ownerUserId: actor.id,
      actorEmail: actor.email,
      accountId: body.accountId,
      raw: body.raw,
      source: 'manual',
      folder: typeof body.folder === 'string' ? body.folder : undefined,
    })
    return json({ outcome }, { status: outcome.inserted ? 201 : 200 })
  } catch (error) {
    return serverError('Unable to ingest the message.', error)
  }
}

// Each request runs in its own organisation context (see lib/db/tenant-context.ts).
export const GET = withTenant(handleGET)
export const POST = withTenant(handlePOST)
