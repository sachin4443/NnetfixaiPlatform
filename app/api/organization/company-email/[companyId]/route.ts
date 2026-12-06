import { NextResponse } from 'next/server'
import { z } from 'zod'
import { platformAudit } from '@/lib/db/master'
import { withTenant } from '@/lib/db/tenant-context'
import { apiAuthError } from '@/lib/require-api-user'
import {
  CompanyEmailError, companyEmailInputSchema, companyEmailLog, deleteCompanyEmail, findCompany, getCompanyEmail, saveCompanyEmail, testCompanyEmail,
} from '@/lib/saas/company-mailer'
import { denied, requireOrgUser } from '@/lib/saas/org-api'

export const dynamic = 'force-dynamic'

type Params = { params: Promise<{ companyId: string }> }

/** One company's own outgoing email (own SMTP server or a connected mailbox). */
async function context(request: Request, params: Params['params']) {
  const user = await requireOrgUser(request)
  if (!user) return { response: apiAuthError(request) }
  if (!user.manage) return { response: denied() }
  const { companyId } = await params
  const company = await findCompany(user.id, companyId)
  if (!company) return { response: NextResponse.json({ error: 'Company not found.' }, { status: 404 }) }
  return { user, company }
}

function failed(error: unknown) {
  if (error instanceof CompanyEmailError) return NextResponse.json({ error: error.message }, { status: error.status })
  console.error('company email settings failed', (error as Error).message)
  return NextResponse.json({ error: 'Could not save the company email settings.' }, { status: 500 })
}

async function handleGET(request: Request, { params }: Params) {
  const ctx = await context(request, params)
  if ('response' in ctx) return ctx.response
  try {
    return NextResponse.json({
      company: ctx.company,
      settings: await getCompanyEmail(ctx.user.id, ctx.company.id),
      log: await companyEmailLog(ctx.user.organization.id, ctx.company.id),
    })
  } catch (error) {
    return failed(error)
  }
}

async function handlePUT(request: Request, { params }: Params) {
  const ctx = await context(request, params)
  if ('response' in ctx) return ctx.response
  const parsed = companyEmailInputSchema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues.map((i) => `${i.path.join('.') || 'mode'}: ${i.message}`).join('; ') }, { status: 400 })
  try {
    const settings = await saveCompanyEmail(ctx.user.id, ctx.company.id, parsed.data, ctx.user.email)
    await platformAudit({
      actorUserId: ctx.user.actorId, actorEmail: ctx.user.email, action: 'company_email_saved', organizationId: ctx.user.organization.id,
      target: `${ctx.company.companyCode} ${ctx.company.legalName}`.slice(0, 200),
      detail: { mode: parsed.data.mode, fromEmail: settings.fromEmail, enabled: settings.enabled, passwordChanged: parsed.data.mode === 'smtp' && Boolean(parsed.data.password) },
    })
    return NextResponse.json({ settings })
  } catch (error) {
    return failed(error)
  }
}

async function handlePOST(request: Request, { params }: Params) {
  const ctx = await context(request, params)
  if ('response' in ctx) return ctx.response
  const parsed = z.object({ to: z.string().trim().email() }).safeParse(await request.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: 'Enter the email address to send the test to.' }, { status: 400 })
  try {
    const result = await testCompanyEmail(ctx.user.organization.id, ctx.user.id, ctx.company, parsed.data.to)
    return NextResponse.json(result, { status: result.ok ? 200 : 502 })
  } catch (error) {
    return failed(error)
  }
}

async function handleDELETE(request: Request, { params }: Params) {
  const ctx = await context(request, params)
  if ('response' in ctx) return ctx.response
  try {
    await deleteCompanyEmail(ctx.user.id, ctx.company.id)
    await platformAudit({ actorUserId: ctx.user.actorId, actorEmail: ctx.user.email, action: 'company_email_deleted', organizationId: ctx.user.organization.id, target: `${ctx.company.companyCode} ${ctx.company.legalName}`.slice(0, 200) })
    return NextResponse.json({ deleted: true })
  } catch (error) {
    return failed(error)
  }
}

export const GET = withTenant(handleGET)
export const PUT = withTenant(handlePUT)
export const POST = withTenant(handlePOST)
export const DELETE = withTenant(handleDELETE)
