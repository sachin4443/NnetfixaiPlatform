import { apiAuthError } from '@/lib/require-api-user'
import { createHash } from 'node:crypto'
import { put } from '@/lib/storage'
import { NextResponse, type NextRequest } from 'next/server'
import { sql } from 'drizzle-orm'
import { db } from '@/lib/db/index'
import { crudContext, resolvePropertyActor } from '@/lib/property-intelligence/api-context'
import { listRecords, updateRecord } from '@/lib/property-intelligence/crud'
import { ensurePropertyIntelligenceSchema } from '@/lib/property-intelligence/ddl'
import { DOCUMENT_TAXONOMY } from '@/lib/property-intelligence/constants'
import { withTenant } from '@/lib/db/tenant-context'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

const MAX_BYTES = 25 * 1024 * 1024

const CONTENT_TYPES: Record<string, string> = {
  pdf: 'application/pdf',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  csv: 'text/csv',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  tif: 'image/tiff',
  tiff: 'image/tiff',
  txt: 'text/plain',
}

const ALL_DOCUMENT_TYPES: readonly string[] = DOCUMENT_TAXONOMY.flatMap((group) => group.types)

/**
 * Property document vault: upload, list and approval decision.
 *
 * Files are stored privately and are only ever streamed back through an
 * authenticated route, so a document URL is never a bearer token. Every upload
 * lands as "Pending approval" — approval is a separate, audited decision.
 */
async function handlePOST(request: NextRequest) {
  const actor = await resolvePropertyActor(request)
  if (!actor) return apiAuthError(request)
  await ensurePropertyIntelligenceSchema()

  const form = await request.formData().catch(() => null)
  if (!form) return NextResponse.json({ error: 'Expected a multipart upload' }, { status: 400 })

  const file = form.get('file')
  if (!(file instanceof File)) return NextResponse.json({ error: 'No file supplied' }, { status: 400 })
  if (file.size === 0) return NextResponse.json({ error: 'The selected file is empty' }, { status: 400 })
  if (file.size > MAX_BYTES) return NextResponse.json({ error: `File exceeds the ${MAX_BYTES / 1024 / 1024} MB limit` }, { status: 413 })

  const extension = file.name.split('.').pop()?.toLowerCase() ?? ''
  const contentType = CONTENT_TYPES[extension]
  if (!contentType) return NextResponse.json({ error: `Unsupported file type ".${extension}"` }, { status: 415 })

  const propertyId = String(form.get('propertyId') ?? '').trim()
  if (!/^[0-9a-f-]{36}$/i.test(propertyId)) return NextResponse.json({ error: 'Select the property this document belongs to' }, { status: 400 })

  const ownership = await db.execute(
    sql`select id, company_id from property_master where id = ${propertyId} and owner_user_id = ${actor.userId} limit 1`,
  )
  const property = ownership.rows[0] as { id: string; company_id: string | null } | undefined
  if (!property) return NextResponse.json({ error: 'Property not found' }, { status: 404 })

  const documentType = String(form.get('documentType') ?? '').trim()
  if (!ALL_DOCUMENT_TYPES.includes(documentType)) {
    return NextResponse.json({ error: 'Choose a document type from the taxonomy' }, { status: 400 })
  }
  const documentCategory = String(form.get('documentCategory') ?? '').trim() || 'Title and ownership'
  const title = String(form.get('title') ?? '').trim().slice(0, 200) || file.name

  const bytes = Buffer.from(await file.arrayBuffer())
  const sha256 = createHash('sha256').update(bytes).digest('hex')
  const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 120)
  const pathname = `property-intelligence/${actor.userId}/${propertyId}/${crypto.randomUUID()}-${safeName}`

  try {
    await put(pathname, bytes, { access: 'private', contentType, addRandomSuffix: false, allowOverwrite: false })
  } catch {
    return NextResponse.json({ error: 'Document upload failed. Please retry.' }, { status: 502 })
  }

  const result = await db.execute(
    sql`insert into property_documents
          (owner_user_id, company_id, property_id, document_category, document_type, title, document_number,
           document_date, issuing_authority, file_path, file_name, file_size, mime_type, sha256,
           approval_status, uploaded_by, created_by, updated_by)
        values (${actor.userId}, ${property.company_id}, ${propertyId}, ${documentCategory}, ${documentType}, ${title},
                ${String(form.get('documentNumber') ?? '').trim() || null},
                ${String(form.get('documentDate') ?? '').trim() || null},
                ${String(form.get('issuingAuthority') ?? '').trim() || null},
                ${pathname}, ${file.name}, ${file.size}, ${contentType}, ${sha256},
                'Pending approval', ${actor.userName}, ${actor.userName}, ${actor.userName})
        returning *`,
  )

  await db.execute(
    sql`insert into property_audit_logs
          (owner_user_id, company_id, property_id, action, entity_type, entity_id, actor_email, summary, created_by, updated_by)
        values (${actor.userId}, ${property.company_id}, ${propertyId}, 'document.uploaded', 'document',
                ${(result.rows[0] as { id: string }).id}, ${actor.email},
                ${`Uploaded ${documentType} — ${file.name}`}, ${actor.userName}, ${actor.userName})`,
  )

  return NextResponse.json({ record: result.rows[0] }, { status: 201 })
}

async function handleGET(request: NextRequest) {
  const actor = await resolvePropertyActor(request)
  if (!actor) return apiAuthError(request)
  await ensurePropertyIntelligenceSchema()

  const searchParams = request.nextUrl.searchParams
  const filters: Record<string, string> = {}
  for (const key of ['approval_status', 'document_category', 'document_type', 'verification_status']) {
    const value = searchParams.get(key)
    if (value) filters[key] = value
  }

  const result = await listRecords('document', crudContext(actor, searchParams), {
    search: searchParams.get('search') ?? undefined,
    filters,
    sort: 'document_date',
    direction: 'desc',
    page: Number(searchParams.get('page') ?? 1) || 1,
    pageSize: Number(searchParams.get('pageSize') ?? 50) || 50,
  })

  return NextResponse.json({ ...result, documentTypes: ALL_DOCUMENT_TYPES, taxonomy: DOCUMENT_TAXONOMY })
}

/** Records the approval decision on an uploaded document. */
async function handlePATCH(request: NextRequest) {
  const actor = await resolvePropertyActor(request)
  if (!actor) return apiAuthError(request)
  await ensurePropertyIntelligenceSchema()

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null
  const id = String(body?.id ?? '')
  if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: 'Unknown document' }, { status: 400 })

  const decision = String(body?.approvalStatus ?? '')
  if (!['Approved', 'Rejected', 'Pending approval'].includes(decision)) {
    return NextResponse.json({ error: 'Unknown approval decision' }, { status: 400 })
  }

  const searchParams = request.nextUrl.searchParams
  const context = crudContext(actor, searchParams)

  const record = await updateRecord('document', id, {
    approvalStatus: decision,
    approvedBy: decision === 'Pending approval' ? null : actor.userName,
    approvedAt: decision === 'Pending approval' ? null : new Date().toISOString(),
    rejectionReason: decision === 'Rejected' ? String(body?.rejectionReason ?? '').trim() || null : null,
  }, context)

  await db.execute(
    sql`insert into property_audit_logs
          (owner_user_id, company_id, property_id, action, entity_type, entity_id, actor_email, summary, created_by, updated_by)
        values (${actor.userId}, ${record.company_id ?? null}, ${record.property_id ?? null},
                ${decision === 'Approved' ? 'document.approved' : decision === 'Rejected' ? 'document.rejected' : 'document.uploaded'},
                'document', ${id}, ${actor.email}, ${`Document ${decision.toLowerCase()}`}, ${actor.userName}, ${actor.userName})`,
  )

  return NextResponse.json({ record })
}

// Each request runs in its own organisation context (see lib/db/tenant-context.ts).
export const POST = withTenant(handlePOST)
export const GET = withTenant(handleGET)
export const PATCH = withTenant(handlePATCH)
