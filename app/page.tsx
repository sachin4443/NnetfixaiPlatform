import { headers } from 'next/headers'
import { redirect } from 'next/navigation'
import { NetfixCommandCenter } from '@/components/netfix-command-center'
import { auth } from '@/lib/auth'

export const metadata = {
  title: 'NETFIX AI · MARG Intelligence',
  description: 'Enterprise legal, tax and evidence intelligence for MARG Group.',
}

export default async function Page() {
  const session = await auth.api.getSession({ headers: await headers() })
  if (!session?.user) redirect('/sign-in')

  return <NetfixCommandCenter user={{ name: session.user.name, email: session.user.email }} />
}
