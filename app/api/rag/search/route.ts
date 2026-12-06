import { embedMany } from 'ai'
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { apiAuthError, requireApiUser } from '@/lib/require-api-user'
import { db } from '@/lib/db/index'
import { ragDocumentChunks, ragDocuments } from '@/lib/db/schema'
import { and, eq, isNotNull, sql } from 'drizzle-orm'
import { withTenant } from '@/lib/db/tenant-context'

export const runtime = 'nodejs'
const MODEL = 'openai/text-embedding-3-small'
const searchSchema = z.object({ query: z.string().trim().min(1).max(2000), top_k: z.number().int().min(1).max(20).optional() })

async function handlePOST(request: Request) {
  const sessionUser = await requireApiUser(request)
  if (!sessionUser) return apiAuthError(request)
  // Workspace-scoped user: members work on the owner's documents, within their rights.
  const session = { user: sessionUser }
  const parsed = searchSchema.safeParse(await request.json())
  if (!parsed.success) return NextResponse.json({ error: 'Enter a search query up to 2,000 characters.' }, { status: 400 })
  try {
    const { embeddings } = await embedMany({ model: MODEL, values: [parsed.data.query] })
    const queryVector = JSON.stringify(embeddings[0])
    const distance = sql` ${ragDocumentChunks.embedding} <=> ${queryVector}::vector `
    const results = await db
      .select({
        document_id: ragDocumentChunks.documentId,
        title: ragDocuments.title,
        original_filename: ragDocuments.originalFilename,
        chunk_index: ragDocumentChunks.chunkIndex,
        section_title: ragDocumentChunks.sectionTitle,
        chunk_text: ragDocumentChunks.chunkText,
        similarity: sql<number>`(1 - (${distance}))::float8`,
      })
      .from(ragDocumentChunks)
      .innerJoin(ragDocuments, and(
        eq(ragDocuments.id, ragDocumentChunks.documentId),
        eq(ragDocuments.userId, ragDocumentChunks.userId),
      ))
      .where(and(
        eq(ragDocumentChunks.userId, session.user.id),
        isNotNull(ragDocumentChunks.embedding),
      ))
      .orderBy(distance)
      .limit(parsed.data.top_k ?? 8)
    return NextResponse.json({ results })
  } catch (error) {
    console.error('[v0] RAG vector search failed:', error)
    return NextResponse.json({ error: 'Vector search is temporarily unavailable. Try again shortly.' }, { status: 503 })
  }
}

// Each request runs in its own organisation context (see lib/db/tenant-context.ts).
export const POST = withTenant(handlePOST)
