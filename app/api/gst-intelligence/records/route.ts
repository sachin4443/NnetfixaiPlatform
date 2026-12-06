import { apiAuthError } from '@/lib/require-api-user'
import { NextResponse, type NextRequest } from 'next/server'
import { crudContext, resolveGstActor } from '@/lib/gst-intelligence/api-context'
import { createRecord, GstRecordError, listRecords } from '@/lib/gst-intelligence/crud'
import { ensureGstSchema } from '@/lib/gst-intelligence/ddl'
import { getEntity } from '@/lib/gst-intelligence/registry'
import { withTenant } from '@/lib/db/tenant-context'

export const dynamic = 'force-dynamic'

/**
 * Generic record collection for every entity in the GST field dictionary.
 *
 * `?entity=` selects the table; the registry supplies the fields, the closed
 * vocabularies, the mandatory flags and the company / jurisdiction scope. One
 * route serves all 60-odd entities, so a newly declared entity is immediately
 * readable and writable without new code.
 */
async function handleGET(request: NextRequest) {
  const actor = await resolveGstActor(request)
  if (!actor) return apiAuthError(request)

  await ensureGstSchema()

  const searchParams = request.nextUrl.searchParams
  const entityKey = searchParams.get('entity') ?? ''
  const entity = getEntity(entityKey)
  if (!entity) return NextResponse.json({ error: 'Unknown record type' }, { status: 404 })

  const filters: Record<string, string> = {}
  for (const field of entity.columns) {
    const value = searchParams.get(field.key) ?? searchParams.get(field.column)
    if (value) filters[field.column] = value
  }

  try {
    const result = await listRecords(entityKey, crudContext(actor, searchParams), {
      search: searchParams.get('search') ?? undefined,
      filters,
      sort: searchParams.get('sort') ?? undefined,
      direction: searchParams.get('direction') === 'asc' ? 'asc' : 'desc',
      page: Number(searchParams.get('page') ?? 1) || 1,
      pageSize: Number(searchParams.get('pageSize') ?? 25) || 25,
    })
    return NextResponse.json({ ...result, pages: Math.max(1, Math.ceil(result.total / result.pageSize)) })
  } catch (error) {
    return errorResponse(error)
  }
}

async function handlePOST(request: NextRequest) {
  const actor = await resolveGstActor(request)
  if (!actor) return apiAuthError(request)

  await ensureGstSchema()

  const body = (await request.json().catch(() => null)) as { entity?: unknown; data?: unknown } | null
  const entityKey = typeof body?.entity === 'string' ? body.entity : ''
  if (!getEntity(entityKey)) return NextResponse.json({ error: 'Unknown record type' }, { status: 404 })
  if (!body?.data || typeof body.data !== 'object') return NextResponse.json({ error: 'No record data supplied' }, { status: 400 })

  const searchParams = request.nextUrl.searchParams
  const payload = body.data as Record<string, unknown>
  // The selected company and jurisdiction travel on the query string so a form
  // does not have to repeat them in every field.
  const companyId = searchParams.get('companyId')
  const jurisdictionCode = searchParams.get('jurisdictionCode')
  if (companyId && payload.companyId === undefined) payload.companyId = companyId
  if (jurisdictionCode && payload.jurisdictionCode === undefined) payload.jurisdictionCode = jurisdictionCode

  try {
    const record = await createRecord(entityKey, payload, crudContext(actor, searchParams))
    return NextResponse.json({ record }, { status: 201 })
  } catch (error) {
    return errorResponse(error)
  }
}

export function errorResponse(error: unknown) {
  if (error instanceof GstRecordError) {
    return NextResponse.json({ error: error.message, details: error.details ?? null }, { status: error.status })
  }
  const message = error instanceof Error ? error.message : 'Unexpected error'
  return NextResponse.json({ error: message }, { status: 500 })
}

// Each request runs in its own organisation context (see lib/db/tenant-context.ts).
export const GET = withTenant(handleGET)
export const POST = withTenant(handlePOST)
