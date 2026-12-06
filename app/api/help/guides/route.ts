import { readFile, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { NextResponse } from 'next/server'
import { withTenant } from '@/lib/db/tenant-context'
import { guidesFor } from '@/lib/help/guides'
import { helpViewer } from '@/lib/help/viewer'

export const dynamic = 'force-dynamic'

const folder = () => join(process.cwd(), 'docs', 'pdf')

/** GET: the PDF guides this person may download. GET ?key=…: download one. */
async function handleGET(request: Request) {
  const viewer = await helpViewer(request)
  if (viewer instanceof NextResponse) return viewer
  const allowed = guidesFor(viewer.audience)
  const key = new URL(request.url).searchParams.get('key')

  if (!key) {
    const list = await Promise.all(allowed.map(async (g) => {
      const info = await stat(join(folder(), g.file)).catch(() => null)
      return { key: g.key, title: g.title, description: g.description, fileName: g.file, sizeKb: info ? Math.round(info.size / 1024) : null }
    }))
    return NextResponse.json({ guides: list }, { headers: { 'Cache-Control': 'no-store' } })
  }

  const guide = allowed.find((g) => g.key === key)
  if (!guide) return NextResponse.json({ error: 'This guide is not available for your account.' }, { status: 403 })
  const bytes = await readFile(join(folder(), guide.file)).catch(() => null)
  if (!bytes) return NextResponse.json({ error: 'The guide has not been published on this server yet.' }, { status: 404 })
  return new NextResponse(new Uint8Array(bytes), {
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="${guide.file}"`,
      'Content-Length': String(bytes.length),
      'Cache-Control': 'private, no-store',
    },
  })
}

export const GET = withTenant(handleGET)
