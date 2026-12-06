import { apiAuthError } from '@/lib/require-api-user'
import { NextResponse, type NextRequest } from 'next/server'
import { crudContext, resolvePropertyActor } from '@/lib/property-intelligence/api-context'
import { deleteRecord, getRecord, updateRecord } from '@/lib/property-intelligence/crud'
import { ensurePropertyIntelligenceSchema } from '@/lib/property-intelligence/ddl'
import { getEntity } from '@/lib/property-intelligence/registry'
import { errorResponse } from '../../../records/route'
import { withTenant } from '@/lib/db/tenant-context'

export const dynamic = 'force-dynamic'

type RouteContext = { params: Promise<{ entity: string; id: string }> }

async function handleGET(request: NextRequest, context: RouteContext) {
  const actor = await resolvePropertyActor(request)
  if (!actor) return apiAuthError(request)
  await ensurePropertyIntelligenceSchema()

  const { entity, id } = await context.params
  if (!getEntity(entity)) return NextResponse.json({ error: 'Unknown record type' }, { status: 404 })

  try {
    return NextResponse.json({ record: await getRecord(entity, id, crudContext(actor, request.nextUrl.searchParams)) })
  } catch (error) {
    return errorResponse(error)
  }
}

async function handlePATCH(request: NextRequest, context: RouteContext) {
  const actor = await resolvePropertyActor(request)
  if (!actor) return apiAuthError(request)
  await ensurePropertyIntelligenceSchema()

  const { entity, id } = await context.params
  if (!getEntity(entity)) return NextResponse.json({ error: 'Unknown record type' }, { status: 404 })

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null
  if (!body) return NextResponse.json({ error: 'No record data supplied' }, { status: 400 })

  try {
    return NextResponse.json({ record: await updateRecord(entity, id, body, crudContext(actor, request.nextUrl.searchParams)) })
  } catch (error) {
    return errorResponse(error)
  }
}

async function handleDELETE(request: NextRequest, context: RouteContext) {
  const actor = await resolvePropertyActor(request)
  if (!actor) return apiAuthError(request)
  await ensurePropertyIntelligenceSchema()

  const { entity, id } = await context.params
  if (!getEntity(entity)) return NextResponse.json({ error: 'Unknown record type' }, { status: 404 })

  try {
    return NextResponse.json(await deleteRecord(entity, id, crudContext(actor, request.nextUrl.searchParams)))
  } catch (error) {
    return errorResponse(error)
  }
}

// Each request runs in its own organisation context (see lib/db/tenant-context.ts).
export const GET = withTenant(handleGET)
export const PATCH = withTenant(handlePATCH)
export const DELETE = withTenant(handleDELETE)
