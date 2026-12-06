import { apiAuthError } from '@/lib/require-api-user'
import { NextResponse, type NextRequest } from 'next/server'
import { resolveGstActor } from '@/lib/gst-intelligence/api-context'
import { ensureGstSchema } from '@/lib/gst-intelligence/ddl'
import { withTenant } from '@/lib/db/tenant-context'
import { loadAllBundled, loadCatalogueUpload, loadCustomText, loadOfficialText, officialTextStatus, uploadJudgment, type LoadMode } from '@/lib/gst-intelligence/law-loader'
import { fileFrom, optional, workflowError } from '@/lib/gst-intelligence/route-helpers'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'
export const maxDuration = 600

const MODES: LoadMode[] = ['auto', 'online', 'bundled']

/** Official law texts: catalogue with load status, and loads done so far. */
async function handleGET(request: NextRequest) {
  const actor = await resolveGstActor(request)
  if (!actor) return apiAuthError(request)
  await ensureGstSchema()
  try {
    return NextResponse.json(await officialTextStatus(actor.userId))
  } catch (error) {
    return workflowError(error, 'law text status')
  }
}

/**
 * JSON {action:'load', key, mode} or {action:'load_all', mode}: load from the publisher (bundled copy as fallback).
 * Form data: key + file — the publisher's file for a catalogue entry; or title, family, jurisdictionCode,
 * versionLabel, effectiveFrom and url or file — any other Act or Rules; kind=judgment with caseName, court,
 * citation, judgmentDate, provisions and url or file — a judgment, verified by an expert before it is searchable.
 */
async function handlePOST(request: NextRequest) {
  const actor = await resolveGstActor(request)
  if (!actor) return apiAuthError(request)
  await ensureGstSchema()
  try {
    if ((request.headers.get('content-type') ?? '').includes('multipart/form-data')) {
      const form = await request.formData()
      const file = await fileFrom(form, 'file')
      const key = optional(form.get('key'))
      if (optional(form.get('kind')) === 'judgment') {
        return NextResponse.json(await uploadJudgment(actor, {
          caseName: String(form.get('caseName') ?? ''), court: String(form.get('court') ?? ''), citation: String(form.get('citation') ?? ''),
          judgmentDate: optional(form.get('judgmentDate')), jurisdictionCode: optional(form.get('jurisdictionCode')), provisions: optional(form.get('provisions')),
          outcome: optional(form.get('outcome')), url: optional(form.get('url')), upload: file ? { name: file.name, bytes: file.buffer } : null,
        }), { status: 201 })
      }
      if (key) {
        if (!file) return NextResponse.json({ error: 'Choose the file to upload.' }, { status: 400 })
        return NextResponse.json(await loadCatalogueUpload(actor, key, { name: file.name, bytes: file.buffer }), { status: 201 })
      }
      const result = await loadCustomText(actor, {
        title: String(form.get('title') ?? ''), referencePrefix: optional(form.get('referencePrefix')) ?? undefined,
        statutoryFamily: String(form.get('family') ?? ''), jurisdictionCode: String(form.get('jurisdictionCode') ?? 'IN-CENTRAL'),
        versionLabel: String(form.get('versionLabel') ?? ''), effectiveFrom: String(form.get('effectiveFrom') ?? ''),
        url: optional(form.get('url')), upload: file ? { name: file.name, bytes: file.buffer } : null,
      })
      return NextResponse.json(result, { status: 201 })
    }
    const body = await request.json().catch(() => null) as { action?: string; key?: string; mode?: string } | null
    const mode = MODES.includes(body?.mode as LoadMode) ? body!.mode as LoadMode : 'auto'
    if (body?.action === 'load_all') return NextResponse.json({ results: await loadAllBundled(actor, mode) })
    if (body?.action === 'load' && body.key) return NextResponse.json(await loadOfficialText(actor, body.key, mode), { status: 201 })
    return NextResponse.json({ error: 'Use action "load" with a key, or "load_all".' }, { status: 400 })
  } catch (error) {
    return workflowError(error, 'law text load')
  }
}

export const GET = withTenant(handleGET)
export const POST = withTenant(handlePOST)
