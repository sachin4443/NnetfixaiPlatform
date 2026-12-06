import { NextResponse } from 'next/server'
import { withTenant } from '@/lib/db/tenant-context'
import { apiAuthError, requireApiUser } from '@/lib/require-api-user'
import { canImport } from '@/lib/imports/api'
import { templateBook } from '@/lib/imports/engine'
import { importType } from '@/lib/imports/registry'

export const dynamic = 'force-dynamic'

/** ?type= — Excel template with the right columns, an example row and instructions. */
async function handleGET(request: Request) {
  const user = await requireApiUser(request)
  if (!user) return apiAuthError(request)
  const type = importType(new URL(request.url).searchParams.get('type') ?? '')
  if (!type) return NextResponse.json({ error: 'Unknown import type.' }, { status: 404 })
  if (!canImport(user, type)) return NextResponse.json({ error: `You need Import on ${type.surface}.` }, { status: 403 })
  return new Response(new Uint8Array(templateBook(type)), { headers: { 'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'Content-Disposition': `attachment; filename="${type.key}-import-template.xlsx"`, 'Cache-Control': 'no-store' } })
}

export const GET = withTenant(handleGET)
