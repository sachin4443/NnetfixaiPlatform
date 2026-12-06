import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto'
import { del, get, put } from '@/lib/storage'
import { and, eq, sql } from 'drizzle-orm'
import { NextResponse, type NextRequest } from 'next/server'
import { db } from '@/lib/db/index'
import { organizationMasterAuditLogs, organizationMasterCompanies, organizationMasterRecords, organizationMasterSectionTables } from '@/lib/db/schema'
import { hasRight, requireApiUser, apiAuthError } from '@/lib/require-api-user'
import { withTenant } from '@/lib/db/tenant-context'

const maxFileBytes = 15 * 1024 * 1024
const allowedSections = new Set(['licenses', 'documents', 'additional-documents', 'incorporation', 'governance', 'income-tax', 'registrations', 'banking', 'people', 'compliance'])
const contentTypes: Record<string, string> = {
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
  heic: 'image/heic',
  heif: 'image/heif',
}

function pendingFileToken(pathname: string, userId: string) {
  const expiresAt = Date.now() + 30 * 60 * 1000
  const payload = Buffer.from(JSON.stringify({ pathname, userId, expiresAt })).toString('base64url')
  const signature = createHmac('sha256', process.env.BETTER_AUTH_SECRET!).update(payload).digest('base64url')
  return `${payload}.${signature}`
}

function verifiesPendingFileToken(token: string | null, pathname: string, userId: string) {
  if (!token || !process.env.BETTER_AUTH_SECRET) return false
  const [payload, signature, extra] = token.split('.')
  if (!payload || !signature || extra) return false
  const expected = createHmac('sha256', process.env.BETTER_AUTH_SECRET).update(payload).digest()
  let supplied: Buffer
  try {
    supplied = Buffer.from(signature, 'base64url')
  } catch {
    return false
  }
  if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) return false
  try {
    const claims = JSON.parse(Buffer.from(payload, 'base64url').toString()) as { pathname?: unknown; userId?: unknown; expiresAt?: unknown }
    return claims.pathname === pathname && claims.userId === userId && typeof claims.expiresAt === 'number' && claims.expiresAt > Date.now()
  } catch {
    return false
  }
}

async function handlePOST(request: NextRequest) {
  const user = await requireApiUser(request)
  if (!user) return apiAuthError(request)

  if (request.headers.get('content-type')?.includes('application/json')) {
    const body = await request.json().catch(() => null) as { action?: unknown; pathname?: unknown } | null
    const pathname = typeof body?.pathname === 'string' ? body.pathname.trim() : ''
    const parts = pathname.split('/')
    const organizationId = parts[1]
    const sectionKey = parts[2] as keyof typeof organizationMasterSectionTables
    const sectionTable = organizationMasterSectionTables[sectionKey]
    if (body?.action !== 'approve' || !pathname || pathname.length > 500 || pathname.includes('..') || parts[0] !== 'organization-master' || !/^[0-9a-f-]{36}$/i.test(organizationId ?? '') || !sectionTable) {
      return NextResponse.json({ error: 'Choose a valid saved document to approve.' }, { status: 400 })
    }
    if (!hasRight(user, 'Organisation records', 'approve')) {
      return NextResponse.json({ error: 'You do not have the right to approve Organisation records. Ask your administrator.' }, { status: 403 })
    }

    const [organization] = await db.select({ id: organizationMasterCompanies.id }).from(organizationMasterCompanies).where(and(eq(organizationMasterCompanies.id, organizationId), eq(organizationMasterCompanies.ownerUserId, user.id))).limit(1)
    if (!organization) return NextResponse.json({ error: 'Organization not found.' }, { status: 404 })

    const attachmentReference = JSON.stringify([{ filePath: pathname }])
    const [legacyRecord, sectionRecord] = await Promise.all([
      db.select({ id: organizationMasterRecords.id, data: organizationMasterRecords.data, sectionKey: organizationMasterRecords.sectionKey }).from(organizationMasterRecords).where(and(eq(organizationMasterRecords.ownerUserId, user.id), eq(organizationMasterRecords.organizationId, organizationId), sql`(${organizationMasterRecords.data}->>'filePath' = ${pathname} OR ${organizationMasterRecords.data}->'attachments' @> ${attachmentReference}::jsonb)`)).limit(1),
      db.select({ id: sectionTable.id, data: sectionTable.data }).from(sectionTable).where(and(eq(sectionTable.ownerUserId, user.id), eq(sectionTable.organizationId, organizationId), sql`(${sectionTable.data}->>'filePath' = ${pathname} OR ${sectionTable.data}->'attachments' @> ${attachmentReference}::jsonb)`)).limit(1),
    ])
    const record = legacyRecord[0] ?? sectionRecord[0]
    if (!record) return NextResponse.json({ error: 'Save this document to its organization record before approving it.' }, { status: 404 })

    const approval = { status: 'approved', approvedBy: user.email, approvedAt: new Date().toISOString() }
    const approvals = record.data.documentApprovals && typeof record.data.documentApprovals === 'object' ? record.data.documentApprovals as Record<string, unknown> : {}
    const nextData = { ...record.data, documentApprovals: { ...approvals, [pathname]: approval } }
    const auditSection = 'sectionKey' in record ? record.sectionKey : sectionKey
    await db.transaction(async (tx) => {
      if (legacyRecord.length) {
        await tx.update(organizationMasterRecords).set({ data: nextData, updatedAt: new Date() }).where(and(eq(organizationMasterRecords.id, record.id), eq(organizationMasterRecords.ownerUserId, user.id), eq(organizationMasterRecords.organizationId, organizationId)))
      } else {
        await tx.update(sectionTable).set({ data: nextData, updatedAt: new Date() }).where(and(eq(sectionTable.id, record.id), eq(sectionTable.ownerUserId, user.id), eq(sectionTable.organizationId, organizationId)))
      }
      await tx.insert(organizationMasterAuditLogs).values({ ownerUserId: user.id, organizationId, sectionKey: auditSection, recordId: record.id, action: 'updated', summary: `Approved document: ${pathname.split('/').pop() ?? pathname}`, actorEmail: user.email, beforeData: { documentApproval: approvals[pathname] ?? null }, afterData: { documentApproval: approval } })
    })
    return NextResponse.json({ approval })
  }

  const declaredLength = Number(request.headers.get('content-length') ?? 0)
  if (declaredLength > maxFileBytes + 1024 * 1024) return NextResponse.json({ error: 'Files must be 15 MB or smaller.' }, { status: 413 })

  const formData = await request.formData().catch(() => null)
  const file = formData?.get('file')
  const organizationId = formData?.get('organizationId')
  const section = formData?.get('section')
  if (!(file instanceof File) || typeof organizationId !== 'string' || typeof section !== 'string') {
    return NextResponse.json({ error: 'Choose a document and a valid organization.' }, { status: 400 })
  }
  if (!/^[0-9a-f-]{36}$/i.test(organizationId) || !allowedSections.has(section)) {
    return NextResponse.json({ error: 'The organization or document section is invalid.' }, { status: 400 })
  }
  if (file.size < 1 || file.size > maxFileBytes) {
    return NextResponse.json({ error: 'Files must be between 1 byte and 15 MB.' }, { status: 413 })
  }

  const extension = file.name.split('.').pop()?.toLowerCase() ?? ''
  const contentType = contentTypes[extension]
  if (!contentType) {
    return NextResponse.json({ error: 'Allowed formats: PDF, DOC, DOCX, XLS, XLSX, CSV, PNG and JPG.' }, { status: 415 })
  }

  const [organization] = await db.select({ id: organizationMasterCompanies.id }).from(organizationMasterCompanies).where(and(eq(organizationMasterCompanies.id, organizationId), eq(organizationMasterCompanies.ownerUserId, user.id))).limit(1)
  if (!organization) return NextResponse.json({ error: 'Organization not found.' }, { status: 404 })

  const safeFileName = file.name.normalize('NFKC').replace(/[^a-zA-Z0-9._-]/g, '-').replace(/-+/g, '-').slice(-120) || `document.${extension}`
  const pathname = `organization-master/${organizationId}/${section}/${randomUUID()}-${safeFileName}`

  try {
    const blob = await put(pathname, file, { access: 'private', addRandomSuffix: false, allowOverwrite: false, contentType })
    return NextResponse.json({ pathname: blob.pathname, fileName: file.name, size: file.size, contentType, organizationId, uploadedAt: new Date().toISOString(), viewToken: pendingFileToken(blob.pathname, user.id) }, { status: 201 })
  } catch {
    return NextResponse.json({ error: 'Document upload failed. Please retry.' }, { status: 500 })
  }
}

async function handleGET(request: NextRequest) {
  const user = await requireApiUser(request)
  if (!user) return apiAuthError(request)

  const pathname = request.nextUrl.searchParams.get('pathname')?.trim()
  if (!pathname || pathname.length > 500 || pathname.includes('..')) {
    return NextResponse.json({ error: 'A valid document reference is required.' }, { status: 400 })
  }

  const pathParts = pathname.split('/')
  const organizationId = pathParts[1]
  const pathSection = pathParts[2] as keyof typeof organizationMasterSectionTables
  const sectionTable = organizationMasterSectionTables[pathSection]
  if (pathParts[0] !== 'organization-master' || !/^[0-9a-f-]{36}$/i.test(organizationId ?? '')) return NextResponse.json({ error: 'Document not found.' }, { status: 404 })
  const attachmentReference = JSON.stringify([{ filePath: pathname }])
  const linkCondition = sql`(${organizationMasterRecords.data}->>'filePath' = ${pathname} OR ${organizationMasterRecords.data}->'attachments' @> ${attachmentReference}::jsonb)`
  const [linkedRecord, linkedSectionDocument] = await Promise.all([
    db.select({ id: organizationMasterRecords.id, data: organizationMasterRecords.data }).from(organizationMasterRecords).where(and(eq(organizationMasterRecords.ownerUserId, user.id), eq(organizationMasterRecords.organizationId, organizationId), linkCondition)).limit(1),
    sectionTable ? db.select({ id: sectionTable.id, data: sectionTable.data }).from(sectionTable).where(and(eq(sectionTable.ownerUserId, user.id), eq(sectionTable.organizationId, organizationId), sql`(${sectionTable.data}->>'filePath' = ${pathname} OR ${sectionTable.data}->'attachments' @> ${attachmentReference}::jsonb)`)).limit(1) : Promise.resolve([]),
  ])
  const linkedFile = linkedRecord[0] ?? linkedSectionDocument[0]
  const pendingAuthorized = !linkedFile && verifiesPendingFileToken(request.nextUrl.searchParams.get('token'), pathname, user.id)
  if (!linkedFile && !pendingAuthorized) return NextResponse.json({ error: 'Document not found.' }, { status: 404 })
  if (request.nextUrl.searchParams.get('approval') === '1') {
    const approvals = linkedFile?.data.documentApprovals && typeof linkedFile.data.documentApprovals === 'object' ? linkedFile.data.documentApprovals as Record<string, unknown> : {}
    return NextResponse.json({ approval: approvals[pathname] ?? null })
  }

  try {
    const result = await get(pathname, { access: 'private', ifNoneMatch: request.headers.get('if-none-match') ?? undefined })
    if (!result) return NextResponse.json({ error: 'Document not found.' }, { status: 404 })
    if (result.statusCode === 304) return new NextResponse(null, { status: 304, headers: { ETag: result.blob.etag, 'Cache-Control': 'private, no-cache' } })

    const linkedAttachments = Array.isArray(linkedFile?.data.attachments) ? linkedFile.data.attachments as Array<{ filePath?: unknown; fileName?: unknown }> : []
    const linkedAttachment = linkedAttachments.find((attachment) => attachment.filePath === pathname)
    const fileName = typeof linkedAttachment?.fileName === 'string' ? linkedAttachment.fileName : typeof linkedFile?.data.fileName === 'string' ? linkedFile.data.fileName : pathname.split('/').pop() ?? 'organization-document'
    const canPreview = /^application\/pdf$|^image\/(png|jpeg|webp)$/.test(result.blob.contentType)
    const inline = request.nextUrl.searchParams.get('view') === '1' && canPreview
    return new NextResponse(result.stream, {
      headers: {
        'Content-Type': result.blob.contentType || 'application/octet-stream',
        'Content-Disposition': `${inline ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(fileName)}`,
        ETag: result.blob.etag,
        'Cache-Control': 'private, no-cache',
        'X-Content-Type-Options': 'nosniff',
      },
    })
  } catch {
    return NextResponse.json({ error: 'Unable to retrieve this document.' }, { status: 500 })
  }
}

async function handleDELETE(request: NextRequest) {
  const user = await requireApiUser(request)
  if (!user) return apiAuthError(request)

  const pathname = request.nextUrl.searchParams.get('pathname')?.trim()
  const parts = pathname?.split('/') ?? []
  const organizationId = parts[1]
  if (!pathname || pathname.length > 500 || parts[0] !== 'organization-master' || !organizationId || !/^[0-9a-f-]{36}$/i.test(organizationId) || pathname.includes('..')) {
    return NextResponse.json({ error: 'A valid pending upload is required.' }, { status: 400 })
  }

  const [organization] = await db.select({ id: organizationMasterCompanies.id }).from(organizationMasterCompanies).where(and(eq(organizationMasterCompanies.id, organizationId), eq(organizationMasterCompanies.ownerUserId, user.id))).limit(1)
  if (!organization) return NextResponse.json({ error: 'Organization not found.' }, { status: 404 })

  const attachmentReference = JSON.stringify([{ filePath: pathname }])
  const sectionTable = organizationMasterSectionTables[parts[2] as keyof typeof organizationMasterSectionTables]
  const [linkedRecord, linkedSectionRecord] = await Promise.all([
    db.select({ id: organizationMasterRecords.id }).from(organizationMasterRecords).where(and(eq(organizationMasterRecords.ownerUserId, user.id), sql`(${organizationMasterRecords.data}->>'filePath' = ${pathname} OR ${organizationMasterRecords.data}->'attachments' @> ${attachmentReference}::jsonb)`)).limit(1),
    sectionTable ? db.select({ id: sectionTable.id }).from(sectionTable).where(and(eq(sectionTable.ownerUserId, user.id), sql`(${sectionTable.data}->>'filePath' = ${pathname} OR ${sectionTable.data}->'attachments' @> ${attachmentReference}::jsonb)`)).limit(1) : Promise.resolve([]),
  ])
  if (linkedRecord.length || linkedSectionRecord.length) return NextResponse.json({ error: 'This document is already attached to a saved record.' }, { status: 409 })

  try {
    await del(pathname)
    return NextResponse.json({ deleted: true })
  } catch {
    return NextResponse.json({ error: 'Unable to remove the pending upload.' }, { status: 500 })
  }
}

// Each request runs in its own organisation context (see lib/db/tenant-context.ts).
export const POST = withTenant(handlePOST)
export const GET = withTenant(handleGET)
export const DELETE = withTenant(handleDELETE)
