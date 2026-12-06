/**
 * Languages of the portal and of the help assistant.
 * - Portal (menus, settings, help panel, tours): English, Hindi, Hinglish, Tamil.
 * - Help assistant answers: the same four from the built-in guide; the others
 *   are written by AI from the same guide, so they need the AI service.
 */
export type PortalLanguage = 'en' | 'hi' | 'hinglish' | 'ta'
export type HelpLanguage = PortalLanguage | 'te' | 'kn' | 'ml' | 'mr' | 'gu' | 'bn' | 'pa' | 'or' | 'ur'

export const PORTAL_LANGUAGES: Array<{ code: PortalLanguage; label: string; english: string }> = [
  { code: 'en', label: 'English', english: 'English' },
  { code: 'hi', label: 'हिन्दी', english: 'Hindi' },
  { code: 'hinglish', label: 'Hinglish', english: 'Hinglish' },
  { code: 'ta', label: 'தமிழ்', english: 'Tamil' },
]

export const HELP_LANGUAGES: Array<{ code: HelpLanguage; label: string; english: string; builtIn: boolean }> = [
  ...PORTAL_LANGUAGES.map((l) => ({ ...l, builtIn: true })),
  { code: 'te', label: 'తెలుగు', english: 'Telugu', builtIn: false },
  { code: 'kn', label: 'ಕನ್ನಡ', english: 'Kannada', builtIn: false },
  { code: 'ml', label: 'മലയാളം', english: 'Malayalam', builtIn: false },
  { code: 'mr', label: 'मराठी', english: 'Marathi', builtIn: false },
  { code: 'gu', label: 'ગુજરાતી', english: 'Gujarati', builtIn: false },
  { code: 'bn', label: 'বাংলা', english: 'Bengali', builtIn: false },
  { code: 'pa', label: 'ਪੰਜਾਬੀ', english: 'Punjabi', builtIn: false },
  { code: 'or', label: 'ଓଡ଼ିଆ', english: 'Odia', builtIn: false },
  { code: 'ur', label: 'اردو', english: 'Urdu', builtIn: false },
]

export const isPortalLanguage = (v: unknown): v is PortalLanguage => PORTAL_LANGUAGES.some((l) => l.code === v)
export const isHelpLanguage = (v: unknown): v is HelpLanguage => HELP_LANGUAGES.some((l) => l.code === v)
export const helpLanguageInfo = (code: HelpLanguage) => HELP_LANGUAGES.find((l) => l.code === code)!
