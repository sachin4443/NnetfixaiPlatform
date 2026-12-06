import { masterPool } from '@/lib/db/master'
import { ensureMasterSchema } from '@/lib/saas/master-schema'
import { isHelpLanguage, isPortalLanguage, type HelpLanguage, type PortalLanguage } from '@/lib/i18n/languages'

export type MyProfile = {
  name: string
  email: string
  phone: string
  jobTitle: string
  language: PortalLanguage
  helpLanguage: HelpLanguage
  hasPhoto: boolean
  photoVersion: string
}

/** The signed-in person's own profile, from the master database. */
export async function loadProfile(userId: string): Promise<MyProfile | null> {
  await ensureMasterSchema()
  const { rows: [row] } = await masterPool.query(
    `SELECT name, email, phone, "jobTitle", language, "helpLanguage", "photoPath", "updatedAt" FROM "user" WHERE id = $1`, [userId])
  if (!row) return null
  const language = isPortalLanguage(row.language) ? row.language : 'en'
  return {
    name: row.name,
    email: row.email,
    phone: row.phone ?? '',
    jobTitle: row.jobTitle ?? '',
    language,
    helpLanguage: isHelpLanguage(row.helpLanguage) ? row.helpLanguage : language,
    hasPhoto: Boolean(row.photoPath),
    photoVersion: row.updatedAt ? new Date(row.updatedAt).getTime().toString(36) : '0',
  }
}
