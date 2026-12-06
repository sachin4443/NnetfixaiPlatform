import { z } from 'zod'
import { connectionFor } from '@/lib/db/index'
import { masterPool } from '@/lib/db/master'
import { withTenant } from '@/lib/db/tenant-context'
import { RESET_SCOPES, ResetBlocked, resetOrganizationData, resetPreview, type ResetScope } from '@/lib/saas/reset'
import { audit, json, requireRoot, zodMessage } from '@/lib/saas/root-api'

export const dynamic = 'force-dynamic'
export const maxDuration = 300

type Params = { params: Promise<{ id: string }> }
const UUID = /^[0-9a-f-]{36}$/i

async function organization(id: string) {
  if (!UUID.test(id)) return null
  const { rows: [o] } = await masterPool.query<{ id: string; code: string; name: string; database_name: string; provisioning_status: string }>(
    'SELECT id, code, name, database_name, provisioning_status FROM organizations WHERE id = $1', [id])
  return o ?? null
}

/** Counts of what a reset would remove (no business data is returned). */
async function handleGET(request: Request, { params }: Params) {
  const gate = await requireRoot(request)
  if (!gate.ok) return gate.response
  const o = await organization((await params).id)
  if (!o) return json({ error: 'Organisation not found.' }, 404)
  if (o.provisioning_status !== 'Ready') return json({ error: 'The organisation database is not ready.' }, 409)
  const counts = await resetPreview(connectionFor(o.database_name).pool)
  return json({ code: o.code, scopes: RESET_SCOPES, counts })
}

const schema = z.object({
  scopes: z.array(z.enum(Object.keys(RESET_SCOPES) as [ResetScope, ...ResetScope[]])).min(1, 'Choose what to clear.'),
  confirm: z.string().trim(),
  reason: z.string().trim().min(5, 'Give a reason of at least 5 characters.').max(500),
})

async function handlePOST(request: Request, { params }: Params) {
  const gate = await requireRoot(request)
  if (!gate.ok) return gate.response
  const o = await organization((await params).id)
  if (!o) return json({ error: 'Organisation not found.' }, 404)
  if (o.provisioning_status !== 'Ready') return json({ error: 'The organisation database is not ready.' }, 409)
  const parsed = schema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return json({ error: zodMessage(parsed.error) }, 400)
  if (parsed.data.confirm.toUpperCase() !== o.code.toUpperCase()) return json({ error: `Type the organisation code ${o.code} to confirm.` }, 400)
  try {
    const removed = await resetOrganizationData(connectionFor(o.database_name).pool, parsed.data.scopes)
    await audit(gate.root, 'organization_data_reset', o.id, o.code, { scopes: parsed.data.scopes, reason: parsed.data.reason, removed })
    return json({ removed })
  } catch (error) {
    if (error instanceof ResetBlocked) return json({ error: error.message }, 409)
    console.error('organisation data reset failed', (error as Error).message)
    return json({ error: 'The reset failed and nothing was deleted.' }, 500)
  }
}

export const GET = withTenant(handleGET)
export const POST = withTenant(handlePOST)
