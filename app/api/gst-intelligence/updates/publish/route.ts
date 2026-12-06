import { apiAuthError } from '@/lib/require-api-user'
import { NextResponse, type NextRequest } from 'next/server'
import { resolveGstActor } from '@/lib/gst-intelligence/api-context'
import { ensureGstSchema } from '@/lib/gst-intelligence/ddl'
import { withTenant } from '@/lib/db/tenant-context'
import { actOnUpdate } from '@/lib/gst-intelligence/workflows'
import { optional, workflowError } from '@/lib/gst-intelligence/route-helpers'

export const dynamic = 'force-dynamic'

/** Publish an approved update (Approve right): new document or version, amendments and search index. */
async function handlePOST(request: NextRequest) {
  const actor = await resolveGstActor(request)
  if (!actor) return apiAuthError(request)
  await ensureGstSchema()
  const body = await request.json().catch(() => ({})) as Record<string, unknown>
  const queueId = optional(body.queueId)
  if (!queueId) return NextResponse.json({ error: 'Choose an update.' }, { status: 400 })
  const action = 'publish'
  try {
    return NextResponse.json(await actOnUpdate(actor, queueId, action, optional(body.note) ?? undefined))
  } catch (error) {
    return workflowError(error, 'update action')
  }
}

export const POST = withTenant(handlePOST)
