import { desc, eq } from 'drizzle-orm'
import { db } from '@/lib/db/index'
import { emailN8nConfig, emailWorkflowRuns } from '@/lib/db/schema'
import { badRequest, canConfigure, forbidden, json, readJson, requireActor, serverError } from '@/lib/email-intelligence/api'
import { writeAudit } from '@/lib/email-intelligence/audit'
import { ensureEmailIntelligenceSchema } from '@/lib/email-intelligence/ddl'
import { N8N_EVENTS, N8N_EVENT_IDS, generateSigningSecret, loadN8nConfig, sealSecret, webhookUrlOf } from '@/lib/email-intelligence/n8n'
import { withTenant } from '@/lib/db/tenant-context'

export const dynamic = 'force-dynamic'

function callbackUrlOf(request: Request, ownerUserId: string) {
  const url = new URL('/api/email-intelligence/n8n/callback', request.url)
  url.searchParams.set('owner', ownerUserId)
  return url.toString()
}

/** GET /api/email-intelligence/n8n — configuration (secret never returned) plus recent runs. */
async function handleGET(request: Request) {
  const context = await requireActor(request)
  if (!context.ok) return context.response
  const { actor } = context
  try {
    await ensureEmailIntelligenceSchema()
    const config = await loadN8nConfig(actor.id)
    const runs = await db.select().from(emailWorkflowRuns).where(eq(emailWorkflowRuns.ownerUserId, actor.id))
      .orderBy(desc(emailWorkflowRuns.createdAt)).limit(25)
    return json({
      config: {
        enabled: config?.enabled ?? false,
        baseUrl: config?.baseUrl ?? '',
        webhookPath: config?.webhookPath ?? '',
        webhookUrl: config ? webhookUrlOf(config) : '',
        events: config?.events ?? [],
        secretSet: Boolean(config?.signingSecretRef),
        lastDeliveryAt: config?.lastDeliveryAt ?? null,
        lastDeliveryStatus: config?.lastDeliveryStatus ?? null,
      },
      callbackUrl: callbackUrlOf(request, actor.id),
      availableEvents: N8N_EVENTS,
      runs,
      canConfigure: canConfigure(actor),
    })
  } catch (error) {
    return serverError('Unable to load the n8n configuration.', error)
  }
}

type PutBody = { enabled?: boolean; baseUrl?: string; webhookPath?: string; events?: string[]; rotateSecret?: boolean }

/**
 * PUT /api/email-intelligence/n8n — saves the endpoint. A signing secret is
 * generated on first save or on rotation and returned exactly once.
 */
async function handlePUT(request: Request) {
  const context = await requireActor(request)
  if (!context.ok) return context.response
  const { actor } = context
  if (!canConfigure(actor)) return forbidden()
  const body = await readJson<PutBody>(request)
  if (!body) return badRequest('Invalid JSON body.')

  const baseUrl = (body.baseUrl ?? '').trim().replace(/\/+$/, '')
  const webhookPath = (body.webhookPath ?? '').trim().replace(/^\/+/, '')
  if (baseUrl) {
    try {
      const parsed = new URL(baseUrl)
      if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return badRequest('The n8n URL must start with https://.')
      if (parsed.username || parsed.password) return badRequest('Do not embed credentials in the n8n URL.')
    } catch {
      return badRequest('Enter a valid n8n instance URL, e.g. https://n8n.example.com.')
    }
  }
  if (webhookPath && !/^[\w\-/.]{1,200}$/.test(webhookPath)) return badRequest('The webhook path contains unsupported characters.')
  const events = Array.isArray(body.events) ? [...new Set(body.events.filter((event) => N8N_EVENT_IDS.includes(event)))] : []
  const enabled = Boolean(body.enabled)
  if (enabled && (!baseUrl || !webhookPath)) return badRequest('Provide the n8n URL and webhook path before enabling automation.')
  if (enabled && events.length === 0) return badRequest('Subscribe to at least one event before enabling automation.')

  try {
    await ensureEmailIntelligenceSchema()
    const existing = await loadN8nConfig(actor.id)
    let newSecret: string | null = null
    let signingSecretRef = existing?.signingSecretRef ?? null
    if (!signingSecretRef || body.rotateSecret) {
      newSecret = generateSigningSecret()
      signingSecretRef = sealSecret(newSecret)
      if (!signingSecretRef) return badRequest('BETTER_AUTH_SECRET is not set, so the signing secret cannot be sealed.')
    }

    const values = { enabled, baseUrl, webhookPath, events, signingSecretRef, updatedAt: new Date() }
    await db.insert(emailN8nConfig).values({ ownerUserId: actor.id, ...values })
      .onConflictDoUpdate({ target: emailN8nConfig.ownerUserId, set: values })

    await writeAudit({
      ownerUserId: actor.id, actor, action: 'n8n_configured', entityType: 'n8n', entityId: actor.id,
      summary: `${enabled ? 'Enabled' : 'Saved (disabled)'} n8n automation with ${events.length} event(s)${newSecret && existing?.signingSecretRef ? '; signing secret rotated' : ''}.`,
      before: existing ? { enabled: existing.enabled, events: existing.events, baseUrl: existing.baseUrl } : null,
      after: { enabled, events, baseUrl },
      request,
    })
    return json({ ok: true, signingSecret: newSecret })
  } catch (error) {
    return serverError('Unable to save the n8n configuration.', error)
  }
}

// Each request runs in its own organisation context (see lib/db/tenant-context.ts).
export const GET = withTenant(handleGET)
export const PUT = withTenant(handlePUT)
