import { NextResponse } from 'next/server'
import { pool } from '@/lib/db/index'
import { withTenant } from '@/lib/db/tenant-context'
import { apiAuthError, hasRight } from '@/lib/require-api-user'
import { del, get, put } from '@/lib/storage'
import { requireHrUser, UUID } from '@/lib/hr/api'
import { logActivity } from '@/lib/hr/employees'
import { looksLike, orgFolder, PHOTO_TYPES } from '@/lib/hr/files'

export const dynamic = 'force-dynamic'
type Params = { params: Promise<{ id: string }> }

async function handleGET(request: Request, { params }: Params) {
  const user = await requireHrUser(request)
  if (!user) return apiAuthError(request)
  const { id } = await params
  if (!UUID.test(id)) return new Response(null, { status: 404 })
  const { rows: [row] } = await pool.query('SELECT photo_path FROM hr_employees WHERE id = $1 AND owner_user_id = $2', [id, user.id])
  if (!row?.photo_path) return new Response(null, { status: 404 })
  const file = await get(row.photo_path)
  if (!file?.stream) return new Response(null, { status: 404 })
  return new Response(file.stream, { headers: { 'Content-Type': file.blob.contentType, 'Cache-Control': 'private, max-age=300', 'X-Content-Type-Options': 'nosniff' } })
}

/** Replace the photo (JPG / PNG / WEBP, up to 2 MB). Needs Edit on Employee records. */
async function handlePOST(request: Request, { params }: Params) {
  const user = await requireHrUser(request)
  if (!user) return apiAuthError(request)
  if (!hasRight(user, 'Employee records', 'edit')) return NextResponse.json({ error: 'You need Edit on Employee records.' }, { status: 403 })
  const { id } = await params
  if (!UUID.test(id)) return NextResponse.json({ error: 'Employee not found.' }, { status: 404 })
  const { rows: [row] } = await pool.query('SELECT employee_code, photo_path FROM hr_employees WHERE id = $1 AND owner_user_id = $2', [id, user.id])
  if (!row) return NextResponse.json({ error: 'Employee not found.' }, { status: 404 })
  const file = (await request.formData().catch(() => null))?.get('file')
  if (!(file instanceof File) || !file.size) return NextResponse.json({ error: 'Choose a photo.' }, { status: 400 })
  if (file.size > 2 * 1024 * 1024) return NextResponse.json({ error: 'Photo is larger than 2 MB.' }, { status: 413 })
  const buffer = Buffer.from(await file.arrayBuffer())
  if (!PHOTO_TYPES.includes(file.type) || !looksLike(buffer, file.type)) return NextResponse.json({ error: 'Photo must be a JPG, PNG or WEBP image.' }, { status: 415 })
  const ext = file.type === 'image/png' ? 'png' : file.type === 'image/webp' ? 'webp' : 'jpg'
  const stored = await put(`${orgFolder()}/employees/${id}/photo.${ext}`, buffer, { access: 'private', addRandomSuffix: true, contentType: file.type })
  await pool.query('UPDATE hr_employees SET photo_path = $2, updated_at = now(), updated_by = $3 WHERE id = $1', [id, stored.pathname, user.email])
  if (row.photo_path) await del(row.photo_path).catch(() => {})
  await logActivity(pool, user.id, id, row.employee_code, 'photo_changed', user.email)
  return NextResponse.json({ saved: true })
}

export const GET = withTenant(handleGET)
export const POST = withTenant(handlePOST)
