import { apiAuthError } from '@/lib/require-api-user'
import { NextResponse, type NextRequest } from 'next/server'
import { resolveGstActor } from '@/lib/gst-intelligence/api-context'
import { ensureGstSchema } from '@/lib/gst-intelligence/ddl'
import { withTenant } from '@/lib/db/tenant-context'
import { ingestNotice } from '@/lib/gst-intelligence/workflows'
import { fileFrom, optional, workflowError } from '@/lib/gst-intelligence/route-helpers'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'
export const maxDuration = 300

/** Notice intake: upload a notice (PDF, scan, Word or text), read it (OCR for scans) and — with save=true — add it to the register. */
async function handlePOST(request: NextRequest) {
  const actor = await resolveGstActor(request)
  if (!actor) return apiAuthError(request)
  await ensureGstSchema()
  try {
    const form = await request.formData()
    const file = await fileFrom(form, 'file')
    if (!file) return NextResponse.json({ error: 'Choose the notice file to upload.' }, { status: 400 })
    const result = await ingestNotice(actor, { companyId: optional(form.get('companyId')), fileName: file.name, buffer: file.buffer, save: form.get('save') === 'true' })
    return NextResponse.json(result, { status: result.noticeId ? 201 : 200 })
  } catch (error) {
    return workflowError(error, 'notice upload')
  }
}

export const POST = withTenant(handlePOST)
