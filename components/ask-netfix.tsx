'use client'

import { useEffect, useRef, useState } from 'react'
import { BookOpen, ChevronRight, CircleHelp, Database, FileText, Loader2, MessageSquareText, ReceiptIndianRupee, Send, Sparkles, X } from 'lucide-react'

type Fact = { key: string; label: string; value: string; detail?: string; menu: string }
type Source = { kind: 'record' | 'document' | 'gst-law' | 'help'; title: string; excerpt: string; menu?: string | null }
type Reply = { answer: string; source: 'ai' | 'composed'; facts: Fact[]; sources: Source[] }
type Turn = { question: string; reply?: Reply; error?: string }

const SUGGESTIONS = [
  'What requires attention today?',
  'Kitne employees hai aur kaun se departments me?',
  'Show open GST notices and the next reply due date',
  'What does Section 16(2)(aa) say about ITC?',
  'Employee kaise add kare?',
]

const KIND: Record<Source['kind'], { label: string; icon: typeof Database }> = {
  record: { label: 'Your records', icon: Database },
  document: { label: 'Your documents', icon: FileText },
  'gst-law': { label: 'GST library', icon: ReceiptIndianRupee },
  help: { label: 'Portal guide', icon: BookOpen },
}

/**
 * Ask Netfix panel: questions go to /api/ask, which answers from the
 * organisation's live data, its RAG documents, the GST statutory library and
 * the portal guide — only what the person's rights allow them to view.
 */
export function AskNetfixPanel({ onClose, onNavigate }: { onClose: () => void; onNavigate: (menu: string) => void }) {
  const [query, setQuery] = useState('')
  const [turns, setTurns] = useState<Turn[]>([])
  const [busy, setBusy] = useState(false)
  const bottom = useRef<HTMLDivElement>(null)

  useEffect(() => { bottom.current?.scrollIntoView({ behavior: 'smooth', block: 'end' }) }, [turns, busy])

  async function ask(question: string) {
    const text = question.trim()
    if (!text || busy) return
    setQuery('')
    setBusy(true)
    setTurns((list) => [...list, { question: text }])
    let turn: Turn
    try {
      const response = await fetch('/api/ask', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ question: text }) })
      const body = await response.json().catch(() => null)
      turn = response.ok && body ? { question: text, reply: body as Reply } : { question: text, error: body?.error ?? 'Ask Netfix could not answer right now.' }
    } catch {
      turn = { question: text, error: 'Ask Netfix could not be reached. Check the connection and try again.' }
    }
    setTurns((list) => [...list.slice(0, -1), turn])
    setBusy(false)
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-end bg-[#08233f]/15 p-4 backdrop-blur-[2px] sm:p-7" onClick={onClose}>
      <section role="dialog" aria-label="Ask Netfix" className="flex max-h-[calc(100vh-3rem)] w-full max-w-[480px] flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-[0_20px_70px_rgba(8,35,63,0.22)]" onClick={(event) => event.stopPropagation()}>
        <div className="flex items-center gap-3 border-b border-slate-100 bg-[#08233f] p-5 text-white">
          <div className="flex size-9 items-center justify-center rounded-xl bg-cyan-400/15 text-cyan-300"><Sparkles className="size-4" /></div>
          <div>
            <div className="text-sm font-bold">Ask Netfix</div>
            <div className="mt-0.5 flex items-center gap-1.5 text-[10px] text-slate-300"><span className="size-1.5 rounded-full bg-emerald-400" />Your data · documents · GST library · guide</div>
          </div>
          <button onClick={onClose} className="ml-auto rounded-lg p-1.5 text-slate-300 hover:bg-white/10" aria-label="Close assistant"><X className="size-4" /></button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-5">
          {!turns.length && (
            <>
              <p className="rounded-xl bg-[#f5f9fc] p-4 text-[12px] leading-5 text-slate-600">Ask about your companies, employees, GST notices, reconciliations, uploaded documents or how to do something in the portal. Answers use only what your rights let you see, with the source shown.</p>
              <div className="flex flex-col gap-2">
                {SUGGESTIONS.map((prompt) => (
                  <button key={prompt} onClick={() => void ask(prompt)} className="flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2.5 text-left text-[11px] font-medium text-slate-600 hover:border-cyan-200 hover:bg-cyan-50/40">
                    <MessageSquareText className="size-3.5 text-primary" />{prompt}<ChevronRight className="ml-auto size-3 text-slate-300" />
                  </button>
                ))}
              </div>
            </>
          )}
          {turns.map((turn, index) => (
            <div key={index} className="space-y-2">
              <div className="ml-auto w-fit max-w-[85%] rounded-xl bg-primary px-3 py-2 text-[11px] text-white">{turn.question}</div>
              {turn.error && <div role="alert" className="rounded-xl border border-rose-100 bg-rose-50 p-3 text-[11px] text-rose-700">{turn.error}</div>}
              {turn.reply && <Answer reply={turn.reply} onNavigate={(menu) => { onNavigate(menu); onClose() }} />}
            </div>
          ))}
          {busy && <div className="flex items-center gap-2 text-[11px] text-slate-400"><Loader2 className="size-3.5 animate-spin" />Looking through your records…</div>}
          <div ref={bottom} />
        </div>

        <div className="border-t border-slate-100 p-4">
          <div className="flex items-center gap-2 rounded-xl border border-slate-200 p-2 focus-within:border-cyan-400 focus-within:ring-4 focus-within:ring-cyan-500/10">
            <input value={query} onChange={(event) => setQuery(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter' && !event.nativeEvent.isComposing && event.keyCode !== 229) void ask(query) }} placeholder="Ask about your organisation…" aria-label="Question" className="min-w-0 flex-1 bg-transparent px-2 text-xs outline-none placeholder:text-slate-400" />
            <button onClick={() => void ask(query)} disabled={busy || !query.trim()} className="flex size-8 items-center justify-center rounded-lg bg-primary text-white hover:bg-cyan-700 disabled:opacity-50" aria-label="Send question"><Send className="size-3.5" /></button>
          </div>
          <div className="mt-2 flex items-center gap-1.5 text-[9px] text-slate-400"><CircleHelp className="size-3" />AI outputs are assistive and source-linked; legal views need professional review.</div>
        </div>
      </section>
    </div>
  )
}

function Answer({ reply, onNavigate }: { reply: Reply; onNavigate: (menu: string) => void }) {
  const groups = (Object.keys(KIND) as Source['kind'][]).map((kind) => ({ kind, items: reply.sources.filter((s) => s.kind === kind) })).filter((g) => g.items.length)
  return (
    <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-3" data-ask-answer>
      <p className="whitespace-pre-line text-[12px] leading-5 text-slate-700">{reply.answer}</p>
      {reply.facts.length > 0 && (
        <div className="grid grid-cols-2 gap-2">
          {reply.facts.map((fact) => (
            <button key={fact.key} onClick={() => onNavigate(fact.menu)} className="rounded-lg bg-[#f5f9fc] px-3 py-2 text-left hover:bg-cyan-50" title={`Open ${fact.menu}`}>
              <div className="text-[15px] font-bold text-[#102d4b]">{fact.value}</div>
              <div className="text-[10px] font-semibold text-slate-500">{fact.label}</div>
            </button>
          ))}
        </div>
      )}
      {groups.length > 0 && (
        <details className="text-[10px] text-slate-500">
          <summary className="cursor-pointer font-semibold text-slate-600">Sources ({reply.sources.length})</summary>
          <div className="mt-2 space-y-2">
            {groups.map(({ kind, items }) => {
              const Icon = KIND[kind].icon
              return (
                <div key={kind}>
                  <div className="mb-1 flex items-center gap-1 font-bold uppercase tracking-wide text-slate-400"><Icon className="size-3" />{KIND[kind].label}</div>
                  {items.map((item, i) => (
                    <div key={i} className="mb-1 rounded-md border border-slate-100 p-2">
                      <div className="font-semibold text-[#173a5b]">{item.title}</div>
                      <div className="line-clamp-3">{item.excerpt}</div>
                      {item.menu && <button onClick={() => onNavigate(item.menu!)} className="mt-1 font-semibold text-primary hover:underline">Open {item.menu} →</button>}
                    </div>
                  ))}
                </div>
              )
            })}
          </div>
        </details>
      )}
      <div className="text-[9px] text-slate-400">{reply.source === 'ai' ? 'Written by AI from the sources below.' : 'Composed from your records and the sources below.'}</div>
    </div>
  )
}
