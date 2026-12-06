import { apiAuthError } from '@/lib/require-api-user'
import { NextResponse, type NextRequest } from 'next/server'
import { resolveGstActor } from '@/lib/gst-intelligence/api-context'
import { ensureGstSchema } from '@/lib/gst-intelligence/ddl'
import { withTenant } from '@/lib/db/tenant-context'
import { actOnUpdate } from '@/lib/gst-intelligence/workflows'
import { optional, workflowError } from '@/lib/gst-intelligence/route-helpers'

export const dynamic = 'force-dynamic'

/** Verify source, reject or withdraw an update (Add right). */
async function handlePOST(request: NextRequest) {
  const actor = await resolveGstActor(request)
  if (!actor) return apiAuthError(request)
  await ensureGstSchema()
  const body = await request.json().catch(() => ({})) as Record<string, unknown>
  const queueId = optional(body.queueId)
  if (!queueId) return NextResponse.json({ error: 'Choose an update.' }, { status: 400 })
  const action = optional(body.action) ?? ''
  if (action === 'publish') return NextResponse.json({ error: 'Use the Publish action.' }, { status: 400 })
  try {
    return NextResponse.json(await actOnUpdate(actor, queueId, action, optional(body.note) ?? undefined))
  } catch (error) {
    return workflowError(error, 'update action')
  }
}

export const POST = withTenant(handlePOST)
