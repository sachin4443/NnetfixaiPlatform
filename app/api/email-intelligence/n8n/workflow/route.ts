import { NextResponse } from 'next/server'
import { requireActor, serverError } from '@/lib/email-intelligence/api'
import { ensureEmailIntelligenceSchema } from '@/lib/email-intelligence/ddl'
import { loadN8nConfig } from '@/lib/email-intelligence/n8n'
import { buildN8nWorkflow } from '@/lib/email-intelligence/n8n-workflow'
import { withTenant } from '@/lib/db/tenant-context'

export const dynamic = 'force-dynamic'

/** GET /api/email-intelligence/n8n/workflow — importable n8n workflow JSON, pre-wired to this workspace. */
async function handleGET(request: Request) {
  const context = await requireActor(request)
  if (!context.ok) return context.response
  try {
    await ensureEmailIntelligenceSchema()
    const config = await loadN8nConfig(context.actor.id)
    const callbackUrl = new URL('/api/email-intelligence/n8n/callback', request.url)
    callbackUrl.searchParams.set('owner', context.actor.id)
    const workflow = buildN8nWorkflow({ webhookPath: config?.webhookPath ?? 'netfix-mail', callbackUrl: callbackUrl.toString() })
    return new NextResponse(JSON.stringify(workflow, null, 2), {
      headers: {
        'content-type': 'application/json',
        'content-disposition': 'attachment; filename="netfix-v-intel-mail-n8n-workflow.json"',
        'cache-control': 'no-store',
      },
    })
  } catch (error) {
    return serverError('Unable to build the n8n workflow.', error)
  }
}

// Each request runs in its own organisation context (see lib/db/tenant-context.ts).
export const GET = withTenant(handleGET)
