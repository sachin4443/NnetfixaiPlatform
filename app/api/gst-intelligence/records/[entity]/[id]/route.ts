import { NextResponse, type NextRequest } from 'next/server'
import { crudContext, resolveGstActor } from '@/lib/gst-intelligence/api-context'
import { deleteRecord, getRecord, updateRecord } from '@/lib/gst-intelligence/crud'
import { ensureGstSchema } from '@/lib/gst-intelligence/ddl'
import { getEntity } from '@/lib/gst-intelligence/registry'
import { errorResponse } from '../../../records/route'

export const dynamic = 'force-dynamic'

type RouteContext = { params: Promise<{ entity: string; id: string }> }

export async function GET(request: NextRequest, context: RouteContext) {
  const actor = await resolveGstActor(request)
  if (!actor) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  await ensureGstSchema()

  const { entity, id } = await context.params
  if (!getEntity(entity)) return NextResponse.json({ error: 'Unknown record type' }, { status: 404 })

  try {
    return NextResponse.json({ record: await getRecord(entity, id, crudContext(actor, request.nextUrl.searchParams)) })
  } catch (error) {
    return errorResponse(error)
  }
}

export async function PATCH(request: NextRequest, context: RouteContext) {
  const actor = await resolveGstActor(request)
  if (!actor) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  await ensureGstSchema()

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

export async function DELETE(request: NextRequest, context: RouteContext) {
  const actor = await resolveGstActor(request)
  if (!actor) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  await ensureGstSchema()

  const { entity, id } = await context.params
  if (!getEntity(entity)) return NextResponse.json({ error: 'Unknown record type' }, { status: 404 })

  try {
    return NextResponse.json(await deleteRecord(entity, id, crudContext(actor, request.nextUrl.searchParams)))
  } catch (error) {
    return errorResponse(error)
  }
}
