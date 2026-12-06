import { apiAuthError } from '@/lib/require-api-user'
import { NextResponse, type NextRequest } from 'next/server'
import { resolveGstActor } from '@/lib/gst-intelligence/api-context'
import { ensureGstSchema } from '@/lib/gst-intelligence/ddl'
import { withTenant } from '@/lib/db/tenant-context'
import { searchGstKnowledge } from '@/lib/gst-intelligence/workflows'
import { optional, workflowError } from '@/lib/gst-intelligence/route-helpers'

export const dynamic = 'force-dynamic'

/** Hybrid search over the GST library (exact section, full text, authority and date ranking). */
async function handleGET(request: NextRequest) {
  const actor = await resolveGstActor(request)
  if (!actor) return apiAuthError(request)
  await ensureGstSchema()
  const params = request.nextUrl.searchParams
  const query = (params.get('q') ?? '').trim().slice(0, 500)
  if (query.length < 2) return NextResponse.json({ error: 'Type at least two characters.' }, { status: 400 })
  try {
    const hits = await searchGstKnowledge(actor.userId, query, { asOfDate: optional(params.get('asOfDate')) ?? undefined, jurisdictionCode: optional(params.get('jurisdictionCode')), limit: Number(params.get('limit') ?? 15) || 15 })
    return NextResponse.json({ query, hits })
  } catch (error) {
    return workflowError(error, 'search')
  }
}

export const GET = withTenant(handleGET)
