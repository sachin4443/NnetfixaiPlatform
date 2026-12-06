import { ARTICLES, ORG_MENUS, ROOT_MENUS, type Audience, type HelpArticle, type MenuInfo } from './content'

/**
 * Finds the help articles and menus that answer a question. Works without any
 * AI service: English and Hinglish words are normalised to the same terms,
 * then articles are scored on title, keywords, summary and steps.
 */

// Hinglish / Hindi / spelling variants → canonical English term.
const SYNONYMS: Record<string, string> = {
  kaise: 'how', kese: 'how', kaisey: 'how', kase: 'how',
  kahan: 'where', kha: 'where', kahaan: 'where', kidhar: 'where', kaha: 'where',
  kya: 'what', kyaa: 'what', kaun: 'which', kon: 'which', konsa: 'which', kaunsa: 'which',
  chalu: 'activate', active: 'activate', activ: 'activate', enable: 'activate', unblock: 'activate',
  band: 'suspend', block: 'suspend', disable: 'suspend', rok: 'suspend', inactive: 'suspend',
  adhikar: 'rights', right: 'rights', permission: 'rights', permissions: 'rights', access: 'rights', anumati: 'rights',
  dena: 'give', de: 'give', dein: 'give', do: 'give', dedo: 'give', dete: 'give', grant: 'give',
  banana: 'create', banaye: 'create', banaun: 'create', banau: 'create', bnana: 'create', new: 'create', naya: 'create', nayi: 'create', add: 'create', jodna: 'create',
  badalna: 'change', badle: 'change', badlu: 'change', badlein: 'change', change: 'change', update: 'change', edit: 'change',
  hatana: 'delete', mitana: 'delete', remove: 'delete',
  setting: 'settings', settings: 'settings', setup: 'settings', configure: 'settings', configuration: 'settings',
  karmchari: 'employee', employees: 'employee', kamgar: 'employee',
  kampani: 'company', companies: 'company', firm: 'company',
  sangathan: 'organisation', organization: 'organisation', organizations: 'organisation', organisations: 'organisation', org: 'organisation', tenant: 'organisation',
  users: 'user', member: 'user', members: 'user', login: 'login', signin: 'login',
  pass: 'password', paswrd: 'password', passwrd: 'password', pasword: 'password',
  mail: 'email', emails: 'email', smtp: 'smtp',
  daalna: 'import', upload: 'import', bulk: 'import',
  nikalna: 'export', download: 'export',
  chhapna: 'print', printout: 'print',
  bhool: 'forgot', bhul: 'forgot', bhoola: 'forgot', forget: 'forgot',
  tally: 'tally', tallyprime: 'tally',
  yojana: 'plan', package: 'plan', plans: 'plan',
  bill: 'invoice', invoices: 'invoice', bills: 'invoice',
  dikh: 'missing', dikhta: 'missing', dikhra: 'missing', missing: 'missing',
  menus: 'menu', module: 'menu', modules: 'menu',
  vibhag: 'department', departments: 'department', designations: 'designation',
}

// Words that carry no meaning for search (English + Hinglish).
const STOP = new Set(('a an the is are am to of in on for and or i me my we our you your it this that how what where which can do does did ' +
  'mai main mein mujhe mera meri mere hum hame hamen hai hain ho hota hoti ko ka ki ke se par pe me ye y yeh wo woh ' +
  'krna karna kru karu kare karein kr kro karo krte karte krke karke liye lie wala wali wale ek koi kuch bhi bhai sir ji please plz batao btao bataye bta ' +
  'jaise mujhko apna apne apni aur ya toh to h hn na nahi nhi')
  .split(' '))

export function detectLanguage(text: string): 'hi' | 'hinglish' | 'en' {
  if (/[ऀ-ॿ]/.test(text)) return 'hi'
  const words = text.toLowerCase().split(/[^a-z]+/)
  const hinglish = ['kaise', 'kese', 'kahan', 'kha', 'kya', 'hai', 'kru', 'karu', 'kare', 'krna', 'karna', 'mujhe', 'mai', 'ko', 'ka', 'ki', 'nahi', 'nhi', 'kon', 'kaun', 'dena', 'de', 'dedo', 'kaha', 'badle', 'banaye']
  return words.filter((w) => hinglish.includes(w)).length >= 1 ? 'hinglish' : 'en'
}

export function terms(text: string): string[] {
  const words = text.toLowerCase().replace(/organization/g, 'organisation').split(/[^a-z0-9&]+/).filter(Boolean)
  const out: string[] = []
  for (const w of words) {
    const canonical = SYNONYMS[w] ?? w
    if (STOP.has(canonical) && !['how', 'where', 'which'].includes(canonical)) continue
    out.push(canonical.length > 4 && canonical.endsWith('s') && !canonical.endsWith('ss') ? canonical.slice(0, -1) : canonical)
  }
  return out
}

function fieldScore(queryTerms: string[], text: string, weight: number) {
  const fieldTerms = new Set(terms(text))
  return queryTerms.reduce((sum, t) => sum + (fieldTerms.has(t) ? weight : 0), 0)
}

function phraseScore(question: string, phrases: string[]) {
  const q = ` ${terms(question).join(' ')} `
  return phrases.reduce((sum, p) => { const pt = terms(p).join(' '); return pt && q.includes(` ${pt} `) ? sum + 4 + pt.split(' ').length * 2 : sum }, 0)
}

export type Scored<T> = { item: T; score: number }

export function searchArticles(question: string, audience: Audience): { matches: Scored<HelpArticle>[]; otherAudience: Scored<HelpArticle>[] } {
  const q = terms(question).filter((t) => !['how', 'where', 'which', 'what'].includes(t))
  const score = (a: HelpArticle) => phraseScore(question, a.keywords) + fieldScore(q, a.title, 3) + fieldScore(q, a.keywords.join(' '), 2) + fieldScore(q, a.summary, 1) + fieldScore(q, a.steps.join(' '), 0.5)
  const all = ARTICLES.map((item) => ({ item, score: score(item) })).filter((s) => s.score >= 3).sort((a, b) => b.score - a.score)
  const matches = all.filter((s) => s.item.audiences.includes(audience))
  const otherAudience = all.filter((s) => !s.item.audiences.includes(audience))
  return { matches: matches.slice(0, 3), otherAudience: otherAudience.slice(0, 2) }
}

export function searchMenus(question: string, audience: Audience): Scored<MenuInfo>[] {
  const q = terms(question).filter((t) => !['how', 'where', 'which', 'what', 'menu', 'create', 'change', 'give'].includes(t))
  const menus = audience === 'root' ? ROOT_MENUS : ORG_MENUS
  return menus
    .map((item) => ({ item, score: phraseScore(question, [item.label, ...item.keywords]) + fieldScore(q, item.label, 3) + fieldScore(q, item.keywords.join(' '), 2) + fieldScore(q, item.description, 0.5) }))
    .filter((s) => s.score >= 2)
    .sort((a, b) => b.score - a.score)
    .slice(0, 3)
}
