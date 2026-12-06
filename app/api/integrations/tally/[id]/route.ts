import { NextResponse } from 'next/server'
import { z } from 'zod'
import { pool } from '@/lib/db/index'
import { withTenant } from '@/lib/db/tenant-context'
import { apiAuthError, hasRight, isInitialAdmin, requireApiUser } from '@/lib/require-api-user'
import { runSync, testConnection, type ConnectionRow } from '@/lib/tally/sync'
import { connectionSchema } from '@/lib/tally/schema'

export const dynamic = 'force-dynamic'
export const maxDuration = 300

const SURFACE = 'Integrations & data sources'
type Params = { params: Promise<{ id: string }> }

async function load(request: Request, params: Params['params']) {
  const user = await requireApiUser(request)
  if (!user) return { response: apiAuthError(request) }
  const { id } = await params
  if (!/^[0-9a-f-]{36}$/i.test(id)) return { response: NextResponse.json({ error: 'Connection not found.' }, { status: 404 }) }
  const { rows: [connection] } = await pool.query<ConnectionRow>(
    `SELECT id, owner_user_id, name, host, port, tally_company, request_style, to_char(sync_from, 'YYYY-MM-DD') AS sync_from, product
     FROM tally_connections WHERE id = $1 AND owner_user_id = $2`, [id, user.id])
  if (!connection) return { response: NextResponse.json({ error: 'Connection not found.' }, { status: 404 }) }
  const manage = isInitialAdmin(user) || hasRight(user, SURFACE, 'manage_settings')
  return { user, connection, manage, sync: manage || hasRight(user, SURFACE, 'import') }
}

/** Synced data: ?view=ledgers|vouchers&q=&from=&to=&page= */
async function handleGET(request: Request, { params }: Params) {
  const ctx = await load(request, params)
  if ('response' in ctx) return ctx.response
  const search = new URL(request.url).searchParams
  const q = `%${(search.get('q') ?? '').trim().toLowerCase()}%`
  const page = Math.max(Number(search.get('page')) || 1, 1)
  const size = 100
  if (search.get('view') === 'vouchers') {
    const from = search.get('from') || '1900-01-01'
    const to = search.get('to') || '2999-12-31'
    const { rows } = await pool.query(
      `SELECT guid, to_char(voucher_date, 'YYYY-MM-DD') AS date, voucher_type AS type, voucher_number AS number, party_ledger AS party, amount::float, narration, entries, is_cancelled AS cancelled
       FROM tally_vouchers WHERE connection_id = $1 AND voucher_date BETWEEN $2 AND $3
         AND lower(concat_ws(' ', voucher_type, voucher_number, party_ledger, narration)) LIKE $4
       ORDER BY voucher_date DESC, voucher_number LIMIT ${size} OFFSET ${(page - 1) * size}`, [ctx.connection.id, from, to, q])
    return NextResponse.json({ rows, page })
  }
  const { rows } = await pool.query(
    `SELECT guid, name, parent, gstin, opening_balance::float AS "openingBalance", closing_balance::float AS "closingBalance", synced_at AS "syncedAt"
     FROM tally_ledgers WHERE connection_id = $1 AND lower(concat_ws(' ', name, parent, gstin)) LIKE $2 ORDER BY lower(name) LIMIT ${size} OFFSET ${(page - 1) * size}`,
    [ctx.connection.id, q])
  return NextResponse.json({ rows, page })
}

const actionSchema = z.object({
  action: z.enum(['test', 'sync']),
  kind: z.enum(['ledgers', 'vouchers', 'all']).optional().default('all'),
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
})

/** Test the connection or run a sync (needs Import or Manage settings on Integrations). */
async function handlePOST(request: Request, { params }: Params) {
  const ctx = await load(request, params)
  if ('response' in ctx) return ctx.response
  const parsed = actionSchema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: 'Choose test or sync.' }, { status: 400 })
  if (!ctx.sync) return NextResponse.json({ error: 'You need Import or Manage settings on Integrations & data sources.' }, { status: 403 })
  if (parsed.data.action === 'test') {
    const result = await testConnection(ctx.connection)
    return NextResponse.json(result, { status: result.ok ? 200 : 502 })
  }
  const today = new Date().toISOString().slice(0, 10)
  // Default period: the current Indian financial year (from 1 April).
  const now = new Date()
  const fyStart = `${now.getUTCMonth() >= 3 ? now.getUTCFullYear() : now.getUTCFullYear() - 1}-04-01`
  const from = parsed.data.from ?? ctx.connection.sync_from ?? fyStart
  const to = parsed.data.to ?? today
  if (from > to) return NextResponse.json({ error: 'From date is after To date.' }, { status: 400 })
  const result = await runSync(ctx.connection, parsed.data.kind, from, to, ctx.user.email)
  return NextResponse.json(result, { status: result.ok ? 200 : 502 })
}

async function handlePATCH(request: Request, { params }: Params) {
  const ctx = await load(request, params)
  if ('response' in ctx) return ctx.response
  if (!ctx.manage) return NextResponse.json({ error: 'You need Manage settings on Integrations & data sources.' }, { status: 403 })
  const parsed = connectionSchema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ') }, { status: 400 })
  const c = parsed.data
  const moved = c.host !== ctx.connection.host || c.port !== ctx.connection.port
  await pool.query(
    `UPDATE tally_connections SET name = $2, host = $3, port = $4, tally_company = $5, company_id = $6, sync_from = $7, enabled = $8, updated_at = now(),
       request_style = CASE WHEN $9 THEN NULL ELSE request_style END WHERE id = $1`,
    [ctx.connection.id, c.name, c.host, c.port, c.tallyCompany, c.companyId || null, c.syncFrom || null, c.enabled, moved])
  return NextResponse.json({ saved: true })
}

async function handleDELETE(request: Request, { params }: Params) {
  const ctx = await load(request, params)
  if ('response' in ctx) return ctx.response
  if (!(ctx.manage && (isInitialAdmin(ctx.user) || hasRight(ctx.user, SURFACE, 'delete')))) {
    return NextResponse.json({ error: 'You need Delete and Manage settings on Integrations & data sources.' }, { status: 403 })
  }
  await pool.query('DELETE FROM tally_connections WHERE id = $1', [ctx.connection.id])
  return NextResponse.json({ deleted: true })
}

export const GET = withTenant(handleGET)
export const POST = withTenant(handlePOST)
export const PATCH = withTenant(handlePATCH)
export const DELETE = withTenant(handleDELETE)
