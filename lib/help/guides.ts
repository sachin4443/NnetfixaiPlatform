import type { Audience } from '@/lib/help/content'

/**
 * The PDF guides in docs/pdf (built by scripts/docs/build-pdfs.mjs) and who may download each.
 * An organisation administrator also gets the company user guide, to hand to their users.
 */
export type GuideFile = { key: string; file: string; title: string; description: string; audiences: Audience[] }

export const GUIDES: GuideFile[] = [
  { key: 'root-admin', file: 'NetfixAI-Root-Admin-Guide.pdf', title: 'Root Administrator guide', description: 'Organisations, plans, billing, email, audit, support sessions.', audiences: ['root'] },
  { key: 'organisation-admin', file: 'NetfixAI-Organisation-Admin-Guide.pdf', title: 'Organisation administrator guide', description: 'Users, logins, rights, companies, employees, imports, Tally, settings.', audiences: ['root', 'org-admin'] },
  { key: 'company-user', file: 'NetfixAI-Company-User-Guide.pdf', title: 'Company user guide', description: 'Signing in, menus, rights, employees, imports, password.', audiences: ['root', 'org-admin', 'user'] },
  { key: 'test-report', file: 'NetfixAI-Test-Report.pdf', title: 'Test report', description: 'Every automated test run and its result.', audiences: ['root'] },
]

export const guidesFor = (audience: Audience) => GUIDES.filter((g) => g.audiences.includes(audience))
