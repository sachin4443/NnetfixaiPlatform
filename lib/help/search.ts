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

// Hindi (Devanagari) and Tamil word stems → canonical English term. A word matches
// when it starts with the stem, so endings (plural, case, verb forms) still match.
const NATIVE_STEMS: Array<[string, string]> = ([
  // Hindi
  ['उपयोगकर्ता', 'user'], ['यूज़र', 'user'], ['यूजर', 'user'], ['सदस्य', 'user'],
  ['सक्रिय', 'activate'], ['चालू', 'activate'], ['निलंबित', 'suspend'], ['ब्लॉक', 'suspend'],
  ['अधिकार', 'rights'], ['अनुमति', 'rights'], ['राइट', 'rights'],
  ['पासवर्ड', 'password'], ['सेटिंग', 'settings'], ['प्रोफ़ाइल', 'profile'], ['प्रोफाइल', 'profile'],
  ['फ़ोटो', 'photo'], ['फोटो', 'photo'], ['तस्वीर', 'photo'], ['भाषा', 'language'],
  ['कर्मचारी', 'employee'], ['कंपनी', 'company'], ['कंपनियाँ', 'company'], ['संगठन', 'organisation'],
  ['इम्पोर्ट', 'import'], ['आयात', 'import'], ['एक्सपोर्ट', 'export'], ['निर्यात', 'export'], ['प्रिंट', 'print'],
  ['टैली', 'tally'], ['रोल', 'role'], ['भूमिका', 'role'],
  ['नया', 'create'], ['नई', 'create'], ['नए', 'create'], ['बनाए', 'create'], ['बनाएँ', 'create'], ['बनाना', 'create'], ['जोड़', 'create'], ['जोड', 'create'],
  ['बदल', 'change'], ['हटा', 'delete'], ['कहाँ', 'where'], ['कहां', 'where'], ['कैसे', 'how'], ['कौन', 'which'],
  ['मेनू', 'menu'], ['प्लान', 'plan'], ['बिल', 'invoice'], ['भुगतान', 'payment'], ['ईमेल', 'email'], ['मेल', 'email'],
  ['ऑडिट', 'audit'], ['गाइड', 'guide'], ['रिपोर्ट', 'report'], ['विभाग', 'department'], ['पदनाम', 'designation'],
  ['रीसेट', 'reset'], ['भूल', 'forgot'], ['बटन', 'button'], ['दिख', 'missing'], ['सीमा', 'limit'],
  ['वेतन', 'salary'], ['आधार', 'aadhaar'], ['दस्तावेज़', 'document'], ['दस्तावेज', 'document'], ['डैशबोर्ड', 'dashboard'], ['सपोर्ट', 'support'],
  ['समाप्ति', 'expiry'], ['सब्सक्रिप्शन', 'subscription'], ['एडमिन', 'admin'],
  // Tamil
  ['பயனர்', 'user'], ['செயல்படுத்த', 'activate'], ['இடைநிறுத்த', 'suspend'], ['உரிமை', 'rights'],
  ['கடவுச்சொல்', 'password'], ['அமைப்பு', 'settings'], ['சுயவிவர', 'profile'], ['புகைப்பட', 'photo'], ['மொழி', 'language'],
  ['ஊழியர்', 'employee'], ['நிறுவன', 'organisation'], ['இறக்குமதி', 'import'], ['ஏற்றுமதி', 'export'], ['அச்சி', 'print'],
  ['டேலி', 'tally'], ['பங்கு', 'role'], ['புதிய', 'create'], ['உருவாக்', 'create'], ['சேர்', 'create'],
  ['மாற்', 'change'], ['நீக்', 'delete'], ['எங்கே', 'where'], ['எப்படி', 'how'], ['எந்த', 'which'],
  ['மெனு', 'menu'], ['திட்ட', 'plan'], ['விலைப்பட்டியல்', 'invoice'], ['கட்டண', 'payment'], ['மின்னஞ்சல்', 'email'],
  ['தணிக்கை', 'audit'], ['வழிகாட்டி', 'guide'], ['அறிக்கை', 'report'], ['துறை', 'department'], ['பதவி', 'designation'],
  ['மீட்டமை', 'reset'], ['மறந்', 'forgot'], ['பொத்தான்', 'button'], ['தெரியவில்லை', 'missing'], ['வரம்பு', 'limit'],
  ['சம்பள', 'salary'], ['ஆதார்', 'aadhaar'], ['ஆவண', 'document'], ['டாஷ்போர்டு', 'dashboard'], ['ஆதரவு', 'support'],
  ['காலாவதி', 'expiry'], ['சந்தா', 'subscription'], ['நிர்வாகி', 'admin'],
] as Array<[string, string]>)
  // A Tamil stem ending in a virama (்) also matches the word with a vowel ending (பயனர் / பயனரை).
  .map(([stem, canonical]) => [stem.replace(/\u0BCD$/, ''), canonical] as [string, string])
  .sort((a, b) => b[0].length - a[0].length)

function nativeTerm(word: string): string | null {
  for (const [stem, canonical] of NATIVE_STEMS) if (word.startsWith(stem)) return canonical
  return null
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
  const words = text.toLowerCase().replace(/organization/g, 'organisation').split(/[^\p{L}\p{M}\p{N}&]+/u).filter(Boolean)
  const out: string[] = []
  for (const w of words) {
    const native = /[^a-z0-9&]/.test(w) ? nativeTerm(w) : null
    if (/[^a-z0-9&]/.test(w) && !native) continue
    const canonical = native ?? SYNONYMS[w] ?? w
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
