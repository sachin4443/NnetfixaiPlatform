import { NextResponse } from 'next/server'
import { generateText } from 'ai'
import { withTenant } from '@/lib/db/tenant-context'
import { loadProfile } from '@/lib/account/profile'
import { helpViewer, type HelpViewer } from '@/lib/help/viewer'
import { ORG_MENUS, ROOT_MENUS, type Audience, type HelpArticle } from '@/lib/help/content'
import { HELP_TRANSLATIONS, isBuiltIn, localArticle, localMenu } from '@/lib/help/i18n'
import { searchArticles, searchMenus } from '@/lib/help/search'
import { helpLanguageInfo, isHelpLanguage, type HelpLanguage } from '@/lib/i18n/languages'

export const dynamic = 'force-dynamic'
export const maxDuration = 30

const MODEL = process.env.HELP_ASSISTANT_MODEL || 'openai/gpt-6.1-sol-fast'
const aiEnabled = () => process.env.HELP_ASSISTANT_AI !== 'off' && Boolean(process.env.AI_GATEWAY_API_KEY || process.env.VERCEL_OIDC_TOKEN)

// A few questions a minute per person is plenty for a help assistant.
const recent = new Map<string, number[]>()
function limited(id: string) {
  const now = Date.now()
  const list = (recent.get(id) ?? []).filter((t) => now - t < 60_000)
  list.push(now)
  recent.set(id, list)
  return list.length > 30
}

/** Answer language: as asked by the panel, else the person's saved help language, else English. */
async function answerLanguage(viewer: HelpViewer, requested: unknown): Promise<HelpLanguage> {
  if (isHelpLanguage(requested)) return requested
  const profile = await loadProfile(viewer.id).catch(() => null)
  return profile?.helpLanguage ?? 'en'
}

function present(article: HelpArticle, viewer: HelpViewer, language: HelpLanguage) {
  const missing = article.right && !viewer.can(article.right.surface, article.right.action)
  const text = localArticle(article, language)
  const action = article.right?.action.replace('_', ' ') ?? ''
  const surface = article.right?.surface ?? ''
  const rightNote = !missing ? null
    : language === 'hi' || language === 'ta' ? HELP_TRANSLATIONS[language].phrases.missingRight(action, surface)
      : `You need the "${action}" right on "${surface}". Ask your organisation administrator.`
  return { id: article.id, title: text.title, summary: text.summary, steps: text.steps, where: article.where ?? null, rightNote }
}

type Presented = ReturnType<typeof present>
type MenuMatch = ReturnType<typeof searchMenus>[number]

/** Composed answer from the help content alone (used when AI is off or fails). */
function guideAnswer(language: HelpLanguage, articles: Presented[], menus: MenuMatch[], otherAudience: HelpArticle[], audience: Audience, elsewhere = false) {
  if (elsewhere) return whoDoesIt(language, otherAudience[0], audience)
  if (articles.length) {
    const top = articles[0]
    const lines = [top.summary, '', ...top.steps.map((s, i) => `${i + 1}. ${s}`)]
    if (top.rightNote) lines.push('', top.rightNote)
    return lines.join('\n')
  }
  if (menus.length) {
    const m = localMenu(menus[0].item.label, audience, language)!
    if (language === 'hi' || language === 'ta') return HELP_TRANSLATIONS[language].phrases.menuIn(m.name, m.group, m.description)
    return language === 'hinglish' ? `"${m.name}" menu "${m.group}" group me hai. ${m.description}` : `"${m.name}" is in the "${m.group}" group. ${m.description}`
  }
  if (otherAudience.length) return whoDoesIt(language, otherAudience[0], audience)
  if (language === 'hi' || language === 'ta') return HELP_TRANSLATIONS[language].phrases.notFound
  return language === 'hinglish'
    ? 'Is sawaal ka jawab mere guide me nahi mila. Feature ya menu ka naam likh kar poochiye (jaise "user ko active kaise kare", "Tally kahan hai"), ya "Tour" dabakar portal dekhiye.'
    : 'I could not find that in the guide. Try naming the feature or menu (for example "how do I activate a user", "where is Tally"), or start the tour.'
}

function whoDoesIt(language: HelpLanguage, article: HelpArticle, audience: Audience): string {
  const title = localArticle(article, language).title
  if (language === 'hi' || language === 'ta') {
    const p = HELP_TRANSLATIONS[language].phrases
    if (audience === 'user') return p.adminDoes(title)
    if (audience === 'org-admin' && article.audiences.includes('root')) return p.rootDoes(title)
    if (audience === 'root') return p.insideOrganisation(title)
    return p.yourAdminDoes(title)
  }
  const hi = language === 'hinglish'
  if (audience === 'user') return hi ? `"${title}" — ye kaam aapke organisation administrator karte hain. Unse request kijiye.` : `"${title}" is done by your organisation administrator. Please ask them.`
  if (audience === 'org-admin' && article.audiences.includes('root')) return hi ? `"${title}" — ye platform (Root Administrator) karta hai. Unse sampark karein.` : `"${title}" is done by the platform's Root Administrator. Please contact them.`
  if (audience === 'root') return hi ? `Ye organisation ke andar hota hai: "${title}". Organisations → Manage → "Open organisation (support)" se andar jaa kar kar sakte hain.` : `That is done inside an organisation ("${title}"). Use Organisations → Manage → "Open organisation (support)".`
  return hi ? `"${title}" — ye kaam aapke administrator karte hain.` : `"${title}" is done by your administrator.`
}

async function handlePOST(request: Request) {
  const viewer = await helpViewer(request)
  if (viewer instanceof NextResponse) return viewer
  if (limited(viewer.id)) return NextResponse.json({ error: 'Too many questions in a minute. Please wait a moment.' }, { status: 429 })
  const body = await request.json().catch(() => null)
  const question = String(body?.question ?? '').trim().slice(0, 500)
  if (question.length < 2) return NextResponse.json({ error: 'Type a question.' }, { status: 400 })

  const language = await answerLanguage(viewer, body?.language)
  // Languages without a built-in guide are written by AI; the guide answer for them is in English.
  const guideLanguage: HelpLanguage = isBuiltIn(language) ? language : 'en'
  const { matches, otherAudience } = searchArticles(question, viewer.audience)
  const menus = searchMenus(question, viewer.audience)
  // Someone else's task (e.g. a user asking how to add users) matches far better: say who does it.
  const elsewhere = otherAudience[0] && (!matches[0] || otherAudience[0].score >= matches[0].score * 1.8)
  // "Where is X?" answered by a specific menu rather than the generic "find a menu" article.
  const menuFirst = menus.length > 0 && (!matches[0] || matches[0].item.id === 'org-find-menu')
  // When someone else does it, offer no buttons for unrelated screens.
  const articles = elsewhere ? [] : (menuFirst ? matches.filter((m) => m.item.id !== 'org-find-menu') : matches).map((m) => present(m.item, viewer, guideLanguage))
  let answer = guideAnswer(guideLanguage, elsewhere || menuFirst ? [] : articles, menus, otherAudience.map((o) => o.item), viewer.audience, Boolean(elsewhere))
  let source: 'guide' | 'ai' = 'guide'
  let notice: string | null = null

  if (aiEnabled() && (articles.length || menus.length)) {
    const role = viewer.audience === 'root' ? 'the Root Administrator of the whole platform' : viewer.audience === 'org-admin' ? 'the administrator of their organisation' : 'a user inside an organisation (they can only do what their rights allow)'
    const menuList = (viewer.audience === 'root' ? ROOT_MENUS : ORG_MENUS).map((m) => `- ${m.label} (${m.group}): ${m.description}`).join('\n')
    const facts = matches.map((m) => `## ${m.item.title}\n${m.item.summary}\nSteps:\n${m.item.steps.map((s, i) => `${i + 1}. ${s}`).join('\n')}${m.item.right && !viewer.can(m.item.right.surface, m.item.right.action) ? `\nNOTE: this person lacks the "${m.item.right.action}" right on "${m.item.right.surface}".` : ''}`).join('\n\n')
    const languageName = language === 'hinglish' ? 'Hinglish (Hindi in Roman script, simple words)' : helpLanguageInfo(language).english
    try {
      const { text } = await generateText({
        model: MODEL,
        instructions: `You are the help assistant of the VantaCore AI Legal & Financial ERP portal. You are talking to ${role}.
Answer ONLY from the HELP ARTICLES and MENUS given. Never invent menus, buttons or features. If the answer is not there, say so briefly and suggest asking the administrator.
Keep button names exactly as given, in English, in double quotes. Give short numbered steps. At most 140 words.
Reply in ${languageName}.`,
        prompt: `HELP ARTICLES\n${facts || '(none)'}\n\nMENUS\n${menuList}\n\nQUESTION\n${question}`,
        abortSignal: AbortSignal.timeout(15_000),
      })
      if (text.trim()) { answer = text.trim(); source = 'ai' }
    } catch {
      // Keep the guide answer: it is complete on its own.
    }
  }
  if (source === 'guide' && !isBuiltIn(language)) {
    notice = `${helpLanguageInfo(language).english} answers need the AI service, which is not available on this server right now. Showing English.`
  }

  return NextResponse.json({
    language, answerLanguage: source === 'ai' ? language : guideLanguage, source, answer, notice, audience: viewer.audience,
    articles,
    menus: menus.map((m) => { const l = localMenu(m.item.label, viewer.audience, guideLanguage)!; return { label: m.item.label, name: l.name, group: l.group, description: l.description } }),
  }, { headers: { 'Cache-Control': 'no-store' } })
}

export const POST = withTenant(handlePOST)
