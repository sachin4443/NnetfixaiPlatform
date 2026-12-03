import { headers } from 'next/headers'
import { redirect } from 'next/navigation'
import { auth } from '@/lib/auth'
import { pool } from '@/lib/db/index'
import { AuthForm } from '@/components/auth-form'

export const runtime = 'nodejs'

export default async function SignInPage() {
  const session = await auth.api.getSession({ headers: await headers() })
  if (session?.user) redirect('/')

  const result = await pool.query<{ hasUser: boolean }>(
    'SELECT EXISTS (SELECT 1 FROM public."user" LIMIT 1) AS "hasUser"',
  )
  if (!result.rows[0]?.hasUser) {
    return <AuthForm mode="sign-up" setupReady={Boolean(process.env.INITIAL_ADMIN_EMAIL?.trim())} />
  }

  return <AuthForm mode="sign-in" />
}
