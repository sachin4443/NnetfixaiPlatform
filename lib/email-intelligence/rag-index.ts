import { embedMany } from 'ai'
import { and, desc, eq, inArray, isNotNull, sql } from 'drizzle-orm'
import { db } from '@/lib/db/index'
import { emailKnowledgeChunks, emailMessages } from '@/lib/db/schema'
import { EMBEDDING_MODEL, ROLE_CATEGORY_ACCESS, canonicalNotificationRole } from './constants'
import { chunkText } from './text'

export type IndexableEmail = {
  messageId: string
  ownerUserId: string
  accountId: string
  companyId: string | null
  threadUuid: string | null
  subject: string
  sender: string
  senderName: string
  recipients: string[]
  receivedAt: Date
  bodyText: string
  category: string
  department: string
  confidentiality: string
  securityStatus: string
  summaryText?: string
  attachmentText?: string
}

/**
 * Builds the searchable knowledge record for one email. Subject, participants,
 * summary, body and attachment text are indexed as separate labelled sections so
 * a retrieval hit can say which part of the email it came from.
 */
function buildSections(email: IndexableEmail): { label: string; text: string }[] {
  const sections: { label: string; text: string }[] = []
  const header = `Subject: ${email.subject}\nFrom: ${email.senderName ? `${email.senderName} <${email.sender}>` : email.sender}\nTo: ${email.recipients.join(', ')}\nDate: ${email.receivedAt.toISOString()}\nCategory: ${email.category}\nDepartment: ${email.department}`
  sections.push({ label: 'header', text: header })
  if (email.summaryText?.trim()) sections.push({ label: 'summary', text: `AI summary: ${email.summaryText.trim()}` })
  if (email.bodyText.trim()) sections.push({ label: 'body', text: email.bodyText.trim() })
  if (email.attachmentText?.trim()) sections.push({ label: 'attachment', text: `Attachment content: ${email.attachmentText.trim()}` })
  return sections
}

/**
 * Indexes one email into the email knowledge layer. Re-indexing replaces the
 * previous chunks for that message, so the index never accumulates duplicates.
 */
export async function indexEmailKnowledge(email: IndexableEmail): Promise<number> {
  const sections = buildSections(email)
  const pieces: { label: string; text: string }[] = []
  for (const section of sections) {
    const chunks = chunkText(section.text, 1200, 150)
    for (const chunk of chunks) pieces.push({ label: section.label, text: chunk })
    if (pieces.length >= 40) break
  }
  if (!pieces.length) return 0

  let embeddings: number[][]
  try {
    const result = await embedMany({ model: EMBEDDING_MODEL, values: pieces.map((p) => p.text) })
    embeddings = result.embeddings
  } catch (error) {
    console.error('[v0] Email embedding failed:', error instanceof Error ? error.message : error)
    return 0
  }

  await db.delete(emailKnowledgeChunks).where(and(
    eq(emailKnowledgeChunks.messageId, email.messageId),
    eq(emailKnowledgeChunks.ownerUserId, email.ownerUserId),
  ))
  await db.insert(emailKnowledgeChunks).values(pieces.map((piece, index) => ({
    ownerUserId: email.ownerUserId,
    messageId: email.messageId,
    threadUuid: email.threadUuid,
    accountId: email.accountId,
    companyId: email.companyId,
    chunkIndex: index,
    sectionLabel: piece.label,
    chunkText: piece.text,
    embedding: embeddings[index],
    category: email.category,
    department: email.department,
    confidentiality: email.confidentiality,
    securityStatus: email.securityStatus,
  })))
  return pieces.length
}

export async function removeEmailKnowledge(ownerUserId: string, messageId: string): Promise<void> {
  await db.delete(emailKnowledgeChunks).where(and(
    eq(emailKnowledgeChunks.ownerUserId, ownerUserId),
    eq(emailKnowledgeChunks.messageId, messageId),
  ))
}

/**
 * Categories this role may retrieve. The RAG layer inherits the same access
 * rules as the original email, so a semantic query can never surface a
 * Restricted or Legally privileged email to a role that may not read it.
 */
export function accessibleCategories(role: string | null | undefined): string[] | '*' {
  const list = ROLE_CATEGORY_ACCESS[canonicalNotificationRole(role)] ?? ROLE_CATEGORY_ACCESS.Employee
  return list.length === 1 && list[0] === '*' ? '*' : list
}

export type EmailSearchHit = {
  messageId: string
  chunkId: string
  sectionLabel: string
  chunkText: string
  similarity: number
  subject: string
  sender: string
  senderName: string
  receivedAt: Date
  category: string
  department: string
  confidentiality: string
  securityStatus: string
  companyId: string | null
  companyName: string | null
  accountEmail: string | null
}

/**
 * Permission-scoped semantic search over the email knowledge layer.
 * `allowedCategories: '*'` means no category restriction (Super Admin / CEO / Admin).
 */
export async function searchEmailKnowledge(input: {
  ownerUserId: string
  query: string
  allowedCategories: string[] | '*'
  topK?: number
  companyId?: string | null
  category?: string | null
  department?: string | null
  dateFrom?: Date | null
  dateTo?: Date | null
}): Promise<EmailSearchHit[]> {
  const topK = Math.min(Math.max(input.topK ?? 8, 1), 25)
  let queryVector: string
  try {
    const { embeddings } = await embedMany({ model: EMBEDDING_MODEL, values: [input.query] })
    queryVector = JSON.stringify(embeddings[0])
  } catch (error) {
    console.error('[v0] Email search embedding failed:', error instanceof Error ? error.message : error)
    return []
  }

  const conditions = [
    eq(emailKnowledgeChunks.ownerUserId, input.ownerUserId),
    isNotNull(emailKnowledgeChunks.embedding),
  ]
  if (input.allowedCategories !== '*') {
    conditions.push(inArray(emailKnowledgeChunks.category, input.allowedCategories.length ? input.allowedCategories : ['Uncategorized']))
  }
  if (input.companyId) conditions.push(eq(emailKnowledgeChunks.companyId, input.companyId))
  if (input.category) conditions.push(eq(emailKnowledgeChunks.category, input.category))
  if (input.department) conditions.push(eq(emailKnowledgeChunks.department, input.department))
  if (input.dateFrom) conditions.push(sql`${emailMessages.receivedAt} >= ${input.dateFrom}`)
  if (input.dateTo) conditions.push(sql`${emailMessages.receivedAt} <= ${input.dateTo}`)

  const distance = sql`${emailKnowledgeChunks.embedding} <=> ${queryVector}::vector`
  const rows = await db.select({
    messageId: emailKnowledgeChunks.messageId,
    chunkId: emailKnowledgeChunks.id,
    sectionLabel: emailKnowledgeChunks.sectionLabel,
    chunkText: emailKnowledgeChunks.chunkText,
    similarity: sql<number>`(1 - (${distance}))::float8`,
    subject: emailMessages.subject,
    sender: emailMessages.sender,
    senderName: emailMessages.senderName,
    receivedAt: emailMessages.receivedAt,
    category: emailMessages.category,
    department: emailMessages.department,
    confidentiality: emailKnowledgeChunks.confidentiality,
    securityStatus: emailMessages.securityStatus,
    companyId: emailMessages.companyId,
    accountEmail: sql<string | null>`(select email_address from email_accounts where id = ${emailMessages.accountId} limit 1)`,
  })
    .from(emailKnowledgeChunks)
    .innerJoin(emailMessages, and(
      eq(emailMessages.id, emailKnowledgeChunks.messageId),
      eq(emailMessages.ownerUserId, emailKnowledgeChunks.ownerUserId),
    ))
    .where(and(...conditions, sql`${emailMessages.isDeleted} = false`))
    .orderBy(distance)
    .limit(topK)

  return rows.map((row) => ({ ...row, companyName: null }))
}

/** Keyword search used when embeddings are unavailable or for exact-term filters. */
export async function keywordSearchEmails(input: {
  ownerUserId: string
  term: string
  allowedCategories: string[] | '*'
  limit?: number
  companyId?: string | null
  category?: string | null
  department?: string | null
  dateFrom?: Date | null
  dateTo?: Date | null
  folder?: string | null
  hasAttachment?: boolean | null
  actionRequired?: boolean | null
  securityStatus?: string | null
  unreadOnly?: boolean
}) {
  const limit = Math.min(Math.max(input.limit ?? 50, 1), 200)
  const conditions = [eq(emailMessages.ownerUserId, input.ownerUserId), eq(emailMessages.isDeleted, false)]
  if (input.term.trim()) {
    const needle = `%${input.term.trim().toLowerCase()}%`
    conditions.push(sql`(lower(${emailMessages.subject}) like ${needle} or lower(${emailMessages.bodyText}) like ${needle} or lower(${emailMessages.sender}) like ${needle} or lower(${emailMessages.senderName}) like ${needle} or lower(${emailMessages.preview}) like ${needle})`)
  }
  if (input.allowedCategories !== '*') {
    conditions.push(inArray(emailMessages.category, input.allowedCategories.length ? input.allowedCategories : ['Uncategorized']))
  }
  if (input.companyId) conditions.push(eq(emailMessages.companyId, input.companyId))
  if (input.category) conditions.push(eq(emailMessages.category, input.category))
  if (input.department) conditions.push(eq(emailMessages.department, input.department))
  if (input.folder) conditions.push(eq(emailMessages.folder, input.folder))
  if (input.securityStatus) conditions.push(eq(emailMessages.securityStatus, input.securityStatus))
  if (input.hasAttachment === true) conditions.push(eq(emailMessages.hasAttachments, true))
  if (input.hasAttachment === false) conditions.push(eq(emailMessages.hasAttachments, false))
  if (input.actionRequired === true) conditions.push(eq(emailMessages.needsReview, true))
  if (input.unreadOnly) conditions.push(eq(emailMessages.isRead, false))
  if (input.dateFrom) conditions.push(sql`${emailMessages.receivedAt} >= ${input.dateFrom}`)
  if (input.dateTo) conditions.push(sql`${emailMessages.receivedAt} <= ${input.dateTo}`)

  return db.select({
    id: emailMessages.id,
    accountId: emailMessages.accountId,
    companyId: emailMessages.companyId,
    threadUuid: emailMessages.threadUuid,
    sender: emailMessages.sender,
    senderName: emailMessages.senderName,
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
  })
    .from(emailMessages)
    .where(and(...conditions))
    .orderBy(desc(emailMessages.receivedAt))
    .limit(limit)
}

export async function knowledgeStats(ownerUserId: string) {
  const [row] = await db.select({
    chunks: sql<number>`count(*)::int`,
    embedded: sql<number>`count(*) filter (where ${emailKnowledgeChunks.embedding} is not null)::int`,
    messages: sql<number>`count(distinct ${emailKnowledgeChunks.messageId})::int`,
  }).from(emailKnowledgeChunks).where(eq(emailKnowledgeChunks.ownerUserId, ownerUserId))
  return row ?? { chunks: 0, embedded: 0, messages: 0 }
}
