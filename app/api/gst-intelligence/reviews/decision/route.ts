import { apiAuthError } from '@/lib/require-api-user'
import { NextResponse, type NextRequest } from 'next/server'
import { resolveGstActor } from '@/lib/gst-intelligence/api-context'
import { ensureGstSchema } from '@/lib/gst-intelligence/ddl'
import { withTenant } from '@/lib/db/tenant-context'
import { REVIEW_CHECKLIST, decideReview } from '@/lib/gst-intelligence/workflows'
import { optional, workflowError } from '@/lib/gst-intelligence/route-helpers'

export const dynamic = 'force-dynamic'

/** A verified expert's decision on a review case (Approve right). */
async function handlePOST(request: NextRequest) {
  const actor = await resolveGstActor(request)
  if (!actor) return apiAuthError(request)
  await ensureGstSchema()
  const body = await request.json().catch(() => ({})) as Record<string, unknown>
  const reviewCaseId = optional(body.reviewCaseId)
  const expertId = optional(body.expertId)
  if (!reviewCaseId || !expertId) return NextResponse.json({ error: 'Choose the review case and the reviewer.' }, { status: 400 })
  try {
    const result = await decideReview(actor, reviewCaseId, {
      expertId,
      decision: optional(body.decision) ?? '',
      comments: optional(body.comments) ?? undefined,
      conflictDeclared: body.conflictDeclared === true,
      conflictDetail: optional(body.conflictDetail) ?? undefined,
      checklist: body.checklist && typeof body.checklist === 'object' ? body.checklist as Record<string, boolean> : undefined,
    })
    return NextResponse.json(result)
  } catch (error) {
    return workflowError(error, 'review decision')
  }
}

async function handleGET() {
  return NextResponse.json({ checklist: REVIEW_CHECKLIST, decisions: ['APPROVE', 'APPROVE_WITH_COMMENTS', 'RETURN_FOR_REVISION', 'REJECT', 'ESCALATE'] })
}

export const POST = withTenant(handlePOST)
export const GET = withTenant(handleGET)
