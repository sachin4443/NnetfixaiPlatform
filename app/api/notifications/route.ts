import { NextResponse } from 'next/server'
import { withTenant } from '@/lib/db/tenant-context'
import { helpViewer } from '@/lib/help/viewer'
import { requireApiUser } from '@/lib/require-api-user'
import { listNotifications, markRead } from '@/lib/notifications'

export const dynamic = 'force-dynamic'

/** The signed-in person's notifications: only those of modules they may view. */
async function handleGET(request: Request) {
  const viewer = await helpViewer(request)
  if (viewer instanceof NextResponse) return viewer
  if (viewer.audience === 'root') return NextResponse.json({ notifications: [], unread: 0 })
  const user = await requireApiUser(request)
  if (!user) return NextResponse.json({ error: 'Please sign in again.' }, { status: 401 })
  try {
    return NextResponse.json(await listNotifications(user.id, viewer.id, (surface) => viewer.can(surface, 'view')), { headers: { 'Cache-Control': 'no-store' } })
  } catch (error) {
    console.error('Notifications failed:', (error as Error).message.slice(0, 200))
    return NextResponse.json({ error: 'Notifications could not be loaded.' }, { status: 500 })
  }
}

/** Mark as read: {ids: [...]} or {all: true}. */
async function handlePOST(request: Request) {
  const viewer = await helpViewer(request)
  if (viewer instanceof NextResponse) return viewer
  const user = await requireApiUser(request)
  if (!user) return NextResponse.json({ error: 'Please sign in again.' }, { status: 401 })
  const body = await request.json().catch(() => null) as { ids?: unknown; all?: boolean } | null
  await markRead(user.id, viewer.id, body?.all ? 'all' : Array.isArray(body?.ids) ? body!.ids.map(String) : [])
  return NextResponse.json({ ok: true })
}

export const GET = withTenant(handleGET)
export const POST = withTenant(handlePOST)
