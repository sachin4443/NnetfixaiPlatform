import { z } from 'zod'
import { withTenant } from '@/lib/db/tenant-context'
import { deleteSmtpSettings, emailLog, getSmtpSettings, saveSmtpSettings, smtpInputSchema, testSmtp, type SmtpScope } from '@/lib/saas/mailer'
import { audit, json, requireRoot, zodMessage } from '@/lib/saas/root-api'
import { getOrganization } from '@/lib/saas/tenant'

export const dynamic = 'force-dynamic'

/** ?organizationId= for an organisation's own server; without it, the platform default. */
async function target(request: Request): Promise<{ scope: SmtpScope; name: string } | null> {
  const organizationId = new URL(request.url).searchParams.get('organizationId')
  if (!organizationId) return { scope: { scope: 'platform' }, name: 'VantaCore AI' }
  if (!/^[0-9a-f-]{36}$/i.test(organizationId)) return null
  const organization = await getOrganization(organizationId)
  return organization ? { scope: { scope: 'organization', organizationId }, name: organization.name } : null
}

async function handleGET(request: Request) {
  const gate = await requireRoot(request)
  if (!gate.ok) return gate.response
  const t = await target(request)
  if (!t) return json({ error: 'Organisation not found.' }, 404)
  return json({ settings: await getSmtpSettings(t.scope), log: await emailLog(t.scope.scope === 'organization' ? t.scope.organizationId : null, 50) })
}

async function handlePUT(request: Request) {
  const gate = await requireRoot(request)
  if (!gate.ok) return gate.response
  const t = await target(request)
  if (!t) return json({ error: 'Organisation not found.' }, 404)
  const parsed = smtpInputSchema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return json({ error: zodMessage(parsed.error) }, 400)
  const settings = await saveSmtpSettings(t.scope, parsed.data, gate.root.email)
  await audit(gate.root, 'smtp_settings_saved', t.scope.scope === 'organization' ? t.scope.organizationId : null, `${parsed.data.host}:${parsed.data.port}`, { scope: t.scope.scope, passwordChanged: Boolean(parsed.data.password) })
  return json({ settings })
}

const testSchema = z.object({ to: z.string().trim().email() })

async function handlePOST(request: Request) {
  const gate = await requireRoot(request)
  if (!gate.ok) return gate.response
  const t = await target(request)
  if (!t) return json({ error: 'Organisation not found.' }, 404)
  const parsed = testSchema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return json({ error: 'Enter the email address to send the test to.' }, 400)
  const result = await testSmtp(t.scope, parsed.data.to, t.name)
  await audit(gate.root, 'smtp_test', t.scope.scope === 'organization' ? t.scope.organizationId : null, parsed.data.to, { ok: result.ok })
  return json(result, result.ok ? 200 : 502)
}

async function handleDELETE(request: Request) {
  const gate = await requireRoot(request)
  if (!gate.ok) return gate.response
  const t = await target(request)
  if (!t) return json({ error: 'Organisation not found.' }, 404)
  await deleteSmtpSettings(t.scope)
  await audit(gate.root, 'smtp_settings_deleted', t.scope.scope === 'organization' ? t.scope.organizationId : null, t.scope.scope)
  return json({ deleted: true })
}

export const GET = withTenant(handleGET)
export const PUT = withTenant(handlePUT)
export const POST = withTenant(handlePOST)
export const DELETE = withTenant(handleDELETE)
