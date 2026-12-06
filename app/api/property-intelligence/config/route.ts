import { apiAuthError } from '@/lib/require-api-user'
import { NextResponse, type NextRequest } from 'next/server'
import { sql } from 'drizzle-orm'
import { db } from '@/lib/db/index'
import { resolvePropertyActor } from '@/lib/property-intelligence/api-context'
import { ensurePropertyIntelligenceSchema } from '@/lib/property-intelligence/ddl'
import { ENGINE_CONFIG_DEFAULTS, SPECIAL_CHECKS, AI_AGENTS } from '@/lib/property-intelligence/constants'
import { withTenant } from '@/lib/db/tenant-context'

export const dynamic = 'force-dynamic'

const CONFIG_KEYS = Object.keys(ENGINE_CONFIG_DEFAULTS) as (keyof typeof ENGINE_CONFIG_DEFAULTS)[]

async function handleGET(request: NextRequest) {
  const actor = await resolvePropertyActor(request)
  if (!actor) return apiAuthError(request)
  await ensurePropertyIntelligenceSchema()

  const result = await db.execute(
    sql`select config, enabled_special_checks, enabled_agents, updated_by, updated_at
        from property_engine_config where owner_user_id = ${actor.userId} limit 1`,
  )
  const row = result.rows[0] as Record<string, unknown> | undefined

  return NextResponse.json({
    config: { ...ENGINE_CONFIG_DEFAULTS, ...((row?.config as Record<string, unknown>) ?? {}) },
    enabledSpecialChecks: (row?.enabled_special_checks as string[] | undefined) ?? SPECIAL_CHECKS.map((check) => check.key),
    enabledAgents: (row?.enabled_agents as string[] | undefined) ?? AI_AGENTS.map((agent) => agent.key),
    specialChecks: SPECIAL_CHECKS,
    agents: AI_AGENTS,
    updatedBy: row?.updated_by ? String(row.updated_by) : null,
    updatedAt: row?.updated_at ? String(row.updated_at) : null,
  })
}

async function handlePUT(request: NextRequest) {
  const actor = await resolvePropertyActor(request)
  if (!actor) return apiAuthError(request)
  await ensurePropertyIntelligenceSchema()

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null
  if (!body) return NextResponse.json({ error: 'No configuration supplied' }, { status: 400 })

  const config: Record<string, unknown> = { ...ENGINE_CONFIG_DEFAULTS }
  for (const key of CONFIG_KEYS) {
    const incoming = body[key]
    if (incoming === undefined) continue
    const fallback = ENGINE_CONFIG_DEFAULTS[key]
    if (typeof fallback === 'number') {
      const parsed = Number(incoming)
      if (!Number.isFinite(parsed)) return NextResponse.json({ error: `${key} must be a number` }, { status: 400 })
      config[key] = parsed
    } else if (typeof fallback === 'boolean') {
      config[key] = incoming === true || incoming === 'true'
    } else {
      config[key] = String(incoming)
    }
  }

  const validChecks: Set<string> = new Set(SPECIAL_CHECKS.map((check) => check.key))
  const validAgents: Set<string> = new Set(AI_AGENTS.map((agent) => agent.key))
  const enabledSpecialChecks = Array.isArray(body.enabledSpecialChecks)
    ? (body.enabledSpecialChecks as unknown[]).map(String).filter((key) => validChecks.has(key))
    : SPECIAL_CHECKS.map((check) => check.key)
  const enabledAgents = Array.isArray(body.enabledAgents)
    ? (body.enabledAgents as unknown[]).map(String).filter((key) => validAgents.has(key))
    : AI_AGENTS.map((agent) => agent.key)

  await db.execute(
    sql`insert into property_engine_config (owner_user_id, config, enabled_special_checks, enabled_agents, created_by, updated_by)
        values (${actor.userId}, ${JSON.stringify(config)}::jsonb, ${JSON.stringify(enabledSpecialChecks)}::jsonb, ${JSON.stringify(enabledAgents)}::jsonb, ${actor.userName}, ${actor.userName})
        on conflict (owner_user_id) do update set
          config = excluded.config,
          enabled_special_checks = excluded.enabled_special_checks,
          enabled_agents = excluded.enabled_agents,
          updated_by = excluded.updated_by,
          updated_at = now()`,
  )

  return NextResponse.json({ config, enabledSpecialChecks, enabledAgents })
}

// Each request runs in its own organisation context (see lib/db/tenant-context.ts).
export const GET = withTenant(handleGET)
export const PUT = withTenant(handlePUT)
