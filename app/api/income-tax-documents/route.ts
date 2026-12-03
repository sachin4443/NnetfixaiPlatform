import { NextResponse } from 'next/server'
import { z } from 'zod'
import { sql } from '@/lib/db'
import { canManageOrgData, requireApiUser } from '@/lib/require-api-user'

const documentSchema = z.object({
  companyId: z.string().uuid().optional().nullable(),
  assessmentYear: z.string().trim().min(4),
  documentType: z.string().trim().min(2),
  fileName: z.string().trim().min(1),
  fileUrl: z.string().trim().max(2000).refine((value) => !value || (/^https?:\/\//i.test(value) && URL.canParse(value)), 'Use a valid http or https file URL.').optional().nullable(),
  description: z.string().trim().max(500).optional().nullable(),
})

export async function GET(request: Request) {
  if (!(await requireApiUser(request))) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const year = new URL(request.url).searchParams.get('assessmentYear')
  const rows = year
    ? await sql`SELECT * FROM company_income_tax_documents WHERE assessment_year = ${year} ORDER BY uploaded_at DESC`
    : await sql`SELECT * FROM company_income_tax_documents ORDER BY assessment_year DESC, uploaded_at DESC`
  return NextResponse.json(rows)
}

export async function POST(request: Request) {
  const account = await requireApiUser(request)
  if (!account) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (!(await canManageOrgData(account))) return NextResponse.json({ error: 'Your role does not permit managing tax documents.' }, { status: 403 })
  const body = await request.json().catch(() => null)
  if (!body) return NextResponse.json({ error: 'Invalid JSON body.' }, { status: 400 })
  const parsed = documentSchema.safeParse(body)
  if (!parsed.success) return NextResponse.json({ error: 'Tax document validation failed', issues: parsed.error.flatten() }, { status: 400 })
  const value = parsed.data
  if (value.companyId) {
    // No foreign key guards this column, so validate the company exists
    // instead of storing a document against a phantom id.
    const [company] = await sql`SELECT id FROM companies WHERE id = ${value.companyId}::uuid LIMIT 1`
    if (!company) return NextResponse.json({ error: 'Unknown company.' }, { status: 400 })
  }
  const rows = await sql`
    INSERT INTO company_income_tax_documents (company_id, assessment_year, document_type, file_name, file_url, description)
    VALUES (${value.companyId ?? null}, ${value.assessmentYear}, ${value.documentType}, ${value.fileName}, ${value.fileUrl ?? null}, ${value.description ?? null})
    RETURNING *
  `
  return NextResponse.json(rows[0], { status: 201 })
}
