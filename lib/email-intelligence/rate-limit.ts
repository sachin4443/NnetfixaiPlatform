import { sql } from 'drizzle-orm'
import { db } from '@/lib/db/index'
import { json } from './api'
import { ensureEmailIntelligenceSchema } from './ddl'

/**
 * Fixed-window per-user rate limits for the AI-consuming endpoints.
 *
 * Every request atomically increments a Postgres counter keyed by
 * (user, action, window). Check and increment happen in one statement, so
 * concurrent requests cannot slip through together, and the budget holds
 * across serverless instances — unlike an in-memory bucket that resets on
 * every cold start.
 */

export type RateLimitRule = {
  action: string
  limit: number
  windowMs: number
}

const HOUR = 60 * 60 * 1000

export const AI_RATE_RULES = {
  /** Grounded Q&A: embedding retrieval plus a full generation. */
  ask: { action: 'ask', limit: 30, windowMs: HOUR },
  /** Bulk import: up to 250 messages, each potentially AI-analysed. */
  import: { action: 'import', limit: 10, windowMs: HOUR },
  /** Knowledge test retrieval: one embedding call per query. */
  knowledgeQuery: { action: 'knowledge_query', limit: 60, windowMs: HOUR },
  /** Manual single-message ingestion. */
  ingest: { action: 'ingest', limit: 60, windowMs: HOUR },
  /** Reprocessing reruns the full AI pipeline for one message. */
  reprocess: { action: 'reprocess', limit: 30, windowMs: HOUR },
  /** Reply drafting and editing: one LLM call each. */
  reply: { action: 'reply', limit: 60, windowMs: HOUR },
  /** NL search planning plus semantic embedding. */
  searchAi: { action: 'search_ai', limit: 120, windowMs: HOUR },
} satisfies Record<string, RateLimitRule>

export type RateLimitOutcome = {
  ok: boolean
  remaining: number
  retryAfterSeconds: number
}

export async function checkRateLimit(ownerUserId: string, rule: RateLimitRule): Promise<RateLimitOutcome> {
  await ensureEmailIntelligenceSchema()
  const windowStart = Math.floor(Date.now() / rule.windowMs)
  const key = `${ownerUserId}:${rule.action}:${windowStart}`
  const result = await db.execute(sql`
    INSERT INTO email_rate_limits (bucket_key, hits)
    VALUES (${key}, 1)
    ON CONFLICT (bucket_key) DO UPDATE SET hits = email_rate_limits.hits + 1, updated_at = now()
    RETURNING hits
  `)
  const hits = Number((result.rows?.[0] as { hits?: number } | undefined)?.hits ?? 1)

  // Opportunistic cleanup so expired windows cannot accumulate without bound.
  if (windowStart % 97 === 0) {
    await db.execute(sql`DELETE FROM email_rate_limits WHERE updated_at < now() - interval '2 days'`).catch(() => undefined)
  }

  const windowEndsAt = (windowStart + 1) * rule.windowMs
  return {
    ok: hits <= rule.limit,
    remaining: Math.max(0, rule.limit - hits),
    retryAfterSeconds: Math.max(1, Math.ceil((windowEndsAt - Date.now()) / 1000)),
  }
}

/** Standard 429 response with a Retry-After header the client can honour. */
export function rateLimitResponse(outcome: RateLimitOutcome, label: string) {
  return json(
    {
      error: `Rate limit reached for ${label}. Try again in ${outcome.retryAfterSeconds}s.`,
      retryAfterSeconds: outcome.retryAfterSeconds,
    },
    { status: 429, headers: { 'Retry-After': String(outcome.retryAfterSeconds) } },
  )
}
