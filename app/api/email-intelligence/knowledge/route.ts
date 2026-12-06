import { and, desc, eq, sql } from 'drizzle-orm'
import { db } from '@/lib/db/index'
import { emailKnowledgeChunks, emailMessages } from '@/lib/db/schema'
import { badRequest, canConfigure, forbidden, json, parseInteger, requireActor, serverError } from '@/lib/email-intelligence/api'
import { getSettings, writeAudit } from '@/lib/email-intelligence/audit'
import { ensureEmailIntelligenceSchema } from '@/lib/email-intelligence/ddl'
import { indexEmailKnowledge, knowledgeStats, removeEmailKnowledge, searchEmailKnowledge } from '@/lib/email-intelligence/rag-index'
import { recipientAddresses } from '@/lib/email-intelligence/text'
import { AI_RATE_RULES, checkRateLimit, rateLimitResponse } from '@/lib/email-intelligence/rate-limit'
import { withTenant } from '@/lib/db/tenant-context'

export const dynamic = 'force-dynamic'
export const maxDuration = 300

/**
 * GET /api/email-intelligence/knowledge
 * Email knowledge layer status: chunk counts, embedding coverage and a
 * permission-scoped test retrieval so an administrator can verify the index
 * actually returns what a role is allowed to see.
 */
async function handleGET(request: Request) {
  const context = await requireActor(request)
  if (!context.ok) return context.response
  const { actor } = context

  try {
    await ensureEmailIntelligenceSchema()
    const url = new URL(request.url)
    const stats = await knowledgeStats(actor.id)
    const testQuery = (url.searchParams.get('q') ?? '').trim()

    const bySection = await db.select({
      sectionLabel: emailKnowledgeChunks.sectionLabel,
      count: sql<number>`count(*)::int`,
    }).from(emailKnowledgeChunks).where(eq(emailKnowledgeChunks.ownerUserId, actor.id))
      .groupBy(emailKnowledgeChunks.sectionLabel).orderBy(desc(sql`count(*)`))

    const byCategory = await db.select({
      category: emailKnowledgeChunks.category,
      count: sql<number>`count(*)::int`,
      embedded: sql<number>`count(*) filter (where embedding is not null)::int`,
    }).from(emailKnowledgeChunks).where(eq(emailKnowledgeChunks.ownerUserId, actor.id))
      .groupBy(emailKnowledgeChunks.category).orderBy(desc(sql`count(*)`)).limit(40)

    const [unindexed] = await db.select({
      total: sql<number>`count(*)::int`,
    }).from(emailMessages).where(and(
      eq(emailMessages.ownerUserId, actor.id),
      eq(emailMessages.isDeleted, false),
      sql`not exists (select 1 from email_knowledge_chunks c where c.message_id = ${emailMessages.id})`,
    ))

    let testHits: unknown[] = []
    if (testQuery) {
      // The test retrieval calls the paid embedding API, so it gets its own budget.
      const budget = await checkRateLimit(actor.id, AI_RATE_RULES.knowledgeQuery)
      if (!budget.ok) return rateLimitResponse(budget, 'knowledge test queries')
      testHits = await searchEmailKnowledge({
        ownerUserId: actor.id, query: testQuery, allowedCategories: actor.allowedCategories, topK: 5,
      })
    }

    return json({
      stats,
      bySection,
      byCategory,
      unindexedMessages: unindexed?.total ?? 0,
      roleScope: actor.allowedCategories,
      testQuery: testQuery || null,
      testHits,
      canConfigure: canConfigure(actor),
    })
  } catch (error) {
    return serverError('Unable to load the knowledge layer status.', error)
  }
}

/**
 * POST /api/email-intelligence/knowledge
 * Re-indexes messages into the knowledge layer, or removes one message from it.
 * Restricted to configuration roles because it consumes embedding tokens.
 */
async function handlePOST(request: Request) {
  const context = await requireActor(request)
  if (!context.ok) return context.response
  const { actor } = context
  if (!canConfigure(actor)) return forbidden('Only Super Admin, Admin, CEO or IT Administrator may rebuild the email knowledge index.')

  try {
    await ensureEmailIntelligenceSchema()
    const body = await request.json().catch(() => null)
    if (!body) return badRequest('Provide a JSON body.')

    const settings = await getSettings(actor.id)
    if (!settings.ragIndexingEnabled) {
      return json({ error: 'RAG indexing is disabled in Email Intelligence settings.' }, { status: 409 })
    }

    // Remove one message from the index.
    if (typeof body.removeMessageId === 'string') {
      await removeEmailKnowledge(actor.id, body.removeMessageId)
      await writeAudit({
        ownerUserId: actor.id, actor, action: 'knowledge_removed', entityType: 'knowledge',
        entityId: body.removeMessageId, messageId: body.removeMessageId,
        summary: `Removed message ${body.removeMessageId} from the email knowledge index.`, request,
      })
      return json({ removed: true, messageId: body.removeMessageId })
    }

    const limit = parseInteger(String(body.limit ?? 100), 100, 500)
    const onlyMissing = body.onlyMissing !== false
    const messageId = typeof body.messageId === 'string' ? body.messageId : null

    const conditions = [eq(emailMessages.ownerUserId, actor.id), eq(emailMessages.isDeleted, false)]
    if (messageId) conditions.push(eq(emailMessages.id, messageId))
    if (onlyMissing && !messageId) {
      conditions.push(sql`not exists (select 1 from email_knowledge_chunks c where c.message_id = ${emailMessages.id})`)
    }

    const rows = await db.select().from(emailMessages)
      .where(and(...conditions))
      .orderBy(desc(emailMessages.receivedAt))
      .limit(limit)

    let indexed = 0
    let chunks = 0
    let failed = 0
    for (const message of rows) {
      // Never index a critical-threat message into the searchable knowledge layer.
      if (message.securityStatus === 'quarantined' || message.securityRiskScore >= 75) continue
      try {
        const count = await indexEmailKnowledge({
          messageId: message.id, ownerUserId: actor.id, accountId: message.accountId,
          companyId: message.companyId, threadUuid: message.threadUuid,
          subject: message.subject, sender: message.sender, senderName: message.senderName,
          recipients: recipientAddresses(message.recipients),
          receivedAt: message.receivedAt, bodyText: message.bodyText,
          category: message.category, department: message.department,
          confidentiality: 'Internal', securityStatus: message.securityStatus,
        })
        if (count > 0) { indexed++; chunks += count }
      } catch (error) {
        failed++
        console.error('[v0] Knowledge reindex failed for message:', error instanceof Error ? error.message : error)
      }
    }

    await writeAudit({
      ownerUserId: actor.id, actor, action: 'knowledge_reindexed', entityType: 'knowledge',
      summary: `Re-indexed ${indexed} message(s) into ${chunks} knowledge chunk(s); ${failed} failed.`,
      after: { indexed, chunks, failed, onlyMissing }, request,
    })
    return json({ scanned: rows.length, indexed, chunks, failed, stats: await knowledgeStats(actor.id) })
  } catch (error) {
    return serverError('Unable to rebuild the email knowledge index.', error)
  }
}

// Each request runs in its own organisation context (see lib/db/tenant-context.ts).
export const GET = withTenant(handleGET)
export const POST = withTenant(handlePOST)
