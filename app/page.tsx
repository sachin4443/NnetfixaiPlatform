import { headers } from 'next/headers'
import { redirect } from 'next/navigation'
import { NetfixCommandCenter } from '@/components/netfix-command-center'
import { BlockedScreen } from '@/components/saas/blocked-screen'
import { FirstLoginPassword } from '@/components/saas/change-password'
import { RootConsole } from '@/components/saas/root-console'
import { AccountProvider } from '@/components/account/account-provider'
import { loadProfile } from '@/lib/account/profile'
import { auth } from '@/lib/auth'
import { resolveTenant } from '@/lib/saas/tenant'

export const metadata = {
  title: 'VantaCore AI · Legal & Financial ERP',
  description: 'Enterprise legal, tax, finance and evidence intelligence.',
}

export const dynamic = 'force-dynamic'

export default async function Page() {
  const requestHeaders = await headers()
  const session = await auth.api.getSession({ headers: requestHeaders })
  if (!session?.user) redirect('/sign-in')

  const tenant = await resolveTenant(session.user.id, requestHeaders)
  if (!tenant) redirect('/sign-in')
  if (tenant.user.mustChangePassword) return <FirstLoginPassword email={tenant.user.email} />
  const profile = await loadProfile(session.user.id)
  if (!profile) redirect('/sign-in')
  if (tenant.kind === 'root') return <AccountProvider initial={profile}><RootConsole user={{ name: tenant.user.name, email: tenant.user.email }} /></AccountProvider>
  if (tenant.kind === 'blocked') {
    const title = tenant.organization?.status === 'Pending activation' ? 'Waiting for activation' : 'Access unavailable'
    return <BlockedScreen title={title} message={tenant.message} />
  }
  const o = tenant.organization
  return (
    <AccountProvider initial={profile}>
    <NetfixCommandCenter
      user={{ name: session.user.name, email: session.user.email }}
      organization={{ name: o.name, code: o.code, plan: o.planName, isFree: o.isFree, subscriptionExpiry: o.subscriptionExpiry, support: Boolean(tenant.supportSessionId), isAdmin: tenant.isOwner }}
    />
    </AccountProvider>
  )
}
