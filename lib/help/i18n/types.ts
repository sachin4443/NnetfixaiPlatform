import type { Audience } from '../content'

/** A translation of the help content. Menu names follow lib/i18n/messages.ts; button names inside screens stay in English, in quotes, as they appear on screen. */
export type HelpTranslation = {
  articles: Record<string, { title: string; summary: string; steps: string[] }>
  menus: Record<string, string>
  tours: Record<string, Array<{ title: string; body: string }>>
  suggestions: Record<Audience, string[]>
  phrases: {
    menuIn: (menu: string, group: string, description: string) => string
    notFound: string
    adminDoes: (title: string) => string
    rootDoes: (title: string) => string
    insideOrganisation: (title: string) => string
    yourAdminDoes: (title: string) => string
    missingRight: (action: string, surface: string) => string
  }
}
