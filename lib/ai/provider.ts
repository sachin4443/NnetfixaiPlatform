import 'server-only'
import { createOpenAICompatible } from '@ai-sdk/openai-compatible'
import type { EmbeddingModel, LanguageModel } from 'ai'

/**
 * One place that decides which AI the portal uses.
 *
 *   AI_PROVIDER=gateway  Vercel AI Gateway (AI_GATEWAY_API_KEY or VERCEL_OIDC_TOKEN).
 *   AI_PROVIDER=private  Your own OpenAI-compatible server — Ollama, vLLM, LM Studio,
 *                        LocalAI, Azure OpenAI in your tenancy — so documents never
 *                        leave your network:
 *                          AI_PRIVATE_BASE_URL         e.g. http://localhost:11434/v1
 *                          AI_PRIVATE_API_KEY          only if the server needs one
 *                          AI_PRIVATE_CHAT_MODEL       e.g. llama3.1:8b, qwen2.5:14b
 *                          AI_PRIVATE_EMBEDDING_MODEL  e.g. nomic-embed-text, bge-m3
 *   AI_PROVIDER=off      No AI calls at all; every feature answers from its
 *                        deterministic engines, keyword search and the portal guide.
 *
 * Without AI_PROVIDER: private when AI_PRIVATE_BASE_URL is set, else gateway when
 * a gateway credential is present, else off. Secrets are never returned by
 * aiStatus() — only the provider kind, model names and the private server's host.
 */

export type AiMode = 'gateway' | 'private' | 'off'

const GATEWAY_EMBEDDING = 'openai/text-embedding-3-small'
/** Width of the vector columns (pgvector). Narrower private embeddings are zero-padded, which keeps cosine similarity exact. */
export const VECTOR_DIMENSIONS = 1536

export function aiMode(): AiMode {
  const chosen = (process.env.AI_PROVIDER ?? '').trim().toLowerCase()
  if (chosen === 'off' || chosen === 'none') return 'off'
  if (chosen === 'private' || chosen === 'local') return process.env.AI_PRIVATE_BASE_URL ? 'private' : 'off'
  if (chosen === 'gateway') return gatewayCredential() ? 'gateway' : 'off'
  if (process.env.AI_PRIVATE_BASE_URL) return 'private'
  return gatewayCredential() ? 'gateway' : 'off'
}

function gatewayCredential() {
  return Boolean(process.env.AI_GATEWAY_API_KEY || process.env.VERCEL_OIDC_TOKEN)
}

let privateProvider: ReturnType<typeof createOpenAICompatible> | null = null
function privateAi() {
  if (!privateProvider) {
    privateProvider = createOpenAICompatible({
      name: 'private-ai',
      baseURL: process.env.AI_PRIVATE_BASE_URL!.replace(/\/+$/, ''),
      apiKey: process.env.AI_PRIVATE_API_KEY || undefined,
    })
  }
  return privateProvider
}

/** True when a chat model can be called (and the feature's own switch, e.g. HELP_ASSISTANT_AI, is not "off"). */
export function chatAvailable(featureSwitch?: string): boolean {
  if (featureSwitch && process.env[featureSwitch] === 'off') return false
  if (aiMode() === 'private') return Boolean(process.env.AI_PRIVATE_CHAT_MODEL)
  return aiMode() === 'gateway'
}

/**
 * The language model to pass to generateText / generateObject. With the
 * gateway the feature's own model id is used; with a private server every
 * feature uses AI_PRIVATE_CHAT_MODEL.
 */
export function chatModel(gatewayModelId: string): LanguageModel {
  if (aiMode() === 'private') return privateAi().chatModel(process.env.AI_PRIVATE_CHAT_MODEL || 'llama3.1')
  return gatewayModelId
}

/** Model name to record next to an answer ("private: llama3.1:8b"). */
export function chatModelLabel(gatewayModelId: string): string {
  return aiMode() === 'private' ? `private: ${process.env.AI_PRIVATE_CHAT_MODEL || 'llama3.1'}` : gatewayModelId
}

export function embeddingsAvailable(): boolean {
  if (process.env.RAG_EMBEDDINGS === 'off') return false
  if (aiMode() === 'private') return Boolean(process.env.AI_PRIVATE_EMBEDDING_MODEL)
  return aiMode() === 'gateway'
}

/** Identifier stored with each vector, so vectors of different models are never compared. */
export function embeddingModelId(): string {
  return aiMode() === 'private' ? `private:${process.env.AI_PRIVATE_EMBEDDING_MODEL}` : GATEWAY_EMBEDDING
}

export function embeddingModel(): EmbeddingModel {
  if (aiMode() === 'private') return privateAi().embeddingModel(process.env.AI_PRIVATE_EMBEDDING_MODEL!)
  return GATEWAY_EMBEDDING
}

/** Fits a vector into the column width: shorter ones are zero-padded; longer ones cannot be stored. */
export function fitVector(vector: number[], width = VECTOR_DIMENSIONS): number[] | null {
  if (vector.length === width) return vector
  if (vector.length > width) return null
  return [...vector, ...new Array<number>(width - vector.length).fill(0)]
}

export type AiStatus = {
  mode: AiMode
  chat: { available: boolean; model: string | null }
  embeddings: { available: boolean; model: string | null }
  privateServer: string | null
  note: string
}

/** What is configured (no keys, no full URLs with credentials). */
export function aiStatus(): AiStatus {
  const mode = aiMode()
  let host: string | null = null
  if (process.env.AI_PRIVATE_BASE_URL) {
    try { const url = new URL(process.env.AI_PRIVATE_BASE_URL); host = `${url.protocol}//${url.host}` } catch { host = 'invalid AI_PRIVATE_BASE_URL' }
  }
  const note = mode === 'off'
    ? 'No AI configured: answers come from the deterministic engines, keyword search and the portal guide. Set AI_GATEWAY_API_KEY, or AI_PRIVATE_BASE_URL with AI_PRIVATE_CHAT_MODEL for a private model.'
    : mode === 'private'
      ? 'Private AI: prompts and documents go only to your own model server.'
      : 'AI Gateway: prompts go to the gateway provider; documents stay in your database.'
  return {
    mode,
    chat: { available: chatAvailable(), model: mode === 'off' ? null : mode === 'private' ? process.env.AI_PRIVATE_CHAT_MODEL ?? null : 'per feature (gateway)' },
    embeddings: { available: embeddingsAvailable(), model: embeddingsAvailable() ? embeddingModelId() : null },
    privateServer: mode === 'private' ? host : null,
    note,
  }
}

/** Embeddings of the texts with the configured model, fitted to the vector column. Throws when unavailable. */
export async function embedValues(values: string[]): Promise<number[][]> {
  if (!embeddingsAvailable()) throw new Error('No embedding model is configured.')
  const { embedMany } = await import('ai')
  const { embeddings } = await embedMany({ model: embeddingModel(), values })
  return embeddings.map((vector) => {
    const fitted = fitVector(vector)
    if (!fitted) throw new Error(`The embedding model returns ${vector.length} dimensions; at most ${VECTOR_DIMENSIONS} can be stored.`)
    return fitted
  })
}
