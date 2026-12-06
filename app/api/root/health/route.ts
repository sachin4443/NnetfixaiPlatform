import { withTenant } from '@/lib/db/tenant-context'
import { json, requireRoot } from '@/lib/saas/root-api'
import { systemHealth } from '@/lib/saas/system-health'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

/** Root → System health: databases, backups, restore drills, source monitor, reviews, MCP, AI. */
async function handleGET(request: Request) {
  const gate = await requireRoot(request)
  if (!gate.ok) return gate.response
  return json(await systemHealth())
}

export const GET = withTenant(handleGET)
