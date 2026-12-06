import { SignOutButton } from '@/components/sign-out-button'

/** Organisation pending activation, suspended, expired, or login not linked. */
export function BlockedScreen({ title, message }: { title: string; message: string }) {
  return (
    <main className="flex min-h-screen items-center justify-center bg-[#f5f9fc] p-4">
      <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 text-center shadow-sm">
        <h1 className="mb-2 text-lg font-bold text-[#102d4b]">{title}</h1>
        <p className="mb-5 text-sm text-slate-600">{message}</p>
        <SignOutButton />
      </div>
    </main>
  )
}
