import { ORG_MENUS, ROOT_MENUS, SUGGESTIONS, type Audience, type HelpArticle, type Tour } from '../content'
import { menuText } from '@/lib/i18n/messages'
import type { HelpLanguage, PortalLanguage } from '@/lib/i18n/languages'
import { HI } from './hi'
import { TA } from './ta'
import type { HelpTranslation } from './types'

/** Built-in translations of the help content (English is the source; Hinglish lives in content.ts). */
export const HELP_TRANSLATIONS: Record<'hi' | 'ta', HelpTranslation> = { hi: HI, ta: TA }

export const BUILT_IN: HelpLanguage[] = ['en', 'hi', 'hinglish', 'ta']
export const isBuiltIn = (language: HelpLanguage): language is PortalLanguage => BUILT_IN.includes(language)

const EN_SUGGESTIONS: Record<Audience, string[]> = {
  root: ['How do I create a new organisation?', 'How do I activate an organisation?', 'How do I change a plan or expiry?', 'Reset an organisation admin password', 'How do I change my photo or language?'],
  'org-admin': ['How do I activate a user?', 'How do I give rights to a user?', 'How do I add a new user?', 'How do I connect Tally?', 'Where are the settings?', 'Import employees from Excel'],
  user: ['How do I change my password?', 'The Export button is missing', 'How do I add an employee?', 'How do I change my language?', 'How do I import from Excel?'],
}

export function suggestionsFor(audience: Audience, language: PortalLanguage): string[] {
  if (language === 'hi' || language === 'ta') return HELP_TRANSLATIONS[language].suggestions[audience]
  if (language === 'hinglish') return SUGGESTIONS[audience]
  return EN_SUGGESTIONS[audience]
}

/** An article's title, summary and steps in the language (falls back to English). */
export function localArticle(article: HelpArticle, language: HelpLanguage) {
  if (language === 'hi' || language === 'ta') {
    const t = HELP_TRANSLATIONS[language].articles[article.id]
    if (t) return t
  }
  if (language === 'hinglish') return { title: article.titleHi, summary: article.summaryHi, steps: article.steps }
  return { title: article.title, summary: article.summary, steps: article.steps }
}

/** A tour with its titles and texts in the portal language (Hinglish uses English). */
export function localTour(tour: Tour, language: PortalLanguage): Tour {
  if (language !== 'hi' && language !== 'ta') return tour
  const steps = HELP_TRANSLATIONS[language].tours[tour.id]
  if (!steps || steps.length !== tour.steps.length) return tour
  return { ...tour, steps: tour.steps.map((step, i) => ({ ...step, ...steps[i] })) }
}

/** A menu's name, group and description in the language. */
export function localMenu(label: string, audience: Audience, language: HelpLanguage) {
  const menu = (audience === 'root' ? ROOT_MENUS : ORG_MENUS).find((m) => m.label === label)
  if (!menu) return null
  const portal: PortalLanguage = isBuiltIn(language) ? language : 'en'
  const description = portal === 'hi' || portal === 'ta' ? HELP_TRANSLATIONS[portal].menus[label] ?? menu.description : menu.description
  return { label: menu.label, name: menuText(portal, menu.label), group: menuText(portal, menu.group), description }
}
