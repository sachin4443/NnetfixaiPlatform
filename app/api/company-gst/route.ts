import { NextResponse } from 'next/server'
import { z } from 'zod'
import { sql } from '@/lib/db'
import { canManageOrgData, requireApiUser, apiAuthError } from '@/lib/require-api-user'
import { withTenant } from '@/lib/db/tenant-context'

const filingSchema = z.object({ companyId: z.string().uuid().optional(), gstin: z.string().trim().regex(/^[0-9A-Z]{15}$/), filingPeriod: z.string().trim().min(2), filingFrequency: z.enum(['Monthly', 'Quarterly', 'Half-yearly', 'Yearly']), returnType: z.string().trim().min(2), filingDate: z.string().optional(), status: z.string().trim().min(2), taxableTurnover: z.coerce.number().nonnegative().optional(), taxLiability: z.coerce.number().nonnegative().optional(), itcClaimed: z.coerce.number().nonnegative().optional(), referenceNumber: z.string().trim().optional() })
const documentSchema = z.object({ companyId: z.string().uuid().optional(), gstin: z.string().trim().optional(), documentType: z.string().trim().min(2), fileName: z.string().trim().min(1), fileUrl: z.string().trim().max(2000).refine((value) => !value || (/^https?:\/\//i.test(value) && URL.canParse(value)), 'Use a valid http or https file URL.').optional(), documentDate: z.string().optional(), description: z.string().trim().optional() })

async function handleGET(request: Request) {
  if (!(await requireApiUser(request))) return apiAuthError(request)
  const [filings, documents] = await Promise.all([sql`SELECT * FROM company_gst_filings ORDER BY filing_period DESC`, sql`SELECT * FROM company_gst_documents ORDER BY created_at DESC`])
  return NextResponse.json({ filings, documents })
}
async function handlePOST(request: Request) {
  const account = await requireApiUser(request)
  if (!account) return apiAuthError(request)
  if (!(await canManageOrgData(account))) return NextResponse.json({ error: 'Your role does not permit managing GST records.' }, { status: 403 })
  const body = await request.json().catch(() => null)
  if (!body) return NextResponse.json({ error: 'Invalid JSON body.' }, { status: 400 })
  const parsed = body.kind === 'document' ? documentSchema.safeParse(body) : filingSchema.safeParse(body)
  if (!parsed.success) return NextResponse.json({ error: 'GST record validation failed', issues: parsed.error.flatten() }, { status: 400 })
  const value = parsed.data
  const companyId = (value as { companyId?: string }).companyId
  if (companyId) {
    // No foreign key guards this column, so validate the company exists
    // instead of storing a GST record against a phantom id.
    const [company] = await sql`SELECT id FROM companies WHERE id = ${companyId}::uuid LIMIT 1`
    if (!company) return NextResponse.json({ error: 'Unknown company.' }, { status: 400 })
  }
  if (body.kind === 'document') {
    const document = value as z.infer<typeof documentSchema>
    const rows = await sql`INSERT INTO company_gst_documents (company_id, gstin, document_type, file_name, file_url, document_date, description) VALUES (${document.companyId ?? null}, ${document.gstin ?? null}, ${document.documentType}, ${document.fileName}, ${document.fileUrl ?? null}, ${document.documentDate || null}, ${document.description ?? null}) RETURNING *`
    return NextResponse.json(rows[0], { status: 201 })
  }
  const filing = value as z.infer<typeof filingSchema>
  const rows = await sql`INSERT INTO company_gst_filings (company_id, gstin, filing_period, filing_frequency, return_type, filing_date, status, taxable_turnover, tax_liability, itc_claimed, reference_number) VALUES (${filing.companyId ?? null}, ${filing.gstin}, ${filing.filingPeriod}, ${filing.filingFrequency}, ${filing.returnType}, ${filing.filingDate || null}, ${filing.status}, ${filing.taxableTurnover ?? null}, ${filing.taxLiability ?? null}, ${filing.itcClaimed ?? null}, ${filing.referenceNumber ?? null}) RETURNING *`
  return NextResponse.json(rows[0], { status: 201 })
}

// Each request runs in its own organisation context (see lib/db/tenant-context.ts).
export const GET = withTenant(handleGET)
export const POST = withTenant(handlePOST)
