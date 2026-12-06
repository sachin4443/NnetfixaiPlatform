import { apiAuthError } from '@/lib/require-api-user'
import { NextResponse, type NextRequest } from 'next/server'
import { crudContext, engineActor, resolveGstActor } from '@/lib/gst-intelligence/api-context'
import { ensureGstSchema } from '@/lib/gst-intelligence/ddl'
import { GST_SURFACES, runSurface, type GstSurface } from '@/lib/gst-intelligence/engines'
import { withTenant } from '@/lib/db/tenant-context'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

/**
 * The analytical surface dispatcher.
 *
 * Every purpose-built view in the module reads through this one route with
 * `?surface=`. The engines are deterministic and read only the caller's own
 * rows, so a view never computes a statutory number in the browser.
 */
async function handleGET(request: NextRequest) {
  const actor = await resolveGstActor(request)
  if (!actor) return apiAuthError(request)

  await ensureGstSchema()

  const searchParams = request.nextUrl.searchParams
  const surface = (searchParams.get('surface') ?? '') as GstSurface

  if (!GST_SURFACES.includes(surface)) {
    return NextResponse.json({
      error: `Unknown analytical surface "${surface}"`,
      surfaces: GST_SURFACES,
    }, { status: 404 })
  }

  const context = crudContext(actor, searchParams)

  try {
    const result = await runSurface(surface, engineActor(actor, context.companyId), searchParams)
    return NextResponse.json({ surface, result })
  } catch (error) {
    // Database errors stay in the server log; the browser gets a plain message.
    console.error('GST engine surface failed:', surface, error instanceof Error ? error.message.slice(0, 500) : error)
    return NextResponse.json({ error: 'The engine could not complete this analysis. Try again, or contact your administrator.' }, { status: 500 })
  }
}

// Each request runs in its own organisation context (see lib/db/tenant-context.ts).
export const GET = withTenant(handleGET)
