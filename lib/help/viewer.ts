import { NextResponse } from 'next/server'
import { auth } from '@/lib/auth'
import { hasRight, isInitialAdmin, requireApiUser } from '@/lib/require-api-user'
import { resolveTenant } from '@/lib/saas/tenant'
import type { Audience } from '@/lib/help/content'

export type HelpViewer = { id: string; audience: Audience; can: (surface: string, action: string) => boolean }

/** Who is asking for help: Root Administrator, organisation administrator or company user. */
export async function helpViewer(request: Request): Promise<HelpViewer | NextResponse> {
  const session = await auth.api.getSession({ headers: request.headers })
  if (!session?.user) return NextResponse.json({ error: 'Please sign in again.' }, { status: 401 })
  const tenant = await resolveTenant(session.user.id, request.headers)
  if (!tenant || tenant.user.mustChangePassword) return NextResponse.json({ error: 'Change your temporary password first.' }, { status: 403 })
  if (tenant.kind === 'root') return { id: session.user.id, audience: 'root', can: () => true }
  if (tenant.kind === 'blocked') return NextResponse.json({ error: tenant.message }, { status: tenant.status })
  const user = await requireApiUser(request)
  if (!user) return NextResponse.json({ error: 'This account is not active.' }, { status: 403 })
  const admin = isInitialAdmin(user)
  return { id: session.user.id, audience: admin ? 'org-admin' : 'user', can: (surface, action) => admin || hasRight(user, surface, action as never) }
}
