import { apiAuthError } from '@/lib/require-api-user'
import { del, get as readPrivate } from '@/lib/storage'
import { NextResponse, type NextRequest } from 'next/server'
import { sql } from 'drizzle-orm'
import { db } from '@/lib/db/index'
import { resolvePropertyActor } from '@/lib/property-intelligence/api-context'
import { ensurePropertyIntelligenceSchema } from '@/lib/property-intelligence/ddl'
import { withTenant } from '@/lib/db/tenant-context'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

const MAX_STREAM_BYTES = 25 * 1024 * 1024

type RouteContext = { params: Promise<{ id: string }> }

async function loadDocument(id: string, ownerUserId: string) {
  const result = await db.execute(
    sql`select id, company_id, property_id, file_path, file_name, mime_type, title, document_type
        from property_documents where id = ${id} and owner_user_id = ${ownerUserId} limit 1`,
  )
  return (result.rows[0] as Record<string, unknown> | undefined) ?? null
}

/**
 * Streams a stored property document for viewing or download.
 *
 * Ownership is enforced per query and the blob is read server-side, so the
 * private storage URL is never exposed to the browser.
 */
async function handleGET(request: NextRequest, context: RouteContext) {
  const actor = await resolvePropertyActor(request)
  if (!actor) return apiAuthError(request)
  await ensurePropertyIntelligenceSchema()

  const { id } = await context.params
  if (!/^[0-9a-f-]{36}$/i.test(id)) return new Response(null, { status: 400 })

  const document = await loadDocument(id, actor.userId)
  if (!document?.file_path) return new Response(null, { status: 404 })

  const stored = await readPrivate(String(document.file_path), { access: 'private' }).catch(() => null)
  if (!stored?.stream) return new Response(null, { status: 404 })

  const body = new Uint8Array(await new Response(stored.stream).arrayBuffer())
  if (body.byteLength > MAX_STREAM_BYTES) return new Response(null, { status: 413 })

  const fileName = String(document.file_name ?? 'document')
  const disposition = request.nextUrl.searchParams.get('download') === '1' ? 'attachment' : 'inline'

  return new Response(body, {
    headers: {
      'content-type': String(document.mime_type ?? 'application/octet-stream'),
      'content-disposition': `${disposition}; filename="${fileName.replaceAll('"', '')}"`,
      'content-length': String(body.byteLength),
      'cache-control': 'private, no-store',
      'x-content-type-options': 'nosniff',
    },
  })
}

async function handleDELETE(request: NextRequest, context: RouteContext) {
  const actor = await resolvePropertyActor(request)
  if (!actor) return apiAuthError(request)
  await ensurePropertyIntelligenceSchema()

  const { id } = await context.params
  if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: 'Unknown document' }, { status: 400 })

  const document = await loadDocument(id, actor.userId)
  if (!document) return NextResponse.json({ error: 'Document not found' }, { status: 404 })

  if (document.file_path) {
    await del(String(document.file_path)).catch(() => undefined)
  }

  await db.execute(sql`delete from property_documents where id = ${id} and owner_user_id = ${actor.userId}`)
  await db.execute(
    sql`insert into property_audit_logs
          (owner_user_id, company_id, property_id, action, entity_type, entity_id, actor_email, summary, created_by, updated_by)
        values (${actor.userId}, ${document.company_id ?? null}, ${document.property_id ?? null}, 'document.deleted',
                'document', ${id}, ${actor.email}, ${`Deleted ${String(document.title ?? document.document_type)}`},
                ${actor.userName}, ${actor.userName})`,
  )

  return NextResponse.json({ ok: true })
}

// Each request runs in its own organisation context (see lib/db/tenant-context.ts).
export const GET = withTenant(handleGET)
export const DELETE = withTenant(handleDELETE)
