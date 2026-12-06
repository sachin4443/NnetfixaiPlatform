import { NextResponse } from 'next/server'
import { hasRight, requireApiUser } from '@/lib/require-api-user'
import type { Access } from './employees'
import { EmployeeError } from './employees'

export const SENSITIVE_SURFACE = 'Employee salary & bank'

export type HrUser = NonNullable<Awaited<ReturnType<typeof requireApiUser>>> & { sensitive: Access }

/** Signed-in user allowed by the route rule, plus their rights on salary / bank / Aadhaar. */
export async function requireHrUser(request: Request): Promise<HrUser | null> {
  const user = await requireApiUser(request)
  if (!user) return null
  return { ...user, sensitive: { canSensitiveView: hasRight(user, SENSITIVE_SURFACE, 'view'), canSensitiveEdit: hasRight(user, SENSITIVE_SURFACE, 'edit') } }
}

export function hrError(error: unknown) {
  if (error instanceof EmployeeError) return NextResponse.json({ error: error.message }, { status: error.status })
  throw error
}

export function zodError(error: { issues: Array<{ path: PropertyKey[]; message: string }> }) {
  return NextResponse.json({ error: error.issues.map((i) => i.message).join('; '), fields: Object.fromEntries(error.issues.map((i) => [String(i.path[0] ?? ''), i.message])) }, { status: 400 })
}

export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
