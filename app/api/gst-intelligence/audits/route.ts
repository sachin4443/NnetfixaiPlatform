import { apiAuthError } from '@/lib/require-api-user'
import { NextResponse, type NextRequest } from 'next/server'
import { resolveGstActor } from '@/lib/gst-intelligence/api-context'
import { ensureGstSchema } from '@/lib/gst-intelligence/ddl'
import { withTenant } from '@/lib/db/tenant-context'
import { persistAuditRun } from '@/lib/gst-intelligence/workflows'
import { optional, workflowError } from '@/lib/gst-intelligence/route-helpers'

export const dynamic = 'force-dynamic'
export const maxDuration = 120

/** Run the 100-dimension audit and store the run with its findings. */
async function handlePOST(request: NextRequest) {
  const actor = await resolveGstActor(request)
  if (!actor) return apiAuthError(request)
  await ensureGstSchema()
  const body = await request.json().catch(() => ({})) as Record<string, unknown>
  try {
    const result = await persistAuditRun(actor, { companyId: optional(body.companyId), profile: optional(body.profile) ?? undefined })
    return NextResponse.json({ runId: result.runId, findings: result.findings, high: result.high, overallRisk: result.result.overallRisk }, { status: 201 })
  } catch (error) {
    return workflowError(error, 'audit run')
  }
}

export const POST = withTenant(handlePOST)
