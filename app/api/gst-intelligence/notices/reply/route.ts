import { apiAuthError } from '@/lib/require-api-user'
import { NextResponse, type NextRequest } from 'next/server'
import { resolveGstActor } from '@/lib/gst-intelligence/api-context'
import { ensureGstSchema } from '@/lib/gst-intelligence/ddl'
import { withTenant } from '@/lib/db/tenant-context'
import { draftNoticeReply } from '@/lib/gst-intelligence/workflows'
import { optional, workflowError } from '@/lib/gst-intelligence/route-helpers'

export const dynamic = 'force-dynamic'

/** Issue-wise draft reply (AI DRAFT — NOT FILED) and a review case for the professional. */
async function handlePOST(request: NextRequest) {
  const actor = await resolveGstActor(request)
  if (!actor) return apiAuthError(request)
  await ensureGstSchema()
  const body = await request.json().catch(() => ({})) as Record<string, unknown>
  const noticeId = optional(body.noticeId)
  if (!noticeId) return NextResponse.json({ error: 'Choose a notice.' }, { status: 400 })
  try {
    return NextResponse.json(await draftNoticeReply(actor, noticeId))
  } catch (error) {
    return workflowError(error, 'draft reply')
  }
}

export const POST = withTenant(handlePOST)
