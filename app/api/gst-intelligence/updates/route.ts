import { apiAuthError } from '@/lib/require-api-user'
import { NextResponse, type NextRequest } from 'next/server'
import { resolveGstActor } from '@/lib/gst-intelligence/api-context'
import { ensureGstSchema } from '@/lib/gst-intelligence/ddl'
import { withTenant } from '@/lib/db/tenant-context'
import { ingestLegalUpdate } from '@/lib/gst-intelligence/workflows'
import { fileFrom, optional, workflowError } from '@/lib/gst-intelligence/route-helpers'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'
export const maxDuration = 300

/** Ingest an official document into the legal-update pipeline. It stops at REVIEW_PENDING. */
async function handlePOST(request: NextRequest) {
  const actor = await resolveGstActor(request)
  if (!actor) return apiAuthError(request)
  await ensureGstSchema()
  try {
    const form = await request.formData()
    const file = await fileFrom(form, 'file')
    if (!file) return NextResponse.json({ error: 'Choose the document to ingest.' }, { status: 400 })
    const result = await ingestLegalUpdate(actor, { fileName: file.name, buffer: file.buffer, jurisdictionCode: optional(form.get('jurisdictionCode')), externalUrl: optional(form.get('externalUrl')), sourceCode: optional(form.get('sourceCode')) })
    return NextResponse.json(result, { status: 201 })
  } catch (error) {
    return workflowError(error, 'document ingestion')
  }
}

export const POST = withTenant(handlePOST)
