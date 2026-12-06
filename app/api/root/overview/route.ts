import { masterPool } from '@/lib/db/master'
import { withTenant } from '@/lib/db/tenant-context'
import { json, requireRoot } from '@/lib/saas/root-api'

export const dynamic = 'force-dynamic'

/** Platform dashboard: figures straight from the master database. */
async function handleGET(request: Request) {
  const gate = await requireRoot(request)
  if (!gate.ok) return gate.response
  const q = async <T,>(text: string, params: unknown[] = []) => (await masterPool.query(text, params)).rows as T[]
  const [counts] = await q<Record<string, number>>(`
    SELECT count(*)::int AS total,
      count(*) FILTER (WHERE status = 'Active')::int AS active,
      count(*) FILTER (WHERE status = 'Pending activation')::int AS pending,
      count(*) FILTER (WHERE status = 'Suspended')::int AS suspended,
      count(*) FILTER (WHERE status IN ('Inactive', 'Archived'))::int AS inactive,
      count(*) FILTER (WHERE provisioning_status = 'Failed')::int AS "provisioningFailed",
      count(*) FILTER (WHERE subscription_expiry IS NOT NULL AND subscription_expiry < current_date)::int AS expired,
      count(*) FILTER (WHERE subscription_expiry BETWEEN current_date AND current_date + 30)::int AS "expiringSoon"
    FROM organizations`)
  const [users] = await q<Record<string, number>>(`
    SELECT count(DISTINCT m.user_id)::int AS total, count(DISTINCT m.user_id) FILTER (WHERE m.status = 'Active')::int AS active
    FROM organization_members m`)
  const [logins] = await q<Record<string, number>>(`
    SELECT count(*) FILTER (WHERE success)::int AS ok, count(*) FILTER (WHERE NOT success)::int AS failed
    FROM login_events WHERE created_at > now() - interval '24 hours'`)
  const [billing] = await q<Record<string, string>>(`
    SELECT COALESCE(sum(total) FILTER (WHERE status = 'Paid'), 0)::text AS collected,
           COALESCE(sum(total) FILTER (WHERE status IN ('Pending', 'Overdue')), 0)::text AS outstanding,
           count(*) FILTER (WHERE status IN ('Pending', 'Overdue') AND due_at < current_date)::int AS overdue
    FROM platform_invoices`)
  const plans = await q(`
    SELECT p.code, p.name, p.is_free AS "isFree", count(o.id)::int AS organizations
    FROM subscription_plans p LEFT JOIN organizations o ON o.plan_id = p.id GROUP BY p.id ORDER BY p.sort_order`)
  const expiring = await q(`
    SELECT o.id, o.name, o.org_number AS "orgNumber", to_char(o.subscription_expiry, 'YYYY-MM-DD') AS expiry, p.name AS plan
    FROM organizations o LEFT JOIN subscription_plans p ON p.id = o.plan_id
    WHERE o.subscription_expiry IS NOT NULL AND o.subscription_expiry <= current_date + 30 AND o.status NOT IN ('Archived')
    ORDER BY o.subscription_expiry LIMIT 20`)
  const failedLogins = await q(`
    SELECT email, count(*)::int AS attempts, max(created_at) AS "lastAt" FROM login_events
    WHERE NOT success AND created_at > now() - interval '24 hours' GROUP BY email ORDER BY attempts DESC LIMIT 10`)
  const recent = await q(`
    SELECT a.action, a.actor_email AS actor, a.target, o.name AS organization, a.created_at AS "createdAt"
    FROM platform_audit_log a LEFT JOIN organizations o ON o.id = a.organization_id ORDER BY a.created_at DESC LIMIT 15`)
  const databases = await q<{ size: string }>(`SELECT pg_size_pretty(sum(pg_database_size(datname))) AS size FROM pg_database WHERE datname IN (SELECT database_name FROM organizations)`)
  return json({ organizations: counts, users, logins, billing, plans, expiring, failedLogins, recent, storage: databases[0]?.size ?? null })
}

export const GET = withTenant(handleGET)
