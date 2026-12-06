import { masterPool } from '@/lib/db/master'
import { withTenant } from '@/lib/db/tenant-context'
import { json, requireRoot } from '@/lib/saas/root-api'

export const dynamic = 'force-dynamic'

/** Platform audit trail and login history (?kind=logins). */
async function handleGET(request: Request) {
  const gate = await requireRoot(request)
  if (!gate.ok) return gate.response
  const params = new URL(request.url).searchParams
  const q = `%${(params.get('q') ?? '').trim().toLowerCase()}%`
  const limit = Math.min(Math.max(Number(params.get('limit')) || 200, 1), 1000)
  if (params.get('kind') === 'logins') {
    const failedOnly = params.get('failed') === '1'
    const { rows } = await masterPool.query(
      `SELECT l.email, l.success, l.ip, l.user_agent AS "userAgent", l.created_at AS "createdAt", o.name AS organization
       FROM login_events l LEFT JOIN organization_members m ON m.user_id = l.user_id LEFT JOIN organizations o ON o.id = m.organization_id
       WHERE lower(l.email) LIKE $1 AND ($2::boolean IS FALSE OR NOT l.success) ORDER BY l.created_at DESC LIMIT $3`, [q, failedOnly, limit])
    return json({ rows })
  }
  const { rows } = await masterPool.query(
    `SELECT a.id, a.action, a.actor_email AS actor, a.target, a.detail, a.ip, a.created_at AS "createdAt", o.name AS organization
     FROM platform_audit_log a LEFT JOIN organizations o ON o.id = a.organization_id
     WHERE lower(a.action || ' ' || a.actor_email || ' ' || COALESCE(a.target, '') || ' ' || COALESCE(o.name, '')) LIKE $1
     ORDER BY a.created_at DESC LIMIT $2`, [q, limit])
  return json({ rows })
}

export const GET = withTenant(handleGET)
