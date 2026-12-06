import { apiAuthError } from '@/lib/require-api-user'
import { NextResponse, type NextRequest } from 'next/server'
import { crudContext, resolveGstActor } from '@/lib/gst-intelligence/api-context'
import { listRecords } from '@/lib/gst-intelligence/crud'
import { ensureGstSchema } from '@/lib/gst-intelligence/ddl'
import { getEntity } from '@/lib/gst-intelligence/registry'
import { withTenant } from '@/lib/db/tenant-context'

export const dynamic = 'force-dynamic'

function csvCell(value: unknown): string {
  if (value === null || value === undefined) return ''
  const text = value instanceof Date ? value.toISOString() : typeof value === 'object' ? JSON.stringify(value) : String(value)
  // Quote anything containing a delimiter, and neutralise a leading formula
  // character so an exported cell cannot execute when opened in a spreadsheet.
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text
  return /[",\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe
}

/** Downloads the full record set of one entity as CSV, honouring the same scope and filters as the grid. */
async function handleGET(request: NextRequest) {
  const actor = await resolveGstActor(request)
  if (!actor) return apiAuthError(request)
  await ensureGstSchema()

  const searchParams = request.nextUrl.searchParams
  const entityKey = searchParams.get('entity') ?? ''
  const entity = getEntity(entityKey)
  if (!entity) return NextResponse.json({ error: 'Unknown record type' }, { status: 404 })

  const filters: Record<string, string> = {}
  for (const field of entity.columns) {
    const value = searchParams.get(field.key) ?? searchParams.get(field.column)
    if (value) filters[field.column] = value
  }

  const result = await listRecords(entityKey, crudContext(actor, searchParams), {
    search: searchParams.get('search') ?? undefined,
    filters,
    sort: searchParams.get('sort') ?? undefined,
    direction: searchParams.get('direction') === 'asc' ? 'asc' : 'desc',
    page: 1,
    pageSize: 200,
  })

  const headers = entity.columns.map((field) => field.label)
  const lines = [headers.map(csvCell).join(',')]
  for (const row of result.rows) {
    lines.push(entity.columns.map((field) => csvCell(row[field.column])).join(','))
  }

  const filename = `${entity.table.replace('.', '-')}-${new Date().toISOString().slice(0, 10)}.csv`
  return new Response(lines.join('\n'), {
    headers: {
      'content-type': 'text/csv; charset=utf-8',
      'content-disposition': `attachment; filename="${filename}"`,
      'cache-control': 'no-store',
    },
  })
}

// Each request runs in its own organisation context (see lib/db/tenant-context.ts).
export const GET = withTenant(handleGET)
