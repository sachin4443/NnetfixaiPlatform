import { NextResponse } from 'next/server'
import { generateText } from 'ai'
import { auth } from '@/lib/auth'
import { withTenant } from '@/lib/db/tenant-context'
import { hasRight, isInitialAdmin, requireApiUser } from '@/lib/require-api-user'
import { resolveTenant } from '@/lib/saas/tenant'
import { ORG_MENUS, ROOT_MENUS, type Audience, type HelpArticle } from '@/lib/help/content'
import { detectLanguage, searchArticles, searchMenus } from '@/lib/help/search'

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

type Who = { id: string; audience: Audience; can: (surface: string, action: string) => boolean }

async function who(request: Request): Promise<Who | NextResponse> {
  const session = await auth.api.getSession({ headers: request.headers })
  if (!session?.user) return NextResponse.json({ error: 'Please sign in again.' }, { status: 401 })
  const tenant = await resolveTenant(session.user.id, request.headers)
  if (!tenant || tenant.user.mustChangePassword) return NextResponse.json({ error: 'Change your temporary password first.' }, { status: 403 })
  if (tenant.kind === 'root') return { id: session.user.id, audience: 'root', can: () => true }
  if (tenant.kind === 'blocked') return NextResponse.json({ error: tenant.message }, { status: tenant.status })
  const user = await requireApiUser(request)
  if (!user) return NextResponse.json({ error: 'This account is not active.' }, { status: 403 })
  const admin = isInitialAdmin(user)
  return { id: session.user.id, audience: admin ? 'org-admin' : 'user', can: (surface, action) => admin || hasRight(user, surface, action as never) }
}

function present(article: HelpArticle, viewer: Who, language: string) {
  const missing = article.right && !viewer.can(article.right.surface, article.right.action)
  return {
    id: article.id,
    title: language === 'en' ? article.title : article.titleHi,
    summary: language === 'en' ? article.summary : article.summaryHi,
    steps: article.steps,
    where: article.where ?? null,
    rightNote: missing ? `You need the "${article.right!.action.replace('_', ' ')}" right on "${article.right!.surface}". Ask your organisation administrator.` : null,
  }
}

/** Composed answer from the help content alone (used when AI is off or fails). */
function guideAnswer(language: string, articles: ReturnType<typeof present>[], menus: ReturnType<typeof searchMenus>, otherAudience: HelpArticle[], audience: Audience, elsewhere = false) {
  const hi = language !== 'en'
  if (elsewhere) return whoDoesIt(hi, otherAudience[0], audience)
  if (articles.length) {
    const top = articles[0]
    const lines = [top.summary, '', ...top.steps.map((s, i) => `${i + 1}. ${s}`)]
    if (top.rightNote) lines.push('', top.rightNote)
    return lines.join('\n')
  }
  if (menus.length) {
    const m = menus[0].item
    return hi ? `"${m.label}" menu "${m.group}" group me hai. ${m.description}` : `"${m.label}" is in the "${m.group}" group. ${m.description}`
  }
  if (otherAudience.length) return whoDoesIt(hi, otherAudience[0], audience)
  return hi
    ? 'Is sawaal ka jawab mere guide me nahi mila. Feature ya menu ka naam likh kar poochiye (jaise "user ko active kaise kare", "Tally kahan hai"), ya "Tour" dabakar portal dekhiye.'
    : 'I could not find that in the guide. Try naming the feature or menu (for example "how do I activate a user", "where is Tally"), or start the tour.'
}

function whoDoesIt(hi: boolean, t: HelpArticle, audience: Audience): string {
  if (audience === 'user') return hi ? `"${t.titleHi}" — ye kaam aapke organisation administrator karte hain. Unse request kijiye.` : `"${t.title}" is done by your organisation administrator. Please ask them.`
  if (audience === 'org-admin' && t.audiences.includes('root')) return hi ? `"${t.titleHi}" — ye platform (Root Administrator) karta hai. Unse sampark karein.` : `"${t.title}" is done by the platform's Root Administrator. Please contact them.`
  if (audience === 'root') return hi ? `Ye organisation ke andar hota hai: "${t.titleHi}". Organisations → Manage → "Open organisation (support)" se andar jaa kar kar sakte hain.` : `That is done inside an organisation ("${t.title}"). Use Organisations → Manage → "Open organisation (support)".`
  return hi ? `"${t.titleHi}" — ye kaam aapke administrator karte hain.` : `"${t.title}" is done by your administrator.`
}

async function handlePOST(request: Request) {
  const viewer = await who(request)
  if (viewer instanceof NextResponse) return viewer
  if (limited(viewer.id)) return NextResponse.json({ error: 'Too many questions in a minute. Please wait a moment.' }, { status: 429 })
  const body = await request.json().catch(() => null)
  const question = String(body?.question ?? '').trim().slice(0, 500)
  if (question.length < 2) return NextResponse.json({ error: 'Type a question.' }, { status: 400 })

  const language = detectLanguage(question)
  const { matches, otherAudience } = searchArticles(question, viewer.audience)
  const menus = searchMenus(question, viewer.audience)
  // Someone else's task (e.g. a user asking how to add users) matches far better: say who does it.
  const elsewhere = otherAudience[0] && (!matches[0] || otherAudience[0].score >= matches[0].score * 1.8)
  // "Where is X?" answered by a specific menu rather than the generic "find a menu" article.
  const menuFirst = menus.length > 0 && (!matches[0] || matches[0].item.id === 'org-find-menu')
  // When someone else does it, offer no buttons for unrelated screens.
  const articles = elsewhere ? [] : (menuFirst ? matches.filter((m) => m.item.id !== 'org-find-menu') : matches).map((m) => present(m.item, viewer, language))
  let answer = guideAnswer(language, elsewhere || menuFirst ? [] : articles, menus, otherAudience.map((o) => o.item), viewer.audience, Boolean(elsewhere))
  let source: 'guide' | 'ai' = 'guide'

  if (aiEnabled() && (articles.length || menus.length)) {
    const role = viewer.audience === 'root' ? 'the Root Administrator of the whole platform' : viewer.audience === 'org-admin' ? 'the administrator of their organisation' : 'a user inside an organisation (they can only do what their rights allow)'
    const menuList = (viewer.audience === 'root' ? ROOT_MENUS : ORG_MENUS).map((m) => `- ${m.label} (${m.group}): ${m.description}`).join('\n')
    const facts = matches.map((m) => `## ${m.item.title}\n${m.item.summary}\nSteps:\n${m.item.steps.map((s, i) => `${i + 1}. ${s}`).join('\n')}${m.item.right && !viewer.can(m.item.right.surface, m.item.right.action) ? `\nNOTE: this person lacks the "${m.item.right.action}" right on "${m.item.right.surface}".` : ''}`).join('\n\n')
    try {
      const { text } = await generateText({
        model: MODEL,
        instructions: `You are the help assistant of the VantaCore AI Legal & Financial ERP portal. You are talking to ${role}.
Answer ONLY from the HELP ARTICLES and MENUS given. Never invent menus, buttons or features. If the answer is not there, say so briefly and suggest asking the administrator.
Use the exact menu and button names in double quotes. Give short numbered steps. At most 140 words.
Reply in the language of the question: ${language === 'en' ? 'English' : language === 'hi' ? 'Hindi' : 'Hinglish (Hindi in Roman script, simple words; keep menu / button names in English)'}.`,
        prompt: `HELP ARTICLES\n${facts || '(none)'}\n\nMENUS\n${menuList}\n\nQUESTION\n${question}`,
        abortSignal: AbortSignal.timeout(15_000),
      })
      if (text.trim()) { answer = text.trim(); source = 'ai' }
    } catch {
      // Keep the guide answer: it is complete on its own.
    }
  }

  return NextResponse.json({
    language, source, answer, audience: viewer.audience,
    articles,
    menus: menus.map((m) => ({ label: m.item.label, group: m.item.group, description: m.item.description })),
  }, { headers: { 'Cache-Control': 'no-store' } })
}

export const POST = withTenant(handlePOST)
