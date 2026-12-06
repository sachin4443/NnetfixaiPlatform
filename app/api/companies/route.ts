import { NextResponse } from 'next/server'
import { z } from 'zod'
import { sql } from '@/lib/db'
import { canManageOrgData, requireApiUser, apiAuthError } from '@/lib/require-api-user'
import { withTenant } from '@/lib/db/tenant-context'

const companySchema = z.object({
  legalName: z.string().trim().min(2), tradeName: z.string().trim().optional(), cin: z.string().trim().min(5), pan: z.string().trim().regex(/^[A-Z]{5}[0-9]{4}[A-Z]$/), tan: z.string().trim().optional(), gstin: z.string().trim().regex(/^[0-9A-Z]{15}$/), pf: z.string().trim().optional(), esi: z.string().trim().optional(), website: z.string().trim().max(500).refine((value) => !value || (/^https?:\/\//i.test(value) && URL.canParse(value)), 'Use a valid http or https website URL.'), email: z.string().trim().email(), phone: z.string().trim().min(7), address: z.string().trim().min(5), branchAddress: z.string().trim().optional(),
})

async function handleGET(request: Request) {
  if (!(await requireApiUser(request))) return apiAuthError(request)
  const rows = await sql`SELECT * FROM companies ORDER BY legal_name ASC`
  return NextResponse.json(rows)
}

async function handlePOST(request: Request) {
  const account = await requireApiUser(request)
  if (!account) return apiAuthError(request)
  if (!(await canManageOrgData(account))) return NextResponse.json({ error: 'Your role does not permit managing company records.' }, { status: 403 })
  const body = await request.json().catch(() => null)
  if (!body) return NextResponse.json({ error: 'Invalid JSON body.' }, { status: 400 })
  const parsed = companySchema.safeParse(body)
  if (!parsed.success) return NextResponse.json({ error: 'Validation failed', issues: parsed.error.flatten() }, { status: 400 })
  const value = parsed.data
  const rows = await sql`
    INSERT INTO companies (legal_name, trade_name, cin, pan, tan, gstin, pf_number, esi_number, website, email, phone, address_line_1, branch_address)
    VALUES (${value.legalName}, ${value.tradeName ?? null}, ${value.cin}, ${value.pan}, ${value.tan ?? null}, ${value.gstin}, ${value.pf ?? null}, ${value.esi ?? null}, ${value.website || null}, ${value.email}, ${value.phone}, ${value.address}, ${value.branchAddress ?? null})
    ON CONFLICT (legal_name) DO UPDATE SET trade_name = EXCLUDED.trade_name, cin = EXCLUDED.cin, pan = EXCLUDED.pan, tan = EXCLUDED.tan, gstin = EXCLUDED.gstin, pf_number = EXCLUDED.pf_number, esi_number = EXCLUDED.esi_number, website = EXCLUDED.website, email = EXCLUDED.email, phone = EXCLUDED.phone, address_line_1 = EXCLUDED.address_line_1, branch_address = EXCLUDED.branch_address, updated_at = now()
    RETURNING *
  `
  return NextResponse.json(rows[0], { status: 201 })
}

// Each request runs in its own organisation context (see lib/db/tenant-context.ts).
export const GET = withTenant(handleGET)
export const POST = withTenant(handlePOST)
