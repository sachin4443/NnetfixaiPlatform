import 'server-only'
import { pool } from '@/lib/db/index'
import { oncePerDatabase } from '@/lib/db/tenant-context'
import { embedValues, embeddingModelId, embeddingsAvailable } from './provider'

/**
 * Vectors for knowledge-base passages that have none, or that came from
 * another model (after switching between the gateway and a private model).
 * Runs in batches from the scheduler tick and from the knowledge-base screen;
 * until it has run, those passages are found by keyword search.
 */

const LEGACY_MODEL = 'openai/text-embedding-3-small'
const ensured = new Map<string, Promise<void>>()

export function ensureEmbeddingColumns() {
  return oncePerDatabase(ensured, async () => {
    await pool.query('ALTER TABLE rag_document_chunks ADD COLUMN IF NOT EXISTS embedding_model text')
    await pool.query(`UPDATE rag_document_chunks SET embedding_model = '${LEGACY_MODEL}' WHERE embedding IS NOT NULL AND embedding_model IS NULL`)
  })
}

export async function embeddingCoverage(ownerUserId?: string) {
  await ensureEmbeddingColumns()
  const model = embeddingModelId()
  const { rows } = await pool.query<{ total: number; current: number }>(
    `SELECT count(*)::int AS total, count(*) FILTER (WHERE embedding IS NOT NULL AND embedding_model = $2)::int AS current
     FROM rag_document_chunks WHERE ($1::text IS NULL OR user_id = $1)`, [ownerUserId ?? null, model])
  return { model: embeddingsAvailable() ? model : null, total: rows[0]?.total ?? 0, embedded: rows[0]?.current ?? 0 }
}

/** Embeds up to `limit` passages of the current database; returns how many were done. */
export async function backfillEmbeddings(options: { ownerUserId?: string; limit?: number } = {}) {
  if (!embeddingsAvailable()) return { done: 0, remaining: null as number | null, error: 'No embedding model is configured.' }
  await ensureEmbeddingColumns()
  const model = embeddingModelId()
  const limit = Math.min(options.limit ?? 200, 2000)
  let done = 0
  let error: string | null = null
  while (done < limit) {
    const { rows } = await pool.query<{ id: string; chunk_text: string }>(
      `SELECT id, chunk_text FROM rag_document_chunks
       WHERE ($1::text IS NULL OR user_id = $1) AND (embedding IS NULL OR embedding_model IS DISTINCT FROM $2)
       ORDER BY created_at LIMIT $3`, [options.ownerUserId ?? null, model, Math.min(32, limit - done)])
    if (!rows.length) break
    try {
      const vectors = await embedValues(rows.map((row) => row.chunk_text.slice(0, 8000)))
      for (let index = 0; index < rows.length; index += 1) {
        await pool.query('UPDATE rag_document_chunks SET embedding = $1::vector, embedding_model = $2 WHERE id = $3', [JSON.stringify(vectors[index]), model, rows[index]!.id])
      }
      done += rows.length
    } catch (failure) {
      error = (failure as Error).message.slice(0, 300)
      break
    }
  }
  const coverage = await embeddingCoverage(options.ownerUserId)
  return { done, remaining: coverage.total - coverage.embedded, error }
}
