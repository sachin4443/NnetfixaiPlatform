'use client'

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ArrowLeft, ArrowRight, Compass, Download, Eye, FileText, Languages, LifeBuoy, Send, Sparkles, X } from 'lucide-react'
import { useAccount } from '@/components/account/account-provider'
import { TOURS, type Audience, type Locator, type TourStep } from '@/lib/help/content'
import { localTour, suggestionsFor } from '@/lib/help/i18n'
import { HELP_LANGUAGES, isPortalLanguage, type HelpLanguage } from '@/lib/i18n/languages'

/**
 * Help assistant (chat) and guided tours for the Root console and the
 * organisation portal. Answers come from /api/help/ask; "Open" and "Show me"
 * move to the right screen and highlight the button being talked about.
 */

type Article = { id: string; title: string; summary: string; steps: string[]; where: Locator | null; rightNote: string | null }
type Reply = { answer: string; source: 'guide' | 'ai'; notice?: string | null; articles: Article[]; menus: Array<{ label: string; name: string; group: string; description: string }> }
type Message = { role: 'user'; text: string } | { role: 'assistant'; reply: Reply } | { role: 'error'; text: string }

const wait = (ms: number) => new Promise((done) => setTimeout(done, ms))
const visible = (el: Element | null): el is HTMLElement => Boolean(el && (el as HTMLElement).offsetParent !== null && el.getClientRects().length)
const clean = (text: string | null) => (text ?? '').replace(/\s+/g, ' ').trim().toLowerCase()

function byNav(label: string): HTMLElement | null {
  return [...document.querySelectorAll(`[data-nav="${CSS.escape(label)}"]`)].find(visible) as HTMLElement ?? null
}
function byText(text: string): HTMLElement | null {
  const wanted = clean(text)
  const candidates = [...document.querySelectorAll('button, a, [role="tab"], h1, h2, h3, label')].filter((el) => visible(el) && !el.closest('[data-help-ui]'))
  return (candidates.find((el) => clean(el.textContent) === wanted)
    ?? candidates.find((el) => clean(el.textContent).startsWith(wanted))
    ?? candidates.find((el) => clean(el.getAttribute('aria-label')) === wanted)) as HTMLElement ?? null
}
async function find(get: () => HTMLElement | null, timeout = 2500): Promise<HTMLElement | null> {
  for (let t = 0; t < timeout; t += 150) { const el = get(); if (el) return el; await wait(150) }
  return null
}

/** Opens the menu / tab of a locator and returns the element to highlight. */
async function goTo(where: Locator | null | undefined): Promise<HTMLElement | null> {
  if (!where) return null
  if (where.nav) {
    const nav = await find(() => byNav(where.nav!))
    if (nav && nav.getAttribute('aria-current') !== 'page') { nav.click(); await wait(700) }
  }
  if (where.click) {
    const tab = await find(() => byText(where.click!))
    tab?.click(); await wait(600)
  }
  if (where.highlight) return find(() => (where.highlight === 'Help' ? document.querySelector('[data-help-launcher]') as HTMLElement : byText(where.highlight!)))
  return where.nav ? byNav(where.nav) : null
}

// ─────────────────────────────────────────────────────────── spotlight tour

function Spotlight({ steps, title, onClose }: { steps: TourStep[]; title: string; onClose: (finished: boolean) => void }) {
  const [index, setIndex] = useState(0)
  const [rect, setRect] = useState<DOMRect | null>(null)
  const [busy, setBusy] = useState(true)
  const { t } = useAccount()
  const target = useRef<HTMLElement | null>(null)
  const step = steps[index]

  useEffect(() => {
    let live = true
    setBusy(true)
    void (async () => {
      const el = step.nav || step.click || step.highlight ? await goTo(step) : null
      if (!live) return
      target.current = el
      el?.scrollIntoView({ block: 'center', behavior: 'smooth' })
      await wait(el ? 350 : 0)
      if (live) { setRect(el ? el.getBoundingClientRect() : null); setBusy(false) }
    })()
    return () => { live = false }
  }, [step])

  useLayoutEffect(() => {
    const update = () => { if (target.current) setRect(target.current.getBoundingClientRect()) }
    window.addEventListener('resize', update)
    window.addEventListener('scroll', update, true)
    return () => { window.removeEventListener('resize', update); window.removeEventListener('scroll', update, true) }
  }, [])

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose(false)
      if (e.key === 'ArrowRight' && index < steps.length - 1) setIndex(index + 1)
      if (e.key === 'ArrowLeft' && index > 0) setIndex(index - 1)
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [index, steps.length, onClose])

  const pad = 6
  const cardWidth = 340
  const viewportW = typeof window === 'undefined' ? 1200 : window.innerWidth
  const viewportH = typeof window === 'undefined' ? 800 : window.innerHeight
  let cardStyle: React.CSSProperties = { left: '50%', top: '50%', transform: 'translate(-50%, -50%)' }
  if (rect) {
    const below = rect.bottom + 14 + 200 < viewportH
    const left = Math.min(Math.max(12, rect.left), viewportW - cardWidth - 12)
    const right = rect.right + 14 + cardWidth < viewportW
    cardStyle = rect.width < 320 && right && rect.left < viewportW / 2
      ? { left: rect.right + 14, top: Math.min(Math.max(12, rect.top - 10), viewportH - 230) }
      : below ? { left, top: rect.bottom + 14 } : { left, top: Math.max(12, rect.top - 214) }
  }

  return (
    <div data-help-ui className="fixed inset-0 z-[90]" role="dialog" aria-label={title}>
      {rect
        ? <div className="pointer-events-none fixed rounded-xl ring-4 ring-cyan-400 transition-all duration-300" style={{ left: rect.left - pad, top: rect.top - pad, width: rect.width + pad * 2, height: rect.height + pad * 2, boxShadow: '0 0 0 9999px rgba(8,35,63,0.55)' }} />
        : <div className="fixed inset-0 bg-[#08233f]/55" />}
      <div className="fixed w-[340px] rounded-2xl bg-white p-5 shadow-2xl" style={cardStyle}>
        <div className="mb-1 flex items-center justify-between text-[10px] font-bold uppercase tracking-[0.16em] text-cyan-700"><span>{title}</span><span>{index + 1} / {steps.length}</span></div>
        <h3 className="text-base font-semibold text-[#102d4b]">{step.title}</h3>
        <p className="mt-1.5 text-[13px] leading-5 text-slate-600">{busy ? t('tour.opening') : step.body}</p>
        <div className="mt-4 flex items-center justify-between">
          <button onClick={() => onClose(false)} className="text-xs font-semibold text-slate-400 hover:text-slate-600">{t('tour.skip')}</button>
          <div className="flex gap-2">
            {index > 0 && <button onClick={() => setIndex(index - 1)} className="h-8 rounded-lg border border-slate-200 px-3 text-xs font-semibold text-slate-600">{t('tour.back')}</button>}
            {index < steps.length - 1
              ? <button autoFocus onClick={() => setIndex(index + 1)} className="h-8 rounded-lg bg-[#08233f] px-3 text-xs font-semibold text-white">{t('tour.next')}</button>
              : <button autoFocus onClick={() => onClose(true)} className="h-8 rounded-lg bg-primary px-3 text-xs font-semibold text-white">{t('tour.done')}</button>}
          </div>
        </div>
      </div>
    </div>
  )
}

// ─────────────────────────────────────────────────────────── assistant

export function HelpAssistant({ audience, userKey }: { audience: Audience; userKey: string }) {
  const [open, setOpen] = useState(false)
  const [messages, setMessages] = useState<Message[]>([])
  const [input, setInput] = useState('')
  const [busy, setBusy] = useState(false)
  const [tour, setTour] = useState<{ title: string; steps: TourStep[] } | null>(null)
  const [offer, setOffer] = useState(false)
  const [guidesOpen, setGuidesOpen] = useState(false)
  const { profile, setProfile, language, t } = useAccount()
  const [answerLanguage, setAnswerLanguage] = useState<HelpLanguage>(profile.helpLanguage)
  useEffect(() => { setAnswerLanguage(profile.helpLanguage) }, [profile.helpLanguage])
  const listRef = useRef<HTMLDivElement>(null)
  const tourKey = `vc-tour-done:${audience}:${userKey}`
  const fullTour = localTour(TOURS.find((tour) => tour.audience === audience) ?? TOURS[0], language)
  const suggestions = suggestionsFor(audience, isPortalLanguage(answerLanguage) ? answerLanguage : language)
  // The chosen answer language is remembered on the person's profile.
  const chooseLanguage = (code: HelpLanguage) => {
    setAnswerLanguage(code)
    void fetch('/api/account/profile', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ helpLanguage: code }) })
      .then((r) => (r.ok ? r.json() : null)).then((data) => { if (data?.profile) setProfile(data.profile) }).catch(() => {})
  }

  useEffect(() => {
    try { if (!localStorage.getItem(tourKey)) setOffer(true) } catch { /* private mode */ }
  }, [tourKey])
  useEffect(() => { listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: 'smooth' }) }, [messages, busy])

  const startTour = useCallback(() => { setOffer(false); setOpen(false); setTour({ title: fullTour.title, steps: fullTour.steps }) }, [fullTour])
  // Finished or skipped, the welcome offer is not shown again (the tour stays in Help).
  const endTour = useCallback(() => {
    setTour(null)
    try { localStorage.setItem(tourKey, new Date().toISOString()) } catch { /* ignore */ }
  }, [tourKey])

  const ask = async (question: string) => {
    const q = question.trim()
    if (!q || busy) return
    setMessages((m) => [...m, { role: 'user', text: q }])
    setInput('')
    setBusy(true)
    try {
      const response = await fetch('/api/help/ask', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ question: q, language: answerLanguage }) })
      const data = await response.json().catch(() => ({ error: `Server answered ${response.status}.` }))
      setMessages((m) => [...m, response.ok ? { role: 'assistant', reply: data as Reply } : { role: 'error', text: data.error ?? 'Could not answer.' }])
    } catch {
      setMessages((m) => [...m, { role: 'error', text: t('help.networkError') }])
    } finally {
      setBusy(false)
    }
  }

  const showMe = (article: Article) => {
    setOpen(false)
    setTour({ title: 'Show me', steps: [{ ...(article.where ?? {}), title: article.title, body: article.summary }] })
  }
  const openMenu = async (where: Locator) => { setOpen(false); await goTo({ nav: where.nav, click: where.click }) }

  return (
    <>
      {tour && <Spotlight steps={tour.steps} title={tour.title} onClose={endTour} />}

      {offer && !open && !tour && (
        <div data-help-ui className="fixed bottom-20 right-5 z-[70] w-72 rounded-2xl border border-cyan-100 bg-white p-4 shadow-xl">
          <div className="flex items-start gap-2"><Compass className="mt-0.5 size-4 shrink-0 text-primary" /><div><div className="text-sm font-semibold text-[#102d4b]">{t('tour.offerTitle')}</div><p className="mt-1 text-xs text-slate-500">{t('tour.offerBody')}</p></div></div>
          <div className="mt-3 flex justify-end gap-2">
            <button onClick={() => { setOffer(false); try { localStorage.setItem(tourKey, 'dismissed') } catch { /* ignore */ } }} className="h-8 rounded-lg px-3 text-xs font-semibold text-slate-500 hover:bg-slate-50">{t('tour.notNow')}</button>
            <button onClick={startTour} className="h-8 rounded-lg bg-primary px-3 text-xs font-semibold text-white">{t('tour.start')}</button>
          </div>
        </div>
      )}

      <button data-help-ui data-help-launcher onClick={() => { setOpen(!open); setOffer(false) }} aria-label="Help" aria-expanded={open}
        className="fixed bottom-5 right-5 z-[70] inline-flex h-12 items-center gap-2 rounded-full bg-[#08233f] px-4 text-sm font-semibold text-white shadow-[0_10px_30px_rgba(8,35,63,0.35)] hover:bg-[#123858]">
        {open ? <X className="size-4" /> : <LifeBuoy className="size-4" />}{t('help.button')}
      </button>

      {open && (
        <section data-help-ui role="dialog" aria-label="Help assistant" className="fixed bottom-20 right-5 z-[70] flex h-[min(620px,calc(100vh-110px))] w-[min(420px,calc(100vw-24px))] flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
          <header className="flex items-center justify-between gap-2 bg-[#08233f] px-4 py-3 text-white">
            <div className="min-w-0"><div className="flex items-center gap-1.5 text-sm font-semibold"><Sparkles className="size-4 text-cyan-300" />{t('help.title')}</div><div className="text-[11px] text-cyan-100/80">{t(`help.subtitle.${audience}`)}</div></div>
            <div className="flex items-center gap-1.5">
              <button onClick={() => setGuidesOpen(!guidesOpen)} aria-pressed={guidesOpen} className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-white/10 px-3 text-xs font-semibold hover:bg-white/20"><FileText className="size-3.5" />{t('help.guides')}</button>
              <button onClick={startTour} className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-white/10 px-3 text-xs font-semibold hover:bg-white/20"><Compass className="size-3.5" />{t('help.tour')}</button>
            </div>
          </header>
          <label className="flex items-center gap-2 border-b border-slate-100 bg-white px-4 py-2 text-[11px] font-semibold text-slate-500">
            <Languages className="size-3.5 text-primary" />{t('help.answerLanguage')}
            <select aria-label={t('help.answerLanguage')} value={answerLanguage} onChange={(e) => chooseLanguage(e.target.value as HelpLanguage)} className="ml-auto h-7 rounded-md border border-slate-200 bg-white px-2 text-xs font-normal text-slate-700 outline-none focus:border-cyan-500">
              {HELP_LANGUAGES.map((l) => <option key={l.code} value={l.code}>{l.label}{l.label !== l.english ? ` (${l.english})` : ''}{l.builtIn ? '' : ' · AI'}</option>)}
            </select>
          </label>
          {guidesOpen ? <GuideList audience={audience} onBack={() => setGuidesOpen(false)} /> : <>
          <div ref={listRef} className="flex-1 space-y-3 overflow-y-auto bg-slate-50 p-4">
            {messages.length === 0 && (
              <div className="space-y-3">
                <div className="rounded-xl bg-white p-3 text-[13px] leading-5 text-slate-600 shadow-sm">{t('help.welcome')}</div>
                <div className="flex flex-wrap gap-1.5">{suggestions.map((s) => <button key={s} onClick={() => ask(s)} className="rounded-full border border-cyan-200 bg-white px-3 py-1 text-xs text-cyan-800 hover:bg-cyan-50">{s}</button>)}</div>
              </div>
            )}
            {messages.map((m, i) => m.role === 'user'
              ? <div key={i} className="ml-auto max-w-[85%] rounded-2xl rounded-br-sm bg-primary px-3 py-2 text-[13px] text-white">{m.text}</div>
              : m.role === 'error'
                ? <div key={i} className="max-w-[90%] rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">{m.text}</div>
                : <AssistantReply key={i} reply={m.reply} onShow={showMe} onOpen={openMenu} />)}
            {busy && <div data-thinking className="w-28 animate-pulse rounded-xl bg-white px-3 py-2 text-xs text-slate-400 shadow-sm">{t('help.thinking')}</div>}
          </div>
          <form onSubmit={(e) => { e.preventDefault(); void ask(input) }} className="flex items-center gap-2 border-t border-slate-100 p-3">
            <input aria-label="Ask a question" value={input} onChange={(e) => setInput(e.target.value)} maxLength={500} placeholder={t('help.placeholder')} className="h-10 flex-1 rounded-xl border border-slate-200 px-3 text-sm outline-none focus:border-cyan-500 focus:ring-2 focus:ring-cyan-100" />
            <button type="submit" disabled={busy || !input.trim()} aria-label="Send" className="inline-flex size-10 items-center justify-center rounded-xl bg-primary text-white disabled:opacity-40"><Send className="size-4" /></button>
          </form>
          </>}
        </section>
      )}
    </>
  )
}

type Guide = { key: string; title: string; description: string; fileName: string; sizeKb: number | null }

/** The PDF user guides this person may download (server decides by who is signed in). */
function GuideList({ audience, onBack }: { audience: Audience; onBack: () => void }) {
  const { t } = useAccount()
  const [guides, setGuides] = useState<Guide[] | null>(null)
  const [error, setError] = useState('')
  useEffect(() => {
    let live = true
    fetch('/api/help/guides', { cache: 'no-store' })
      .then(async (r) => { const data = await r.json().catch(() => ({})); if (!live) return; if (r.ok) setGuides(data.guides ?? []); else setError(data.error ?? `Server answered ${r.status}.`) })
      .catch(() => live && setError('Network problem. Please try again.'))
    return () => { live = false }
  }, [])
  return (
    <div className="flex-1 space-y-3 overflow-y-auto bg-slate-50 p-4">
      <button onClick={onBack} className="inline-flex items-center gap-1 text-xs font-semibold text-cyan-800 hover:underline"><ArrowLeft className="size-3.5" />{t('help.back')}</button>
      <div className="rounded-xl bg-white p-3 text-[13px] leading-5 text-slate-600 shadow-sm">
        {t('help.guidesIntro')}{audience === 'org-admin' ? ` ${t('help.guidesForUsers')}` : ''}
      </div>
      {error && <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">{error}</div>}
      {!guides && !error && <div className="w-24 animate-pulse rounded-xl bg-white px-3 py-2 text-xs text-slate-400 shadow-sm">{t('help.loading')}</div>}
      {guides?.map((g) => (
        <div key={g.key} className="flex items-start gap-3 rounded-xl border border-slate-200 bg-white p-3 shadow-sm">
          <FileText className="mt-0.5 size-5 shrink-0 text-primary" />
          <div className="min-w-0 flex-1">
            <div className="text-sm font-semibold text-[#102d4b]">{g.title}</div>
            <div className="mt-0.5 text-xs text-slate-500">{g.description}</div>
            <div className="mt-0.5 text-[11px] text-slate-400">{g.sizeKb == null ? t('help.notPublished') : `PDF · ${g.sizeKb >= 1024 ? `${(g.sizeKb / 1024).toFixed(1)} MB` : `${g.sizeKb} KB`}`}</div>
          </div>
          {g.sizeKb != null && <a href={`/api/help/guides?key=${encodeURIComponent(g.key)}`} download={g.fileName} aria-label={`Download ${g.title}`} className="inline-flex h-8 shrink-0 items-center gap-1 rounded-lg bg-[#08233f] px-3 text-xs font-semibold text-white hover:bg-[#123858]"><Download className="size-3.5" />{t('help.download')}</a>}
        </div>
      ))}
    </div>
  )
}

function AssistantReply({ reply, onShow, onOpen }: { reply: Reply; onShow: (a: Article) => void; onOpen: (w: Locator) => void }) {
  const { t, menu } = useAccount()
  const [top, ...related] = reply.articles
  return (
    <div className="max-w-[95%] space-y-2 rounded-2xl rounded-bl-sm bg-white p-3 shadow-sm">
      {reply.notice && <div className="rounded-lg bg-amber-50 px-2 py-1.5 text-[11px] text-amber-800">{reply.notice}</div>}
      <div className="whitespace-pre-line text-[13px] leading-5 text-slate-700">{reply.answer}</div>
      {(top?.where || reply.menus[0]) && (
        <div className="flex flex-wrap gap-2 pt-1">
          {top?.where?.nav && <button onClick={() => onOpen(top.where!)} className="inline-flex h-8 items-center gap-1 rounded-lg bg-[#08233f] px-3 text-xs font-semibold text-white"><ArrowRight className="size-3.5" />{t('help.open')} {menu(top.where.nav)}</button>}
          {top?.where && <button onClick={() => onShow(top)} className="inline-flex h-8 items-center gap-1 rounded-lg border border-cyan-200 px-3 text-xs font-semibold text-cyan-800"><Eye className="size-3.5" />{t('help.showMe')}</button>}
          {!top && reply.menus[0] && <button onClick={() => onOpen({ nav: reply.menus[0].label })} className="inline-flex h-8 items-center gap-1 rounded-lg bg-[#08233f] px-3 text-xs font-semibold text-white"><ArrowRight className="size-3.5" />{t('help.open')} {reply.menus[0].name}</button>}
        </div>
      )}
      {related.length > 0 && <div className="border-t border-slate-100 pt-2 text-[11px] text-slate-400">{t('help.related')}: {related.map((r, i) => <button key={r.id} onClick={() => onShow(r)} className="text-cyan-700 hover:underline">{i ? ', ' : ''}{r.title}</button>)}</div>}
      <div className="text-[10px] uppercase tracking-wider text-slate-300">{reply.source === 'ai' ? t('help.fromAi') : t('help.fromGuide')}</div>
    </div>
  )
}
