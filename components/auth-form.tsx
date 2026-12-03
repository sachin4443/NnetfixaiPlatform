'use client'

import { useState, type FormEvent } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { ArrowRight, ShieldCheck } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { authClient } from '@/lib/auth-client'

export function AuthForm({ mode, allowSignUp = false, setupReady = true }: { mode: 'sign-in' | 'sign-up'; allowSignUp?: boolean; setupReady?: boolean }) {
  const router = useRouter()
  const isSignUp = mode === 'sign-up'
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setError(null)
    setLoading(true)
    try {
      const result = isSignUp
        ? await authClient.signUp.email({ email, password, name })
        : await authClient.signIn.email({ email, password })
      if (result.error) {
        setError(result.error.message || 'Unable to authenticate with those details. Please try again.')
        return
      }
      router.replace('/')
      router.refresh()
    } catch (error) {
      setError(error instanceof Error && error.message ? error.message : 'Unable to authenticate with those details. Please try again.')
    } finally {
      setLoading(false)
    }
  }

  return (
    <main className="flex min-h-svh flex-col items-center justify-center gap-6 bg-muted px-4 py-10">
      <div className="flex items-center gap-2 text-sm font-medium text-foreground">
        <span className="flex size-6 items-center justify-center rounded-md bg-primary text-primary-foreground"><ShieldCheck className="size-4" aria-hidden="true" /></span>
        NETFIX AI
      </div>
      <section className="w-full max-w-sm rounded-xl border border-border bg-card text-card-foreground shadow-sm">
        <div className="flex flex-col gap-1.5 p-6 pb-0 text-center">
          <h1 className="text-xl font-semibold tracking-tight">{isSignUp ? 'Set up the workspace' : 'Welcome back'}</h1>
          <p className="text-sm text-muted-foreground text-pretty">{isSignUp ? 'Create the one-time administrator account for this protected workspace.' : 'Sign in with your work email to continue.'}</p>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-col gap-4 p-6">
          {isSignUp && <label className="grid gap-2 text-sm font-medium">Full name<Input value={name} onChange={(event) => setName(event.target.value)} autoComplete="name" required maxLength={120} disabled={!setupReady} /></label>}
          <label className="grid gap-2 text-sm font-medium">Work email<Input type="email" value={email} onChange={(event) => setEmail(event.target.value)} autoComplete="email" placeholder="name@company.com" required maxLength={254} disabled={isSignUp && !setupReady} /></label>
          <label className="grid gap-2 text-sm font-medium">Password<Input type="password" value={password} onChange={(event) => setPassword(event.target.value)} autoComplete={isSignUp ? 'new-password' : 'current-password'} minLength={isSignUp ? 8 : undefined} required disabled={isSignUp && !setupReady} /></label>
          {isSignUp && setupReady && <p className="text-xs leading-5 text-muted-foreground">Only the configured administrator email can register, and setup closes after the first account. Password recovery is not configured, so store your password securely.</p>}
          {isSignUp && !setupReady && <p className="text-sm text-destructive" role="alert">First-account setup is not configured. Set the administrator email in project environment variables.</p>}
          {error && <p className="rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive" role="alert">{error}</p>}
          <Button type="submit" className="w-full" disabled={loading || (isSignUp && !setupReady)}>{loading ? 'Please wait…' : isSignUp ? 'Create administrator account' : 'Sign in'}<ArrowRight data-icon="inline-end" /></Button>
          {!isSignUp && allowSignUp && <p className="text-center text-sm text-muted-foreground">First time here? <Link className="font-medium text-foreground underline underline-offset-4" href="/sign-up">Set up the workspace</Link></p>}
        </form>
      </section>
      <p className="text-xs text-muted-foreground">Protected workspace · access is logged</p>
    </main>
  )
}
