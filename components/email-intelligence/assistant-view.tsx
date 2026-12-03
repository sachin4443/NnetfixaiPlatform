'use client'

import { useState, type FormEvent } from 'react'
import { Bot, FileText, LoaderCircle, Send, ShieldCheck, Sparkles } from 'lucide-react'
import {
  Badge, Button, Card, CardHeader, ErrorNotice, ViewHeader, inputClass,
} from './primitives'
import { apiSend, formatDateTime, titleCase, type AskSource, type Citation } from './types'

type AskResponse = {
  answer: string
  citations: Citation[]
  sources: AskSource[]
  grounded: boolean
  model: string
}

const SUGGESTIONS = [
  'What are the open P0 items this month?',
  'Summarise all GST notices received in the last 90 days.',
  'Which senders have the most unresolved action items?',
  'What deadlines were mentioned in legal correspondence?',
]

/**
 * AI assistant. Answers are grounded in the email knowledge base: the route
 * retrieves chunks first and the model may only cite what it was given, so every
 * claim carries a citation back to a real message.
 */
export function AssistantView({ onNotice }: { onNotice: (message: string) => void }) {
  const [question, setQuestion] = useState('')
  const [companyId, setCompanyId] = useState('')
  const [category, setCategory] = useState('')
  const [department, setDepartment] = useState('')
  const [asking, setAsking] = useState(false)
  const [result, setResult] = useState<AskResponse | null>(null)
  const [failure, setFailure] = useState<string | null>(null)

  async function ask(event?: FormEvent<HTMLFormElement>, override?: string) {
    event?.preventDefault()
    const text = (override ?? question).trim()
    if (!text) { onNotice('Type a question first.'); return }

    setAsking(true)
    setFailure(null)
    const response = await apiSend<AskResponse>('/api/email-intelligence/ask', 'POST', {
      question: text,
      companyId: companyId || undefined,
      category: category || undefined,
      department: department || undefined,
    })
    setAsking(false)

    if (!response.ok || !response.data) {
      setFailure(response.error ?? 'Unable to answer from the email knowledge base.')
      setResult(null)
      return
    }
    setResult(response.data)
    setQuestion(text)
  }

  return (
    <div className="mx-auto max-w-[1100px] px-4 py-6 sm:px-7 lg:px-9">
      <ViewHeader
        eyebrow="V-INTEL MAIL · AI ASSISTANT"
        title="AI assistant"
        description="Ask questions across your mail. Answers are grounded in retrieved email chunks and every claim carries a citation back to the source message."
      />

      <Card className="mb-5">
        <CardHeader
          title="Ask the knowledge base"
          subtitle="Retrieval runs first, then the model answers only from what it retrieved."
          icon={Bot}
        />
        <form onSubmit={ask} className="space-y-4 p-5">
          <label className="flex flex-col gap-1.5">
            <span className="text-[11px] font-semibold text-slate-600">Question</span>
            <textarea
              value={question}
              onChange={(event) => setQuestion(event.target.value)}
              rows={3}
              maxLength={2000}
              placeholder="What did MARG Infra say about the GST assessment deadline?"
              className="w-full rounded-xl border border-slate-200 bg-[#f8fbfd] p-3.5 text-sm leading-6 text-slate-700 outline-none transition focus:border-cyan-400 focus:ring-4 focus:ring-cyan-500/10"
            />
          </label>

          <div className="grid gap-3 sm:grid-cols-3">
            <label className="flex flex-col gap-1.5">
              <span className="text-[11px] font-semibold text-slate-600">Category</span>
              <select value={category} onChange={(event) => setCategory(event.target.value)} className={inputClass}>
                <option value="">All categories</option>
                {['Legal', 'Tax', 'Finance', 'Compliance', 'Operational', 'HR', 'Vendor', 'Customer', 'Uncategorized'].map((option) => (
                  <option key={option} value={option}>{option}</option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1.5">
              <span className="text-[11px] font-semibold text-slate-600">Department</span>
              <select value={department} onChange={(event) => setDepartment(event.target.value)} className={inputClass}>
                <option value="">All departments</option>
                {['Legal', 'Finance', 'Tax', 'Compliance', 'Operations', 'HR', 'Sales', 'Management', 'IT'].map((option) => (
                  <option key={option} value={option}>{option}</option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1.5">
              <span className="text-[11px] font-semibold text-slate-600">Company ID</span>
              <input
                value={companyId}
                onChange={(event) => setCompanyId(event.target.value)}
                placeholder="Optional — restrict to one entity"
                className={inputClass}
              />
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button type="submit" variant="primary" disabled={asking}>
              {asking ? <LoaderCircle className="size-3.5 animate-spin" /> : <Send className="size-3.5" />}
              {asking ? 'Retrieving and answering' : 'Ask'}
            </Button>
            <span className="flex items-center gap-1.5 text-[10px] text-slate-400">
              <ShieldCheck className="size-3 text-emerald-600" />
              Grounded answers only — no ungrounded claims
            </span>
          </div>

          <div className="border-t border-slate-100 pt-3">
            <p className="mb-2 text-[10px] font-bold uppercase tracking-wider text-slate-400">Try one of these</p>
            <div className="flex flex-wrap gap-2">
              {SUGGESTIONS.map((suggestion) => (
                <button
                  key={suggestion}
                  type="button"
                  onClick={() => { setQuestion(suggestion); void ask(undefined, suggestion) }}
                  disabled={asking}
                  className="rounded-full border border-slate-200 bg-white px-3 py-1.5 text-[11px] font-medium text-slate-600 transition hover:border-cyan-300 hover:bg-cyan-50/50 hover:text-primary disabled:opacity-50"
                >
                  {suggestion}
                </button>
              ))}
            </div>
          </div>
        </form>
      </Card>

      {failure && <ErrorNotice message={failure} />}

      {result && (
        <div className="space-y-4">
          <Card className="border-cyan-100">
            <CardHeader
              title="Answer"
              subtitle={result.model ? `Generated by ${result.model}` : 'Generated answer'}
              icon={Sparkles}
              action={result.grounded ? <Badge tone="success">Grounded</Badge> : <Badge tone="warning">Ungrounded</Badge>}
            />
            <div className="p-5">
              <p className="text-sm leading-6 whitespace-pre-wrap text-slate-700">{result.answer}</p>
            </div>
          </Card>

          {result.citations.length > 0 && (
            <Card>
              <CardHeader title="Citations" subtitle={`${result.citations.length} claim(s) traced to source text`} icon={FileText} />
              <ul className="divide-y divide-slate-100">
                {result.citations.map((citation) => (
                  <li key={citation.index} className="px-5 py-3.5">
                    <div className="flex items-start gap-2.5">
                      <span className="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full bg-cyan-50 text-[10px] font-bold text-primary">
                        {citation.index}
                      </span>
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-[#173a5b]">{citation.subject}</p>
                        <p className="mt-1 border-l-2 border-cyan-200 pl-2.5 text-[11px] leading-5 text-slate-500 italic">
                          &ldquo;{citation.quote}&rdquo;
                        </p>
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            </Card>
          )}

          {result.sources.length > 0 && (
            <Card>
              <CardHeader title="Retrieved sources" subtitle={`${result.sources.length} email chunk(s) used as context`} icon={FileText} />
              <ul className="divide-y divide-slate-100">
                {result.sources.map((source) => (
                  <li key={`${source.messageId}-${source.sectionLabel}`} className="flex items-start justify-between gap-3 px-5 py-3">
                    <div className="min-w-0">
                      <p className="truncate text-xs font-semibold text-[#173a5b]">{source.subject}</p>
                      <p className="mt-0.5 truncate text-[10px] text-slate-400">
                        {source.senderName || source.sender} · {formatDateTime(source.receivedAt)} · {source.sectionLabel}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <Badge tone="muted">{titleCase(source.category)}</Badge>
                      <Badge tone="info">{Math.round(source.score * 100)}%</Badge>
                    </div>
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </div>
      )}
    </div>
  )
}
