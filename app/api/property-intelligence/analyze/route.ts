import { apiAuthError } from '@/lib/require-api-user'
import { NextResponse, type NextRequest } from 'next/server'
import { crudContext, engineActor, resolvePropertyActor } from '@/lib/property-intelligence/api-context'
import { ensurePropertyIntelligenceSchema } from '@/lib/property-intelligence/ddl'
import { generateDueDiligenceReport, runComplianceEvaluation, runDimensionAnalysis } from '@/lib/property-intelligence/engines'
import { withTenant } from '@/lib/db/tenant-context'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

const ACTIONS = new Set(['compliance', 'dimensions', 'report'])

/**
 * Runs the deterministic engines on demand. Nothing here calls a language
 * model: compliance results, the 100 dimension findings and the 25 report
 * sections are all derived from stored records so every conclusion is traceable.
 */
async function handlePOST(request: NextRequest) {
  const actor = await resolvePropertyActor(request)
  if (!actor) return apiAuthError(request)
  await ensurePropertyIntelligenceSchema()

  const body = (await request.json().catch(() => null)) as { action?: unknown; propertyId?: unknown } | null
  const action = typeof body?.action === 'string' ? body.action : ''
  if (!ACTIONS.has(action)) return NextResponse.json({ error: 'Unknown analysis action' }, { status: 400 })

  const searchParams = request.nextUrl.searchParams
  const propertyId = typeof body?.propertyId === 'string' ? body.propertyId : searchParams.get('propertyId') ?? ''
  if (!/^[0-9a-f-]{36}$/i.test(propertyId)) return NextResponse.json({ error: 'Select a property first' }, { status: 400 })

  const context = crudContext(actor, searchParams)
  const engine = engineActor(actor, context.companyId)

  try {
    if (action === 'compliance') return NextResponse.json(await runComplianceEvaluation(propertyId, engine))
    if (action === 'dimensions') return NextResponse.json(await runDimensionAnalysis(propertyId, engine))
    return NextResponse.json(await generateDueDiligenceReport(propertyId, engine))
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Analysis failed'
    return NextResponse.json({ error: message }, { status: 500 })
  }
}

// Each request runs in its own organisation context (see lib/db/tenant-context.ts).
export const POST = withTenant(handlePOST)
