import { apiAuthError } from '@/lib/require-api-user'
import { NextResponse, type NextRequest } from 'next/server'
import { resolveGstActor } from '@/lib/gst-intelligence/api-context'
import { ensureGstSchema } from '@/lib/gst-intelligence/ddl'
import { withTenant } from '@/lib/db/tenant-context'
import { evidenceFile, listFilingEvidence, recordFilingEvidence } from '@/lib/gst-intelligence/filing-evidence'
import { fileFrom, optional, workflowError } from '@/lib/gst-intelligence/route-helpers'
import { readBuffer } from '@/lib/storage'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

const UUID = /^[0-9a-f-]{36}$/i

/** Filing evidence register; ?file=<id> downloads the stored acknowledgement / challan. */
async function handleGET(request: NextRequest) {
  const actor = await resolveGstActor(request)
  if (!actor) return apiAuthError(request)
  await ensureGstSchema()
  const params = request.nextUrl.searchParams
  try {
    const fileId = params.get('file')
    if (fileId) {
      if (!UUID.test(fileId)) return NextResponse.json({ error: 'Not found' }, { status: 404 })
      const file = await evidenceFile(actor.userId, fileId)
      const bytes = file ? await readBuffer(file.path) : null
      if (!file || !bytes) return NextResponse.json({ error: 'Not found' }, { status: 404 })
      const type = /\.pdf$/i.test(file.name) ? 'application/pdf' : /\.png$/i.test(file.name) ? 'image/png' : 'image/jpeg'
      return new NextResponse(new Uint8Array(bytes), { headers: { 'content-type': type, 'content-disposition': `attachment; filename="${file.name.replace(/[^\w.-]+/g, '_')}"`, 'x-content-type-options': 'nosniff' } })
    }
    const companyId = params.get('companyId')
    return NextResponse.json({ rows: await listFilingEvidence(actor.userId, companyId && UUID.test(companyId) ? companyId : null) })
  } catch (error) {
    return workflowError(error, 'filing evidence')
  }
}

/** Multipart: companyId, evidenceType, form, taxPeriod, arn, challanCin, cpin, amount, filedOn, filedBy, notes, file. */
async function handlePOST(request: NextRequest) {
  const actor = await resolveGstActor(request)
  if (!actor) return apiAuthError(request)
  await ensureGstSchema()
  try {
    const form = await request.formData()
    const file = await fileFrom(form, 'file')
    const result = await recordFilingEvidence(actor, {
      companyId: String(form.get('companyId') ?? ''), evidenceType: String(form.get('evidenceType') ?? ''),
      form: optional(form.get('form')), taxPeriod: optional(form.get('taxPeriod')), arn: optional(form.get('arn')),
      challanCin: optional(form.get('challanCin')), cpin: optional(form.get('cpin')), amount: optional(form.get('amount')),
      filedOn: optional(form.get('filedOn')), filedBy: optional(form.get('filedBy')), notes: optional(form.get('notes')),
      file: file ? { name: file.name, bytes: file.buffer } : null,
    })
    return NextResponse.json(result, { status: 201 })
  } catch (error) {
    return workflowError(error, 'filing evidence')
  }
}

export const GET = withTenant(handleGET)
export const POST = withTenant(handlePOST)
