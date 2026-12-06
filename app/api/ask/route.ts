import { NextResponse } from 'next/server'
import { withTenant } from '@/lib/db/tenant-context'
import { helpViewer } from '@/lib/help/viewer'
import { requireApiUser } from '@/lib/require-api-user'
import { askNetfix } from '@/lib/ask'

export const dynamic = 'force-dynamic'
export const maxDuration = 45

// A few dozen questions a minute per person.
const recent = new Map<string, number[]>()
function limited(id: string) {
  const now = Date.now()
  const list = (recent.get(id) ?? []).filter((t) => now - t < 60_000)
  list.push(now)
  recent.set(id, list)
  return list.length > 30
}

/** Ask Netfix: answers from the organisation's live data, its documents (RAG), the GST library and the guide. */
async function handlePOST(request: Request) {
  const viewer = await helpViewer(request)
  if (viewer instanceof NextResponse) return viewer
  if (viewer.audience === 'root') return NextResponse.json({ error: 'Ask Netfix answers inside an organisation. Use the Help assistant in the Root console.' }, { status: 400 })
  const user = await requireApiUser(request)
  if (!user) return NextResponse.json({ error: 'Please sign in again.' }, { status: 401 })
  if (limited(viewer.id)) return NextResponse.json({ error: 'Too many questions in a minute. Please wait a moment.' }, { status: 429 })
  const body = await request.json().catch(() => null)
  const question = String(body?.question ?? '').trim().slice(0, 600)
  if (question.length < 2) return NextResponse.json({ error: 'Type a question.' }, { status: 400 })
  try {
    const result = await askNetfix({ ownerId: user.id, audience: viewer.audience, can: viewer.can }, question)
    return NextResponse.json(result, { headers: { 'Cache-Control': 'no-store' } })
  } catch (error) {
    console.error('Ask Netfix failed:', (error as Error).message.slice(0, 300))
    return NextResponse.json({ error: 'Ask Netfix could not answer right now. Try again shortly.' }, { status: 500 })
  }
}

export const POST = withTenant(handlePOST)
