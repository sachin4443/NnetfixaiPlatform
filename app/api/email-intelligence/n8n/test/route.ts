import { canConfigure, forbidden, json, requireActor, serverError } from '@/lib/email-intelligence/api'
import { writeAudit } from '@/lib/email-intelligence/audit'
import { ensureEmailIntelligenceSchema } from '@/lib/email-intelligence/ddl'
import { dispatchN8nEvent } from '@/lib/email-intelligence/n8n'
import { withTenant } from '@/lib/db/tenant-context'

export const dynamic = 'force-dynamic'

/** POST /api/email-intelligence/n8n/test — sends a signed `test.ping` to the configured Webhook node. */
async function handlePOST(request: Request) {
  const context = await requireActor(request)
  if (!context.ok) return context.response
  const { actor } = context
  if (!canConfigure(actor)) return forbidden()
  try {
    await ensureEmailIntelligenceSchema()
    const result = await dispatchN8nEvent({
      ownerUserId: actor.id,
      event: 'test.ping',
      force: true,
      data: { message: 'NETFIX V-INTEL MAIL connectivity test', requestedBy: actor.email },
    })
    await writeAudit({
      ownerUserId: actor.id, actor, action: 'workflow_dispatched', entityType: 'n8n', entityId: result.runId ?? actor.id,
      summary: result.delivered ? 'n8n test ping delivered.' : `n8n test ping failed: ${result.error}`, request,
    })
    return json(result, { status: result.delivered ? 200 : 502 })
  } catch (error) {
    return serverError('Unable to send the n8n test event.', error)
  }
}

// Each request runs in its own organisation context (see lib/db/tenant-context.ts).
export const POST = withTenant(handlePOST)
