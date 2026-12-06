import { NextResponse } from 'next/server'
import { z } from 'zod'
import { withTenant } from '@/lib/db/tenant-context'
import { pool } from '@/lib/db/index'
import { apiAuthError } from '@/lib/require-api-user'
import { hrError, requireHrUser, UUID } from '@/lib/hr/api'
import { logActivity, revealField } from '@/lib/hr/employees'

export const dynamic = 'force-dynamic'
type Params = { params: Promise<{ id: string }> }

/** Shows the full Aadhaar / bank account number once. Needs Edit on "Employee salary & bank"; always logged. */
async function handlePOST(request: Request, { params }: Params) {
  const user = await requireHrUser(request)
  if (!user) return apiAuthError(request)
  if (!user.sensitive.canSensitiveEdit) return NextResponse.json({ error: 'You need Edit on "Employee salary & bank" to see the full number.' }, { status: 403 })
  const { id } = await params
  const parsed = z.object({ field: z.enum(['aadhaar', 'bank']) }).safeParse(await request.json().catch(() => null))
  if (!UUID.test(id) || !parsed.success) return NextResponse.json({ error: 'Choose aadhaar or bank.' }, { status: 400 })
  try {
    const value = await revealField(user.id, id, parsed.data.field)
    await logActivity(pool, user.id, id, null, `revealed_${parsed.data.field}`, user.email)
    return NextResponse.json({ value }, { headers: { 'Cache-Control': 'no-store' } })
  } catch (error) {
    return hrError(error)
  }
}

export const POST = withTenant(handlePOST)
