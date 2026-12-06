import { NextResponse } from 'next/server'
import { z } from 'zod'
import { platformAudit } from '@/lib/db/master'
import { withTenant } from '@/lib/db/tenant-context'
import { apiAuthError } from '@/lib/require-api-user'
import { deleteSmtpSettings, emailLog, getSmtpSettings, saveSmtpSettings, smtpInputSchema, testSmtp } from '@/lib/saas/mailer'
import { denied, requireOrgUser } from '@/lib/saas/org-api'

export const dynamic = 'force-dynamic'

/** The organisation's own SMTP server. Without one, the platform server is used. */
async function handleGET(request: Request) {
  const user = await requireOrgUser(request)
  if (!user) return apiAuthError(request)
  if (!user.manage) return denied()
  const settings = await getSmtpSettings({ scope: 'organization', organizationId: user.organization.id })
  const platform = await getSmtpSettings({ scope: 'platform' })
  return NextResponse.json({
    settings,
    platformAvailable: Boolean(platform?.enabled),
    log: await emailLog(user.organization.id, 50),
  })
}

async function handlePUT(request: Request) {
  const user = await requireOrgUser(request)
  if (!user) return apiAuthError(request)
  if (!user.manage) return denied()
  const parsed = smtpInputSchema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ') }, { status: 400 })
  const settings = await saveSmtpSettings({ scope: 'organization', organizationId: user.organization.id }, parsed.data, user.email)
  await platformAudit({ actorUserId: user.actorId, actorEmail: user.email, action: 'smtp_settings_saved', organizationId: user.organization.id, target: `${parsed.data.host}:${parsed.data.port}`, detail: { scope: 'organization', passwordChanged: Boolean(parsed.data.password) } })
  return NextResponse.json({ settings })
}

async function handlePOST(request: Request) {
  const user = await requireOrgUser(request)
  if (!user) return apiAuthError(request)
  if (!user.manage) return denied()
  const parsed = z.object({ to: z.string().trim().email() }).safeParse(await request.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: 'Enter the email address to send the test to.' }, { status: 400 })
  const result = await testSmtp({ scope: 'organization', organizationId: user.organization.id }, parsed.data.to, user.organization.name)
  return NextResponse.json(result, { status: result.ok ? 200 : 502 })
}

async function handleDELETE(request: Request) {
  const user = await requireOrgUser(request)
  if (!user) return apiAuthError(request)
  if (!user.manage) return denied()
  await deleteSmtpSettings({ scope: 'organization', organizationId: user.organization.id })
  await platformAudit({ actorUserId: user.actorId, actorEmail: user.email, action: 'smtp_settings_deleted', organizationId: user.organization.id })
  return NextResponse.json({ deleted: true })
}

export const GET = withTenant(handleGET)
export const PUT = withTenant(handlePUT)
export const POST = withTenant(handlePOST)
export const DELETE = withTenant(handleDELETE)
