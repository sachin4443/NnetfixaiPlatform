import 'server-only'
import { embedMany } from 'ai'
import { sql } from 'drizzle-orm'
import { db } from '@/lib/db/index'

/**
 * RAG knowledge base helpers. Meaning (vector) search needs an embedding
 * service (AI Gateway key or Vercel OIDC token); without one, or when it
 * fails, passages are found with Postgres full-text search instead, so the
 * knowledge base works on any server.
 */
export const EMBEDDING_MODEL = 'openai/text-embedding-3-small'

export function embeddingsConfigured() {
  return Boolean(process.env.AI_GATEWAY_API_KEY || process.env.VERCEL_OIDC_TOKEN) && process.env.RAG_EMBEDDINGS !== 'off'
}

/** Embeddings for the texts, or null when no service is set up or it failed. */
export async function tryEmbed(values: string[]): Promise<number[][] | null> {
  if (!embeddingsConfigured() || !values.length) return null
  try {
    const { embeddings } = await embedMany({ model: EMBEDDING_MODEL, values })
    return embeddings
  } catch (error) {
    console.error('RAG embeddings unavailable, using keyword search:', (error as Error).message)
    return null
  }
}

export type Passage = {
  document_id: string
  title: string
  original_filename: string
  chunk_index: number
  section_title: string | null
  chunk_text: string
  similarity: number
}

/** Words of a question as an OR full-text query ("when is the appeal due" → appeal | due). */
export function keywordQuery(text: string) {
  const words = [...new Set((text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).filter((w) => w.length > 1))].slice(0, 30)
  return words.join(' | ')
}

/** Passages ranked by full-text match; similarity is the share of the question's words found. */
export async function keywordSearch(owner: string, question: string, limit: number): Promise<Passage[]> {
  const query = keywordQuery(question)
  if (!query) return []
  const { rows } = await db.execute(sql`
    with q as (select to_tsquery('english', ${query}) as tsq,
                      greatest(1, numnode(to_tsquery('english', ${query})) / 2 + 1) as terms)
    select c.document_id, d.title, d.original_filename, c.chunk_index, c.section_title, c.chunk_text,
           ts_rank_cd(to_tsvector('english', c.chunk_text), q.tsq, 32)::float8 as rank,
           (select count(*) from unnest(tsvector_to_array(to_tsvector('english', c.chunk_text))) w
              where w = any(tsvector_to_array(to_tsvector('english', ${question}))))::float8 / q.terms as coverage
    from rag_document_chunks c
    join rag_documents d on d.id = c.document_id and d.user_id = c.user_id
    cross join q
    where c.user_id = ${owner} and numnode(q.tsq) > 0 and to_tsvector('english', c.chunk_text) @@ q.tsq
    order by coverage desc, rank desc
    limit ${limit}`)
  return (rows as Array<Passage & { rank: number; coverage: number }>).map(({ rank: _rank, coverage, ...row }) => ({
    ...row,
    similarity: Math.min(1, Math.round(coverage * 100) / 100),
  }))
}
