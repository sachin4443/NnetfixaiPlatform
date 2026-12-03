import { NextResponse } from 'next/server'
import { z } from 'zod'
import { sql } from '@/lib/db'
import { requireApiUser } from '@/lib/require-api-user'

const bankSchema = z.object({ companyId: z.string().uuid(), bankName: z.string().trim().min(2), accountType: z.string().trim().min(2), accountNumberLast4: z.string().trim().length(4).optional(), ifscCode: z.string().trim().optional(), branchName: z.string().trim().optional() })

export async function GET(request: Request) {
  if (!(await requireApiUser(request))) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const companyId = new URL(request.url).searchParams.get('companyId')
  if (!companyId) return NextResponse.json({ error: 'companyId is required' }, { status: 400 })
  const rows = await sql`SELECT * FROM company_bank_accounts WHERE company_id = ${companyId} ORDER BY created_at DESC`
  return NextResponse.json(rows)
}

export async function POST(request: Request) {
  if (!(await requireApiUser(request))) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const parsed = bankSchema.safeParse(await request.json())
  if (!parsed.success) return NextResponse.json({ error: 'Bank account validation failed' }, { status: 400 })
  const value = parsed.data
  const rows = await sql`INSERT INTO company_bank_accounts (company_id, bank_name, account_type, account_number_last4, ifsc_code, branch_name) VALUES (${value.companyId}, ${value.bankName}, ${value.accountType}, ${value.accountNumberLast4 ?? null}, ${value.ifscCode ?? null}, ${value.branchName ?? null}) RETURNING *`
  return NextResponse.json(rows[0], { status: 201 })
}
