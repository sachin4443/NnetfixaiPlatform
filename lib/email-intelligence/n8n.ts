import 'server-only'
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import { eq } from 'drizzle-orm'
import { db } from '@/lib/db/index'
import { emailN8nConfig, emailWorkflowRuns } from '@/lib/db/schema'
import { decrypt, encrypt } from './credentials'
import { assertPublicHost } from './imap-sync'

export const N8N_EVENTS = [
  { id: 'email.received', label: 'Email received', description: 'A new message was synced or imported.' },
  { id: 'email.classified', label: 'Email classified', description: 'Category, priority and company were assigned.' },
  { id: 'security.alert', label: 'Security alert', description: 'Phishing, malware or DLP risk detected.' },
  { id: 'task.created', label: 'Task created', description: 'An action item or deadline was extracted.' },
  { id: 'sync.completed', label: 'Sync completed', description: 'A mailbox sync run finished.' },
] as const

export type N8nEvent = (typeof N8N_EVENTS)[number]['id'] | 'test.ping'
export const N8N_EVENT_IDS = N8N_EVENTS.map((event) => event.id) as string[]

/** Inbound actions n8n may request. None of them send email: replies land as drafts awaiting approval. */
export const N8N_CALLBACK_ACTIONS = ['classify', 'create_task', 'draft_reply', 'ack'] as const
export type N8nCallbackAction = (typeof N8N_CALLBACK_ACTIONS)[number]

const SIGNATURE_TOLERANCE_MS = 5 * 60 * 1000
const DELIVERY_TIMEOUT_MS = 10_000

export function generateSigningSecret() {
  return `nfx_whsec_${randomBytes(24).toString('base64url')}`
}

export function sealSecret(secret: string) {
  return encrypt(secret)
}

export function sign(secret: string, timestamp: string, body: string) {
  return `sha256=${createHmac('sha256', secret).update(`${timestamp}.${body}`).digest('hex')}`
}

export function verifySignature(secret: string, timestamp: string | null, body: string, signature: string | null) {
  if (!timestamp || !signature) return false
  const ts = Number(timestamp)
  if (!Number.isFinite(ts) || Math.abs(Date.now() - ts) > SIGNATURE_TOLERANCE_MS) return false
  const expected = Buffer.from(sign(secret, timestamp, body))
  const received = Buffer.from(signature)
  return expected.length === received.length && timingSafeEqual(expected, received)
}

export function webhookUrlOf(config: { baseUrl: string; webhookPath: string }) {
  const base = config.baseUrl.trim().replace(/\/+$/, '')
  const path = config.webhookPath.trim().replace(/^\/+/, '')
  return base && path ? `${base}/${path}` : ''
}

export async function loadN8nConfig(ownerUserId: string) {
  const [config] = await db.select().from(emailN8nConfig).where(eq(emailN8nConfig.ownerUserId, ownerUserId)).limit(1)
  return config ?? null
}

export function openSecret(config: { signingSecretRef: string | null } | null) {
  return config?.signingSecretRef ? decrypt(config.signingSecretRef) : null
}

type DispatchInput = {
  ownerUserId: string
  event: N8nEvent
  data: Record<string, unknown>
  messageId?: string | null
  accountId?: string | null
  /** Bypass the enabled + subscribed checks (used by the test button). */
  force?: boolean
}

export type DispatchResult =
  | { delivered: true; runId: string; httpStatus: number; durationMs: number; executionId: string | null }
  | { delivered: false; runId: string | null; error: string; httpStatus?: number; skipped?: boolean }

/**
 * Posts a signed event to the owner's n8n Webhook node and records the run.
 * Delivery failures are logged, never thrown, so automation can never break
 * sync or ingestion.
 */
export async function dispatchN8nEvent(input: DispatchInput): Promise<DispatchResult> {
  const config = await loadN8nConfig(input.ownerUserId)
  if (!config) return { delivered: false, runId: null, error: 'n8n is not configured.', skipped: true }
  if (!input.force && (!config.enabled || !config.events.includes(input.event))) {
    return { delivered: false, runId: null, error: 'Event not subscribed.', skipped: true }
  }
  const url = webhookUrlOf(config)
  const secret = openSecret(config)
  if (!url || !secret) return { delivered: false, runId: null, error: 'Webhook URL or signing secret is missing.' }

  const deliveryId = randomBytes(12).toString('hex')
  const body = JSON.stringify({
    id: deliveryId,
    event: input.event,
    occurredAt: new Date().toISOString(),
    source: 'netfix-v-intel-mail',
    data: input.data,
  })
  const timestamp = String(Date.now())
  const started = Date.now()
  let httpStatus: number | undefined
  let executionId: string | null = null
  let error: string | null = null

  try {
    const parsed = new URL(url)
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') throw new Error('Webhook URL must use http or https.')
    await assertPublicHost(parsed.hostname)
    const response = await fetch(parsed, {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(DELIVERY_TIMEOUT_MS),
      headers: {
        'content-type': 'application/json',
        'x-netfix-event': input.event,
        'x-netfix-delivery': deliveryId,
        'x-netfix-timestamp': timestamp,
        'x-netfix-signature': sign(secret, timestamp, body),
      },
      body,
    })
    httpStatus = response.status
    const text = await response.text().catch(() => '')
    try {
      const parsedBody = JSON.parse(text) as { executionId?: unknown }
      if (parsedBody && typeof parsedBody.executionId === 'string') executionId = parsedBody.executionId.slice(0, 120)
    } catch {}
    if (!response.ok) error = `n8n responded ${response.status}${text ? `: ${text.slice(0, 200)}` : ''}`
  } catch (cause) {
    error = cause instanceof Error ? (cause.name === 'TimeoutError' ? 'n8n did not respond within 10 seconds.' : cause.message) : 'Delivery failed.'
  }

  const durationMs = Date.now() - started
  const status = error ? 'failed' : 'delivered'
  const [run] = await db.insert(emailWorkflowRuns).values({
    ownerUserId: input.ownerUserId,
    event: input.event,
    direction: 'outbound',
    status,
    messageId: input.messageId ?? null,
    accountId: input.accountId ?? null,
    executionId,
    httpStatus: httpStatus ?? null,
    durationMs,
    payload: { deliveryId, keys: Object.keys(input.data) },
    error: error?.slice(0, 500) ?? null,
  }).returning({ id: emailWorkflowRuns.id })
  await db.update(emailN8nConfig).set({ lastDeliveryAt: new Date(), lastDeliveryStatus: status })
    .where(eq(emailN8nConfig.ownerUserId, input.ownerUserId))

  return error
    ? { delivered: false, runId: run?.id ?? null, error, httpStatus }
    : { delivered: true, runId: run!.id, httpStatus: httpStatus ?? 200, durationMs, executionId }
}
