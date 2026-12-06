import { z } from 'zod'
import { auth } from '@/lib/auth'
import { masterPool, platformAudit } from '@/lib/db/master'
import { withTenant } from '@/lib/db/tenant-context'
import { loadProfile } from '@/lib/account/profile'
import { HELP_LANGUAGES, PORTAL_LANGUAGES } from '@/lib/i18n/languages'
import { json } from '@/lib/saas/root-api'

export const dynamic = 'force-dynamic'

const schema = z.object({
  // Only the Root Administrator changes their name here: an organisation user's name belongs to their administrator's directory.
  name: z.string().trim().min(2, 'Name: at least 2 characters').max(80).optional(),
  phone: z.string().trim().max(20).regex(/^[+0-9 ()-]*$/, 'Phone: digits, spaces, +, - and brackets only').optional(),
  jobTitle: z.string().trim().max(80).optional(),
  language: z.enum(PORTAL_LANGUAGES.map((l) => l.code) as [string, ...string[]]).optional(),
  helpLanguage: z.enum(HELP_LANGUAGES.map((l) => l.code) as [string, ...string[]]).optional(),
})

async function session(request: Request) {
  const result = await auth.api.getSession({ headers: request.headers })
  return result?.user ? result : null
}

/** Your own profile: name, email, phone, job title, photo, languages. */
async function handleGET(request: Request) {
  const s = await session(request)
  if (!s) return json({ error: 'Please sign in again.' }, 401)
  const profile = await loadProfile(s.user.id)
  if (!profile) return json({ error: 'Please sign in again.' }, 401)
  const { rows: [flags] } = await masterPool.query('SELECT "isRootAdmin" FROM "user" WHERE id = $1', [s.user.id])
  return json({ profile, canEditName: Boolean(flags?.isRootAdmin) })
}

async function handlePATCH(request: Request) {
  const s = await session(request)
  if (!s) return json({ error: 'Please sign in again.' }, 401)
  const parsed = schema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return json({ error: parsed.error.issues[0]?.message ?? 'Check the details.' }, 400)
  const { rows: [flags] } = await masterPool.query('SELECT "isRootAdmin" FROM "user" WHERE id = $1', [s.user.id])
  const data = parsed.data
  if (data.name !== undefined && !flags?.isRootAdmin) return json({ error: 'Your name is managed by your organisation administrator.' }, 403)
  const sets: string[] = []
  const values: unknown[] = [s.user.id]
  const set = (column: string, value: unknown) => { values.push(value); sets.push(`"${column}" = $${values.length}`) }
  if (data.name !== undefined) set('name', data.name)
  if (data.phone !== undefined) set('phone', data.phone || null)
  if (data.jobTitle !== undefined) set('jobTitle', data.jobTitle || null)
  if (data.language !== undefined) set('language', data.language)
  if (data.helpLanguage !== undefined) set('helpLanguage', data.helpLanguage)
  if (!sets.length) return json({ error: 'Nothing to save.' }, 400)
  await loadProfile(s.user.id) // makes sure the profile columns exist
  await masterPool.query(`UPDATE "user" SET ${sets.join(', ')}, "updatedAt" = now() WHERE id = $1`, values)
  await platformAudit({ actorUserId: s.user.id, actorEmail: s.user.email, action: 'profile_updated', detail: { fields: Object.keys(data) } })
  return json({ profile: await loadProfile(s.user.id) })
}

export const GET = withTenant(handleGET)
export const PATCH = withTenant(handlePATCH)
