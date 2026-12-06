import { NextResponse } from 'next/server'
import { auth } from '@/lib/auth'
import { platformAudit } from '@/lib/db/master'
import { getMasterUser, type MasterUser } from './tenant'

export type RootActor = MasterUser & { ip: string | null }

/**
 * The Root Administrator, or a 401 / 403 response. Root APIs only touch the
 * master database; they never read an organisation's business data.
 */
export async function requireRoot(request: Request): Promise<{ ok: true; root: RootActor } | { ok: false; response: NextResponse }> {
  const session = await auth.api.getSession({ headers: request.headers })
  if (!session?.user) return { ok: false, response: json({ error: 'Please sign in again.' }, 401) }
  const user = await getMasterUser(session.user.id)
  if (!user?.isRootAdmin) return { ok: false, response: json({ error: 'Only the Root Administrator can do this.' }, 403) }
  if (user.mustChangePassword) return { ok: false, response: json({ error: 'Change your temporary password before continuing.' }, 403) }
  const ip = (request.headers.get('x-forwarded-for') ?? '').split(',')[0].trim() || null
  return { ok: true, root: { ...user, ip } }
}

export function json(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } })
}

export async function audit(root: RootActor, action: string, organizationId: string | null, target: string | null, detail?: unknown) {
  await platformAudit({ actorUserId: root.id, actorEmail: root.email, action, organizationId, target, detail, ip: root.ip })
}

export function zodMessage(error: { issues: Array<{ path: PropertyKey[]; message: string }> }) {
  return error.issues.map((issue) => `${issue.path.join('.') || 'value'}: ${issue.message}`).join('; ')
}
