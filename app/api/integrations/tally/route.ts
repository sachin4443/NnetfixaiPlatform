import { NextResponse } from 'next/server'
import { pool } from '@/lib/db/index'
import { withTenant } from '@/lib/db/tenant-context'
import { connectionSchema } from '@/lib/tally/schema'
import { apiAuthError, hasRight, isInitialAdmin, requireApiUser } from '@/lib/require-api-user'

export const dynamic = 'force-dynamic'

const SURFACE = 'Integrations & data sources'


async function handleGET(request: Request) {
  const user = await requireApiUser(request)
  if (!user) return apiAuthError(request)
  const { rows: connections } = await pool.query(
    `SELECT c.id, c.name, c.host, c.port, c.tally_company AS "tallyCompany", c.company_id AS "companyId", c.product, c.product_version AS "productVersion",
       c.request_style AS "requestStyle", c.enabled, to_char(c.sync_from, 'YYYY-MM-DD') AS "syncFrom", c.last_tested_at AS "lastTestedAt", c.last_test_ok AS "lastTestOk",
       c.last_test_message AS "lastTestMessage", c.last_synced_at AS "lastSyncedAt",
       (SELECT count(*)::int FROM tally_ledgers l WHERE l.connection_id = c.id) AS ledgers,
       (SELECT count(*)::int FROM tally_vouchers v WHERE v.connection_id = c.id) AS vouchers
     FROM tally_connections c WHERE c.owner_user_id = $1 ORDER BY c.created_at`, [user.id])
  const { rows: runs } = await pool.query(
    `SELECT r.id, r.connection_id AS "connectionId", r.kind, r.status, to_char(r.from_date, 'YYYY-MM-DD') AS "fromDate", to_char(r.to_date, 'YYYY-MM-DD') AS "toDate",
       r.ledgers_upserted AS ledgers, r.vouchers_upserted AS vouchers, r.error, r.started_by AS "startedBy", r.started_at AS "startedAt", r.finished_at AS "finishedAt"
     FROM tally_sync_runs r JOIN tally_connections c ON c.id = r.connection_id WHERE c.owner_user_id = $1 ORDER BY r.started_at DESC LIMIT 50`, [user.id])
  const canManage = isInitialAdmin(user) || hasRight(user, SURFACE, 'manage_settings')
  return NextResponse.json({ connections, runs, canManage, canSync: canManage || hasRight(user, SURFACE, 'import') })
}

async function handlePOST(request: Request) {
  const user = await requireApiUser(request)
  if (!user) return apiAuthError(request)
  if (!(isInitialAdmin(user) || hasRight(user, SURFACE, 'manage_settings'))) {
    return NextResponse.json({ error: 'You need "Manage settings" on Integrations & data sources to add a Tally connection.' }, { status: 403 })
  }
  const parsed = connectionSchema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ') }, { status: 400 })
  const c = parsed.data
  const { rows: [row] } = await pool.query(
    `INSERT INTO tally_connections (owner_user_id, name, host, port, tally_company, company_id, sync_from, enabled, created_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id`,
    [user.id, c.name, c.host, c.port, c.tallyCompany, c.companyId || null, c.syncFrom || null, c.enabled, user.email])
  return NextResponse.json({ id: row.id }, { status: 201 })
}

export const GET = withTenant(handleGET)
export const POST = withTenant(handlePOST)
