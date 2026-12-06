import { NextResponse } from 'next/server'
import { z } from 'zod'
import { sql } from '@/lib/db'
import { canManageOrgData, requireApiUser, apiAuthError } from '@/lib/require-api-user'
import { withTenant } from '@/lib/db/tenant-context'

const documentSchema = z.object({
  companyId: z.string().uuid().optional(),
  companyName: z.string().min(2).optional(),
  title: z.string().min(2),
  relatedTo: z.string().min(2),
  fileName: z.string().min(1),
  fileUrl: z.string().trim().max(2000).refine((value) => !value || (/^https?:\/\//i.test(value) && URL.canParse(value)), 'Use a valid http or https file URL.').optional(),
  notes: z.string().max(5000).optional(),
})

async function handlePOST(request: Request) {
  const account = await requireApiUser(request)
  if (!account) return apiAuthError(request)
  if (!(await canManageOrgData(account))) return NextResponse.json({ error: 'Your role does not permit managing company documents.' }, { status: 403 })
  const body = await request.json().catch(() => null)
  if (!body) return NextResponse.json({ error: 'Invalid JSON body.' }, { status: 400 })
  const parsed = documentSchema.safeParse(body)
  if (!parsed.success) return NextResponse.json({ error: 'Enter a title, related area and file name.' }, { status: 400 })
  const data = parsed.data
  // The legacy tables carry no foreign keys, so an unknown companyId would
  // silently attach the document to nothing; reject it instead.
  let company: Record<string, any>[] = []
  if (data.companyId) {
    company = await sql`SELECT id FROM companies WHERE id = ${data.companyId}::uuid LIMIT 1`
    if (!company.length) return NextResponse.json({ error: 'Unknown company.' }, { status: 400 })
  } else if (data.companyName) {
    company = await sql`SELECT id FROM companies WHERE legal_name = ${data.companyName} LIMIT 1`
  }
  const result = await sql`INSERT INTO company_documents (company_id, title, related_to, file_name, file_url, notes, document_type) VALUES (${company[0]?.id ?? null}, ${data.title}, ${data.relatedTo}, ${data.fileName}, ${data.fileUrl || null}, ${data.notes ?? null}, 'Additional organisation document') RETURNING *`
  return NextResponse.json(result[0], { status: 201 })
}

// Each request runs in its own organisation context (see lib/db/tenant-context.ts).
export const POST = withTenant(handlePOST)
