import { NextResponse } from 'next/server'
import { toNextJsHandler } from 'better-auth/next-js'
import { auth } from '@/lib/auth'
import { pool } from '@/lib/db/index'

export const runtime = 'nodejs'

const handler = toNextJsHandler(auth)

export const GET = handler.GET

export async function POST(request: Request) {
  // Fast pre-check for the common path. The authoritative gate is the
  // databaseHooks.user.create.before hook in lib/auth.ts, which runs inside
  // better-auth's own creation path regardless of URL shape; this decode and
  // trailing-slash normalization keeps the pre-check aligned with it.
  const rawPathname = new URL(request.url).pathname
  let pathname = rawPathname
  try {
    pathname = decodeURIComponent(rawPathname)
  } catch {
    // Malformed percent-encoding: keep the raw path; better-auth rejects it anyway.
  }
  if (pathname.replace(/\/+$/, '').endsWith('/sign-up/email')) {
    const result = await pool.query<{ hasUser: boolean }>(
      'SELECT EXISTS (SELECT 1 FROM public."user" LIMIT 1) AS "hasUser"',
    )
    const initialAdminEmail = process.env.INITIAL_ADMIN_EMAIL?.trim().toLowerCase()
    const body = await request.clone().json().catch(() => null)
    const submittedEmail = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : ''
    if (result.rows[0]?.hasUser || !initialAdminEmail || submittedEmail !== initialAdminEmail) {
      return NextResponse.json({ message: 'Workspace account setup is unavailable.' }, { status: 403 })
    }
  }

  return handler.POST(request)
}
