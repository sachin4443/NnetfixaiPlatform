import { NextResponse } from 'next/server'
import { withTenant } from '@/lib/db/tenant-context'
import { apiAuthError } from '@/lib/require-api-user'
import { activeGroupId } from '@/lib/groups/business-groups'
import { listCompanySenders, sendingMailboxes } from '@/lib/saas/company-mailer'
import { getSmtpSettings } from '@/lib/saas/mailer'
import { denied, requireOrgUser } from '@/lib/saas/org-api'

export const dynamic = 'force-dynamic'

/**
 * Every company of the organisation with the address its mails go out from:
 * its own sender, else the organisation server, else the platform server.
 */
async function handleGET(request: Request) {
  const user = await requireOrgUser(request)
  if (!user) return apiAuthError(request)
  if (!user.manage) return denied()
  try {
    const [companies, mailboxes, organization, platform] = await Promise.all([
      listCompanySenders(user.id, await activeGroupId(request, user.id)),
      sendingMailboxes(user.id),
      getSmtpSettings({ scope: 'organization', organizationId: user.organization.id }),
      getSmtpSettings({ scope: 'platform' }),
    ])
    const fallback = organization?.enabled
      ? { via: 'organization' as const, fromEmail: organization.fromEmail }
      : platform?.enabled ? { via: 'platform' as const, fromEmail: platform.fromEmail } : { via: 'none' as const, fromEmail: null }
    return NextResponse.json({
      fallback,
      mailboxes,
      companies: companies.map((company) => ({
        ...company,
        sendsFrom: company.mode && company.enabled ? company.fromEmail : fallback.fromEmail,
        via: company.mode && company.enabled ? 'company' : fallback.via,
      })),
    })
  } catch (error) {
    console.error('company email list failed', (error as Error).message)
    return NextResponse.json({ error: 'Could not load the company email settings.' }, { status: 500 })
  }
}

export const GET = withTenant(handleGET)
