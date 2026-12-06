import { auth } from '@/lib/auth'
import { masterPool, platformAudit } from '@/lib/db/master'
import { withTenant } from '@/lib/db/tenant-context'
import { looksLike, PHOTO_TYPES } from '@/lib/hr/files'
import { loadProfile } from '@/lib/account/profile'
import { json } from '@/lib/saas/root-api'
import { del, get, put } from '@/lib/storage'

export const dynamic = 'force-dynamic'
const MAX_BYTES = 2 * 1024 * 1024

async function current(request: Request) {
  const s = await auth.api.getSession({ headers: request.headers })
  if (!s?.user) return null
  await loadProfile(s.user.id) // makes sure the profile columns exist
  const { rows: [row] } = await masterPool.query<{ photoPath: string | null }>('SELECT "photoPath" FROM "user" WHERE id = $1', [s.user.id])
  return { user: s.user, photoPath: row?.photoPath ?? null }
}

/** Your own photo (only ever your own). */
async function handleGET(request: Request) {
  const me = await current(request)
  if (!me) return new Response(null, { status: 401 })
  if (!me.photoPath) return new Response(null, { status: 404 })
  const file = await get(me.photoPath)
  if (!file?.stream) return new Response(null, { status: 404 })
  return new Response(file.stream, { headers: { 'Content-Type': file.blob.contentType, 'Cache-Control': 'private, max-age=86400', 'X-Content-Type-Options': 'nosniff' } })
}

/** Upload or replace your photo: JPG, PNG or WEBP, up to 2 MB. */
async function handlePOST(request: Request) {
  const me = await current(request)
  if (!me) return json({ error: 'Please sign in again.' }, 401)
  const file = (await request.formData().catch(() => null))?.get('file')
  if (!(file instanceof File) || !file.size) return json({ error: 'Choose a photo.' }, 400)
  if (file.size > MAX_BYTES) return json({ error: 'Photo is larger than 2 MB.' }, 413)
  const buffer = Buffer.from(await file.arrayBuffer())
  if (!PHOTO_TYPES.includes(file.type) || !looksLike(buffer, file.type)) return json({ error: 'Photo must be a JPG, PNG or WEBP image.' }, 415)
  const ext = file.type === 'image/png' ? 'png' : file.type === 'image/webp' ? 'webp' : 'jpg'
  const stored = await put(`users/${me.user.id}/photo.${ext}`, buffer, { access: 'private', addRandomSuffix: true, contentType: file.type })
  await masterPool.query('UPDATE "user" SET "photoPath" = $2, "updatedAt" = now() WHERE id = $1', [me.user.id, stored.pathname])
  if (me.photoPath) await del(me.photoPath).catch(() => {})
  await platformAudit({ actorUserId: me.user.id, actorEmail: me.user.email, action: 'profile_photo_changed' })
  return json({ saved: true })
}

async function handleDELETE(request: Request) {
  const me = await current(request)
  if (!me) return json({ error: 'Please sign in again.' }, 401)
  if (me.photoPath) {
    await masterPool.query('UPDATE "user" SET "photoPath" = NULL, "updatedAt" = now() WHERE id = $1', [me.user.id])
    await del(me.photoPath).catch(() => {})
    await platformAudit({ actorUserId: me.user.id, actorEmail: me.user.email, action: 'profile_photo_removed' })
  }
  return json({ removed: true })
}

export const GET = withTenant(handleGET)
export const POST = withTenant(handlePOST)
export const DELETE = withTenant(handleDELETE)
