import { apiAuthError } from '@/lib/require-api-user'
import { activeGroupId } from '@/lib/groups/business-groups'
import { NextResponse, type NextRequest } from 'next/server'
import { sql } from 'drizzle-orm'
import { db } from '@/lib/db/index'
import { crudContext, resolvePropertyActor } from '@/lib/property-intelligence/api-context'
import { getLookups } from '@/lib/property-intelligence/crud'
import { ensurePropertyIntelligenceSchema } from '@/lib/property-intelligence/ddl'
import { computePortfolioInsights } from '@/lib/property-intelligence/engines'
import { ENGINE_CONFIG_DEFAULTS } from '@/lib/property-intelligence/constants'
import { ENTITIES } from '@/lib/property-intelligence/registry'
import { withTenant } from '@/lib/db/tenant-context'

export const dynamic = 'force-dynamic'

/**
 * One call that gives the Property Intelligence workspace everything it needs
 * to render: the company list, the properties under each company, reference
 * lookups for every foreign key, the saved engine configuration, portfolio
 * KPIs and a record count per entity for the navigation badges.
 */
async function handleGET(request: NextRequest) {
  const actor = await resolvePropertyActor(request)
  if (!actor) return apiAuthError(request)

  await ensurePropertyIntelligenceSchema()

  const searchParams = request.nextUrl.searchParams
  const context = crudContext(actor, searchParams)

  const groupId = await activeGroupId(request, actor.userId)
  const [companies, config, lookups, insights, counts] = await Promise.all([
    db.execute(
      sql`select id, company_code, legal_name, trade_name, city, state, status
          from organization_master_companies
          where owner_user_id = ${actor.userId}
          ${groupId ? sql`and business_group_id = ${groupId}` : sql``}
          order by legal_name asc
          limit 5000`,
    ),
    db.execute(sql`select config, enabled_special_checks, enabled_agents from property_engine_config where owner_user_id = ${actor.userId} limit 1`),
    getLookups(context),
    computePortfolioInsights({ userId: actor.userId, name: actor.userName, companyId: context.companyId }),
    entityCounts(actor.userId, context.companyId ?? null),
  ])

  const configRow = config.rows[0] as { config?: unknown; enabled_special_checks?: unknown; enabled_agents?: unknown } | undefined

  return NextResponse.json({
    companies: (companies.rows as Record<string, unknown>[]).map((row) => ({
      id: String(row.id),
      code: String(row.company_code ?? ''),
      name: String(row.legal_name ?? ''),
      tradeName: row.trade_name ? String(row.trade_name) : null,
      city: row.city ? String(row.city) : null,
      state: row.state ? String(row.state) : null,
      status: String(row.status ?? 'Active'),
    })),
    selectedCompanyId: context.companyId,
    lookups,
    insights,
    counts,
    engineConfig: {
      ...ENGINE_CONFIG_DEFAULTS,
      ...((configRow?.config as Record<string, unknown>) ?? {}),
    },
    enabledSpecialChecks: (configRow?.enabled_special_checks as string[] | undefined) ?? [],
    enabledAgents: (configRow?.enabled_agents as string[] | undefined) ?? [],
  })
}

/** Record count per entity, resolved in a single UNION ALL query. */
async function entityCounts(ownerUserId: string, companyId: string | null) {
  const parts = ENTITIES.map((entity) => {
    const scoped = (entity.scope === 'company' || entity.scope === 'property') && companyId
    return sql`select ${entity.key} as entity, count(*)::int as total from ${sql.identifier(entity.table)}
               where owner_user_id = ${ownerUserId}${scoped ? sql` and company_id = ${companyId}` : sql``}`
  })

  const result = await db.execute(sql.join(parts, sql` union all `))
  const counts: Record<string, number> = Object.fromEntries(ENTITIES.map((entity) => [entity.key, 0]))
  for (const row of result.rows as { entity: string; total: number }[]) {
    counts[row.entity] = Number(row.total ?? 0)
  }
  return counts
}

// Each request runs in its own organisation context (see lib/db/tenant-context.ts).
export const GET = withTenant(handleGET)
