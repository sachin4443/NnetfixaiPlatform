import { apiAuthError } from '@/lib/require-api-user'
import { activeGroupId } from '@/lib/groups/business-groups'
import { NextResponse, type NextRequest } from 'next/server'
import { sql } from 'drizzle-orm'
import { db } from '@/lib/db/index'
import { crudContext, engineActor, resolveGstActor } from '@/lib/gst-intelligence/api-context'
import { getLookups } from '@/lib/gst-intelligence/crud'
import { ensureGstSchema } from '@/lib/gst-intelligence/ddl'
import { computeCommandInsights, loadEngineConfig } from '@/lib/gst-intelligence/engines'
import { GST_AGENTS, JURISDICTIONS, MCP_TOOLS } from '@/lib/gst-intelligence/constants'
import { withTenant } from '@/lib/db/tenant-context'

export const dynamic = 'force-dynamic'

/**
 * One call that gives the GST Intelligence workspace everything it needs to
 * render: the company list, the jurisdictions, reference lookups for every
 * foreign key, the saved engine configuration, the twelve Command Center KPIs
 * and a record count per entity for the navigation badges.
 */
async function handleGET(request: NextRequest) {
  const actor = await resolveGstActor(request)
  if (!actor) return apiAuthError(request)

  await ensureGstSchema()

  const searchParams = request.nextUrl.searchParams
  const groupId = await activeGroupId(request, actor.userId)
  const context = { ...crudContext(actor, searchParams), groupId }
  const [companies, jurisdictions, config, lookups, insights] = await Promise.all([
    db.execute(
      // Every company with its group: the header picks the group first, then the company.
      sql`select id, company_code, legal_name, trade_name, city, state, status, gstin, business_group_id
          from organization_master_companies
          where owner_user_id = ${actor.userId}
          order by legal_name asc
          limit 5000`,
    ),
    db.execute(
      sql`select jurisdiction_code, name, jurisdiction_type, gst_state_code, local_tax_head
          from gst.jurisdictions where owner_user_id = ${actor.userId}
          order by jurisdiction_type asc, name asc`,
    ),
    loadEngineConfig(actor.userId),
    getLookups(context),
    computeCommandInsights(engineActor(actor, context.companyId)),
  ])

  return NextResponse.json({
    companies: (companies.rows as Record<string, unknown>[]).map((row) => ({
      id: String(row.id),
      code: String(row.company_code ?? ''),
      name: String(row.legal_name ?? ''),
      tradeName: row.trade_name ? String(row.trade_name) : null,
      city: row.city ? String(row.city) : null,
      state: row.state ? String(row.state) : null,
      status: String(row.status ?? 'Active'),
      gstin: row.gstin ? String(row.gstin) : null,
      groupId: row.business_group_id ? String(row.business_group_id) : null,
    })),
    jurisdictions: (jurisdictions.rows as Record<string, unknown>[]).map((row) => ({
      code: String(row.jurisdiction_code),
      name: String(row.name),
      type: String(row.jurisdiction_type),
      gstStateCode: row.gst_state_code ? String(row.gst_state_code) : null,
      localTaxHead: String(row.local_tax_head ?? ''),
    })),
    statutoryJurisdictions: JURISDICTIONS.length,
    selectedCompanyId: context.companyId,
    selectedJurisdictionCode: context.jurisdictionCode,
    lookups,
    insights,
    counts: insights.counts,
    engineConfig: config,
    agents: GST_AGENTS.map((agent) => ({ key: agent.key, name: agent.name, focus: agent.focus })),
    mcpTools: MCP_TOOLS.map((tool) => ({ name: tool.name, purpose: tool.purpose, sideEffect: tool.sideEffect, guarded: tool.guarded })),
  })
}

// Each request runs in its own organisation context (see lib/db/tenant-context.ts).
export const GET = withTenant(handleGET)
