import { and, desc, eq, inArray } from 'drizzle-orm'
import { db } from '@/lib/db/index'
import { emailMessages, organizationMasterCompanies } from '@/lib/db/schema'
import { badRequest, json, parseBoolean, parseDate, parseInteger, requireActor, serverError } from '@/lib/email-intelligence/api'
import { ensureEmailIntelligenceSchema } from '@/lib/email-intelligence/ddl'
import { keywordSearchEmails, searchEmailKnowledge } from '@/lib/email-intelligence/rag-index'
import { planSearch } from '@/lib/email-intelligence/ai-engine'
import { getSettings } from '@/lib/email-intelligence/audit'
import { AI_RATE_RULES, checkRateLimit, rateLimitResponse } from '@/lib/email-intelligence/rate-limit'
import { withTenant } from '@/lib/db/tenant-context'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

/**
 * GET /api/email-intelligence/search
 * Hybrid search: SQL filters + keyword match + pgvector semantic retrieval,
 * merged and de-duplicated. When `nl=true` the question is first translated into
 * structured filters by the AI so "emails from Ravi about GST last quarter"
 * works without the user knowing the filter vocabulary.
 *
 * Both retrieval paths apply the caller's role-based category allowlist, so
 * semantic search cannot leak mail the user may not read.
 */
async function handleGET(request: Request) {
  const context = await requireActor(request)
  if (!context.ok) return context.response
  const { actor } = context

  try {
    await ensureEmailIntelligenceSchema()
    const url = new URL(request.url)
    const query = (url.searchParams.get('q') ?? '').trim()
    if (!query) return badRequest('Provide a search query in "q".')

    const limit = parseInteger(url.searchParams.get('limit'), 25, 100)
    const semantic = parseBoolean(url.searchParams.get('semantic'), true)
    const naturalLanguage = parseBoolean(url.searchParams.get('nl'))
    const companyId = url.searchParams.get('companyId')
    const accountId = url.searchParams.get('accountId')
    const explicitCategory = url.searchParams.get('category')
    const explicitDepartment = url.searchParams.get('department')
    const explicitFolder = url.searchParams.get('folder')
    const securityStatus = url.searchParams.get('securityStatus')
    const hasAttachment = url.searchParams.get('hasAttachment')
    let actionRequired = url.searchParams.get('actionRequired')
    const unreadOnly = parseBoolean(url.searchParams.get('unreadOnly'))
    let dateFrom = parseDate(url.searchParams.get('dateFrom'))
    let dateTo = parseDate(url.searchParams.get('dateTo'))
    let category = explicitCategory
    let department = explicitDepartment
    let senderContains: string | null = null
    let priority: string | null = url.searchParams.get('priority')
    let planExplanation: string | null = null

    // The NL planner and the semantic path call paid AI APIs, so they share one
    // per-user budget; plain keyword search stays unlimited.
    if (naturalLanguage || semantic) {
      const aiBudget = await checkRateLimit(actor.id, AI_RATE_RULES.searchAi)
      if (!aiBudget.ok) return rateLimitResponse(aiBudget, 'AI-assisted search')
    }

    // Natural-language planning fills only the filters the user did not set.
    if (naturalLanguage) {
      const settings = await getSettings(actor.id)
      if (settings.aiEnabled) {
        const plan = await planSearch({ question: query, today: new Date().toISOString().slice(0, 10), model: settings.aiModel || undefined })
        if (plan) {
          planExplanation = plan.explanation
          if (!category && plan.category) category = plan.category
          if (!department && plan.department) department = plan.department
          if (!dateFrom && plan.dateFrom) dateFrom = parseDate(plan.dateFrom)
          if (!dateTo && plan.dateTo) dateTo = parseDate(plan.dateTo)
          if (!priority && plan.priority) priority = plan.priority
          senderContains = plan.senderContains
          if (plan.actionRequiredOnly) actionRequired ??= 'true'
          if (plan.hasDeadlineOnly) actionRequired ??= 'true'
        }
      }
    }

    // A category the caller may not read is rejected rather than silently widened.
    if (category && actor.allowedCategories !== '*' && !actor.allowedCategories.includes(category)) {
      return json({ error: `Your role (${actor.role}) does not have access to ${category} correspondence.` }, { status: 403 })
    }

    const semanticQuery = query.replace(/\b(from|to|about|regarding|last|next|this|month|year|week|quarter|emails?|mails?|messages?)\b/gi, ' ').replace(/\s+/g, ' ').trim() || query

    const [semanticHits, keywordHits] = await Promise.all([
      semantic
        ? searchEmailKnowledge({
            ownerUserId: actor.id,
            query: semanticQuery,
            allowedCategories: actor.allowedCategories,
            topK: Math.min(limit, 15),
            companyId,
            category,
            department,
            dateFrom,
            dateTo,
          })
        : Promise.resolve([]),
      keywordSearchEmails({
        ownerUserId: actor.id,
        term: query,
        allowedCategories: actor.allowedCategories,
        limit,
        companyId,
        category,
        department,
        dateFrom,
        dateTo,
        folder: explicitFolder,
        securityStatus,
        hasAttachment: hasAttachment === null ? null : hasAttachment === 'true',
        actionRequired: actionRequired === null ? null : actionRequired === 'true',
        unreadOnly,
      }),
    ])

    // Sender filter from the NL plan is applied after retrieval because it may
    // be a partial name rather than an address.
    const filteredKeyword = senderContains
      ? keywordHits.filter((row) => `${row.sender} ${row.senderName}`.toLowerCase().includes(senderContains!.toLowerCase()))
      : keywordHits
    const filteredSemantic = senderContains
      ? semanticHits.filter((hit) => `${hit.sender} ${hit.senderName}`.toLowerCase().includes(senderContains!.toLowerCase()))
      : semanticHits

    if (priority) {
      const keep = (value: string) => value === priority
      const priorityKeyword = filteredKeyword.filter((row) => keep(row.priority))
      const priorityIds = new Set(priorityKeyword.map((row) => row.id))
      const merged = [
        ...priorityKeyword,
        ...filteredKeyword.filter((row) => !priorityIds.has(row.id)),
      ]
      return respond(merged, filteredSemantic, actor.id, limit, query, planExplanation, { priority })
    }

    return respond(filteredKeyword, filteredSemantic, actor.id, limit, query, planExplanation, {})
  } catch (error) {
    return serverError('Unable to search emails.', error)
  }
}

async function respond(
  keywordHits: Awaited<ReturnType<typeof keywordSearchEmails>>,
  semanticHits: Awaited<ReturnType<typeof searchEmailKnowledge>>,
  ownerUserId: string,
  limit: number,
  query: string,
  planExplanation: string | null,
  appliedFilters: Record<string, unknown>,
) {
  const semanticByMessage = new Map<string, { similarity: number; sectionLabel: string; chunkText: string }>()
  for (const hit of semanticHits) {
    const existing = semanticByMessage.get(hit.messageId)
    if (!existing || hit.similarity > existing.similarity) {
      semanticByMessage.set(hit.messageId, { similarity: hit.similarity, sectionLabel: hit.sectionLabel, chunkText: hit.chunkText })
    }
  }

  const keywordIds = new Set(keywordHits.map((row) => row.id))
  const semanticOnlyIds = [...semanticByMessage.keys()].filter((id) => !keywordIds.has(id))
  // The priority filter must also apply to semantic-only matches; otherwise
  // messages the keyword path excluded re-enter through the vector path.
  const priorityFilter = typeof appliedFilters.priority === 'string' ? appliedFilters.priority : null

  const semanticOnly = semanticOnlyIds.length
    ? await db.select({
        id: emailMessages.id, accountId: emailMessages.accountId, companyId: emailMessages.companyId,
        threadUuid: emailMessages.threadUuid, sender: emailMessages.sender, senderName: emailMessages.senderName,
        subject: emailMessages.subject, preview: emailMessages.preview, receivedAt: emailMessages.receivedAt,
        isRead: emailMessages.isRead, isStarred: emailMessages.isStarred, category: emailMessages.category,
        secondaryCategory: emailMessages.secondaryCategory, department: emailMessages.department,
        priority: emailMessages.priority, folder: emailMessages.folder, labels: emailMessages.labels,
        securityStatus: emailMessages.securityStatus, securityRiskScore: emailMessages.securityRiskScore,
        hasAttachments: emailMessages.hasAttachments, attachmentCount: emailMessages.attachmentCount,
        aiStatus: emailMessages.aiStatus, needsReview: emailMessages.needsReview,
      }).from(emailMessages)
        .where(and(
          eq(emailMessages.ownerUserId, ownerUserId),
          eq(emailMessages.isDeleted, false),
          inArray(emailMessages.id, semanticOnlyIds.slice(0, limit)),
          ...(priorityFilter ? [eq(emailMessages.priority, priorityFilter)] : []),
        ))
        .orderBy(desc(emailMessages.receivedAt))
    : []

  const combined = [...keywordHits, ...semanticOnly].slice(0, limit)
  const companyIds = [...new Set(combined.map((row) => row.companyId).filter((v): v is string => Boolean(v)))]
  const companies = companyIds.length
    ? await db.select({ id: organizationMasterCompanies.id, legalName: organizationMasterCompanies.legalName })
        .from(organizationMasterCompanies).where(inArray(organizationMasterCompanies.id, companyIds))
    : []
  const companyMap = new Map(companies.map((c) => [c.id, c.legalName]))

  const results = combined.map((row) => {
    const semanticMatch = semanticByMessage.get(row.id)
    return {
      ...row,
      companyName: row.companyId ? companyMap.get(row.companyId) ?? null : null,
      matchType: semanticMatch && keywordIds.has(row.id) ? 'hybrid' : semanticMatch ? 'semantic' : 'keyword',
      similarity: semanticMatch ? Number(semanticMatch.similarity.toFixed(4)) : null,
      matchedSection: semanticMatch?.sectionLabel ?? null,
      matchedExcerpt: semanticMatch?.chunkText.slice(0, 400) ?? null,
    }
  }).sort((a, b) => {
    // Hybrid matches first, then by semantic similarity, then by recency.
    const rank = (r: { matchType: string; similarity: number | null }) => r.matchType === 'hybrid' ? 0 : r.matchType === 'semantic' ? 1 : 2
    const difference = rank(a) - rank(b)
    if (difference !== 0) return difference
    if (a.similarity !== null && b.similarity !== null && a.similarity !== b.similarity) return b.similarity - a.similarity
    return b.receivedAt.getTime() - a.receivedAt.getTime()
  })

  const resultIds = new Set(results.map((row) => row.id))
  return json({
    query,
    planExplanation,
    appliedFilters,
    count: results.length,
    results,
    // Only surface semantic matches that survived every filter (priority included).
    semanticHits: semanticHits.filter((hit) => resultIds.has(hit.messageId)).slice(0, 10).map((hit) => ({
      messageId: hit.messageId, subject: hit.subject, sender: hit.sender,
      sectionLabel: hit.sectionLabel, similarity: Number(hit.similarity.toFixed(4)),
      excerpt: hit.chunkText.slice(0, 300),
    })),
  })
}

// Each request runs in its own organisation context (see lib/db/tenant-context.ts).
export const GET = withTenant(handleGET)
