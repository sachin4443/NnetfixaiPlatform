import { and, eq, inArray } from 'drizzle-orm'
import { db } from '@/lib/db/index'
import { emailMessages } from '@/lib/db/schema'
import { badRequest, json, requireActor, serverError } from '@/lib/email-intelligence/api'
import { writeAudit, getSettings } from '@/lib/email-intelligence/audit'
import { ensureEmailIntelligenceSchema } from '@/lib/email-intelligence/ddl'
import { searchEmailKnowledge } from '@/lib/email-intelligence/rag-index'
import { answerFromEmails } from '@/lib/email-intelligence/ai-engine'
import { AI_RATE_RULES, checkRateLimit, rateLimitResponse } from '@/lib/email-intelligence/rate-limit'
import { withTenant } from '@/lib/db/tenant-context'

export const dynamic = 'force-dynamic'
export const maxDuration = 120

/**
 * POST /api/email-intelligence/ask
 * Grounded question answering over the email knowledge layer. Retrieval is
 * permission-scoped before generation, and every answer carries the message IDs
 * it was built from so a reviewer can open the source and verify the claim.
 */
async function handlePOST(request: Request) {
  const context = await requireActor(request)
  if (!context.ok) return context.response
  const { actor } = context

  try {
    await ensureEmailIntelligenceSchema()
    const body = await request.json().catch(() => null)
    const question = String(body?.question ?? '').trim()
    if (!question) return badRequest('Provide a "question".')
    if (question.length > 1000) return badRequest('Keep the question under 1000 characters.')

    const settings = await getSettings(actor.id)
    if (!settings.aiEnabled) {
      return json({ error: 'AI analysis is disabled in Email Intelligence settings, so grounded answers are unavailable. Use search instead.' }, { status: 409 })
    }

    const budget = await checkRateLimit(actor.id, AI_RATE_RULES.ask)
    if (!budget.ok) return rateLimitResponse(budget, 'grounded answers')

    const companyId = typeof body?.companyId === 'string' ? body.companyId : null
    const category = typeof body?.category === 'string' ? body.category : null
    if (category && actor.allowedCategories !== '*' && !actor.allowedCategories.includes(category)) {
      return json({ error: `Your role (${actor.role}) does not have access to ${category} correspondence.` }, { status: 403 })
    }

    const hits = await searchEmailKnowledge({
      ownerUserId: actor.id,
      query: question,
      allowedCategories: actor.allowedCategories,
      topK: 8,
      companyId,
      category,
      department: typeof body?.department === 'string' ? body.department : null,
    })

    if (!hits.length) {
      return json({
        answer: 'No emails within your authorized scope matched this question. Try broader wording, or check that the relevant mailbox has been imported and indexed.',
        citations: [], sources: [], grounded: true,
      })
    }

    // Hydrate the retrieved chunks with their message metadata for citation.
    const messageIds = [...new Set(hits.map((hit) => hit.messageId))]
    const messages = await db.select({
      id: emailMessages.id, subject: emailMessages.subject, sender: emailMessages.sender,
      senderName: emailMessages.senderName, receivedAt: emailMessages.receivedAt,
      category: emailMessages.category, department: emailMessages.department,
      companyId: emailMessages.companyId,
    }).from(emailMessages).where(and(
      eq(emailMessages.ownerUserId, actor.id),
      inArray(emailMessages.id, messageIds),
    ))
    const messageMap = new Map(messages.map((m) => [m.id, m]))

    const result = await answerFromEmails({
      question,
      model: settings.aiModel || undefined,
      hits: hits.map((hit) => ({
        messageId: hit.messageId,
        subject: hit.subject,
        sender: hit.senderName ? `${hit.senderName} <${hit.sender}>` : hit.sender,
        receivedAt: hit.receivedAt.toISOString().slice(0, 10),
        chunk: hit.chunkText,
        similarity: hit.similarity,
      })),
    })

    if (!result) {
      return json({ error: 'The AI provider did not return an answer. The matching emails are listed in "sources" so you can review them directly.' , sources: messageIds }, { status: 502 })
    }

    const sources = hits.map((hit) => {
      const message = messageMap.get(hit.messageId)
      return {
        messageId: hit.messageId,
        subject: message?.subject ?? hit.subject,
        sender: message?.sender ?? hit.sender,
        senderName: message?.senderName ?? hit.senderName,
        receivedAt: message?.receivedAt ?? hit.receivedAt,
        category: message?.category ?? hit.category,
        department: message?.department ?? hit.department,
        companyId: message?.companyId ?? null,
        sectionLabel: hit.sectionLabel,
        similarity: Number(hit.similarity.toFixed(4)),
        excerpt: hit.chunkText.slice(0, 400),
      }
    })

    await writeAudit({
      ownerUserId: actor.id, actor, action: 'email_searched', entityType: 'knowledge',
      summary: `Grounded email question: "${question.slice(0, 200)}" — ${sources.length} source(s) used.`,
      after: { question: question.slice(0, 500), sources: sources.map((s) => s.messageId) }, request,
    })

    return json({ answer: result.answer, citations: result.citations, sources, grounded: true, model: result.model })
  } catch (error) {
    return serverError('Unable to answer from the email knowledge base.', error)
  }
}

// Each request runs in its own organisation context (see lib/db/tenant-context.ts).
export const POST = withTenant(handlePOST)
