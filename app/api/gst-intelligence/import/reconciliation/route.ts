import { apiAuthError } from '@/lib/require-api-user'
import { NextResponse, type NextRequest } from 'next/server'
import { resolveGstActor } from '@/lib/gst-intelligence/api-context'
import { ensureGstSchema } from '@/lib/gst-intelligence/ddl'
import { withTenant } from '@/lib/db/tenant-context'
import { importReconciliation } from '@/lib/gst-intelligence/workflows'
import { fileFrom, optional, workflowError } from '@/lib/gst-intelligence/route-helpers'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'
export const maxDuration = 120

/** GSTR-2B reconciliation from Excel: books (purchase register) against the GSTR-2B lines. Needs the Import right. */
async function handlePOST(request: NextRequest) {
  const actor = await resolveGstActor(request)
  if (!actor) return apiAuthError(request)
  await ensureGstSchema()
  try {
    const form = await request.formData()
    const books = await fileFrom(form, 'books')
    if (!books) return NextResponse.json({ error: 'Choose the Excel file with the purchase register.' }, { status: 400 })
    if (!/\.(xlsx|xls|csv)$/i.test(books.name)) return NextResponse.json({ error: 'Upload an Excel (.xlsx) or CSV file.' }, { status: 400 })
    const twoB = await fileFrom(form, 'gstr2b')
    const result = await importReconciliation(actor, {
      companyId: optional(form.get('companyId')),
      period: optional(form.get('period')) ?? '',
      books: books.buffer,
      gstr2b: twoB?.buffer ?? null,
      tolerance: Number(form.get('tolerance') ?? 1),
      fileNames: [books.name, ...(twoB ? [twoB.name] : [])],
    })
    return NextResponse.json(result, { status: 201 })
  } catch (error) {
    return workflowError(error, 'reconciliation import')
  }
}

export const POST = withTenant(handlePOST)
