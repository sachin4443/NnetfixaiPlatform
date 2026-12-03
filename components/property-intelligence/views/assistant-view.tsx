'use client'

import { useState } from 'react'
import { Bot, Send, ShieldAlert, Sparkles } from 'lucide-react'
import { AI_AGENTS } from '@/lib/property-intelligence/constants'
import type { ViewContext } from '../workspace'
import { Badge, Button, Card, CardHeader, Empty, Field, inputClass } from '../primitives'

type Answer = { question: string; answer: string; model: string; evidenceSections: number; at: string }

const SUGGESTIONS = [
  'Is the ownership chain continuous from the mother deed to the present owner?',
  'Which government records are still missing for this property?',
  'Summarise the litigation and encumbrance position.',
  'Does the extent in the deed match the government record?',
  'What approvals are expired or about to expire?',
  'List the compliance rules this property fails and why.',
]

/**
 * Menu 20 · AI Property Legal Assistant.
 *
 * The model is given only the deterministic evidence pack built from stored
 * records, so an answer can never assert a fact the system does not hold. Every
 * response carries the professional-review disclaimer verbatim.
 */
export function AssistantView({ context }: { context: ViewContext }) {
  const { companyId, propertyId, lookups, enabledAgents, panel, onNotice } = context
  const [question, setQuestion] = useState('')
  const [asking, setAsking] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [history, setHistory] = useState<Answer[]>([])

  const propertyName = lookups.property.find((option) => option.id === propertyId)?.label ?? null
  const activeAgents = AI_AGENTS.filter((agent) => enabledAgents.length === 0 || enabledAgents.includes(agent.key))

  async function ask(text: string) {
    const trimmed = text.trim()
    if (trimmed.length < 3 || asking) return
    setAsking(true)
    setError(null)

    const params = new URLSearchParams()
    if (companyId) params.set('companyId', companyId)
    if (propertyId) params.set('propertyId', propertyId)

    const response = await fetch(`/api/property-intelligence/ask?${params.toString()}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ question: trimmed, propertyId }),
    })
    const body = await response.json().catch(() => null)
    setAsking(false)

    if (!response.ok) {
      setError(body?.error ?? 'The assistant could not answer')
      return
    }

    setHistory((previous) => [{
      question: trimmed,
      answer: String(body.answer ?? ''),
      model: String(body.model ?? ''),
      evidenceSections: Number(body.evidenceSections ?? 0),
      at: new Date().toISOString(),
    }, ...previous].slice(0, 12))
    setQuestion('')
    onNotice(`Answer grounded in ${body.evidenceSections ?? 0} evidence sections.`)
  }

  return (
    <div className="space-y-5">
      <Card>
        <CardHeader
          title="Ask the property engine"
          subtitle={propertyName ? `Answering from the records of ${propertyName}` : 'Select a property to ground the answer in its records'}
          icon={Bot}
          action={<Badge tone={propertyId ? 'success' : 'warning'}>{propertyId ? `${panel}` : 'No property selected'}</Badge>}
        />

        <div className="p-5">
          <form
            onSubmit={(event) => { event.preventDefault(); void ask(question) }}
            className="flex flex-col gap-3 sm:flex-row sm:items-end"
          >
            <Field label="Your question" className="flex-1">
              <textarea
                value={question}
                onChange={(event) => setQuestion(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
                    event.preventDefault()
                    void ask(question)
                  }
                }}
                rows={2}
                placeholder="Ask about title, extents, approvals, litigation, compliance or missing evidence…"
                className={`${inputClass} h-auto py-2 leading-5`}
                aria-label="Question for the property assistant"
              />
            </Field>
            <Button type="submit" variant="primary" disabled={asking || question.trim().length < 3} className="h-10 shrink-0">
              <Send className="size-3.5" />{asking ? 'Reading the records…' : 'Ask'}
            </Button>
          </form>

          <div className="mt-4 flex flex-wrap gap-1.5">
            {SUGGESTIONS.map((suggestion) => (
              <button
                key={suggestion}
                onClick={() => void ask(suggestion)}
                disabled={asking}
                className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-[11px] font-medium text-slate-600 transition hover:border-cyan-200 hover:bg-cyan-50/50 hover:text-[#102d4b] disabled:opacity-50"
              >
                {suggestion}
              </button>
            ))}
          </div>

          {error && <p role="alert" className="mt-4 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-[11px] leading-5 text-rose-800">{error}</p>}
        </div>
      </Card>

      {history.length === 0 ? (
        <Card>
          <Empty
            title="No answers yet"
            body="The assistant reads the property snapshot — deeds, documents, government records, approvals, litigation, valuations and the latest risk assessment — and answers only from what is stored."
            icon={Sparkles}
          />
        </Card>
      ) : (
        <div className="space-y-4">
          {history.map((entry) => (
            <Card key={entry.at}>
              <CardHeader
                title={entry.question}
                subtitle={`${entry.evidenceSections} evidence sections · ${entry.model} · ${new Date(entry.at).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}`}
                icon={Sparkles}
              />
              <div className="space-y-3 px-5 pb-5">
                <p className="text-[13px] leading-6 text-[#173a5b]">{entry.answer}</p>
                <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50/60 px-4 py-3">
                  <ShieldAlert className="mt-0.5 size-4 shrink-0 text-amber-600" />
                  <p className="text-[11px] leading-5 text-amber-900">
                    Generated from stored records. This is not legal advice — a licensed advocate, surveyor or chartered accountant must review it before you rely on it.
                  </p>
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}

      <Card>
        <CardHeader title="Specialised property agents" subtitle={`${activeAgents.length} of ${AI_AGENTS.length} enabled in the engine configuration`} icon={Bot} />
        <ul className="grid gap-3 p-5 md:grid-cols-2 xl:grid-cols-3">
          {AI_AGENTS.map((agent) => {
            const enabled = activeAgents.some((item) => item.key === agent.key)
            return (
              <li key={agent.key} className={`rounded-xl border p-4 ${enabled ? 'border-cyan-200 bg-cyan-50/40' : 'border-slate-200 bg-white opacity-70'}`}>
                <div className="flex items-start justify-between gap-2">
                  <p className="text-xs font-bold text-[#102d4b]">{agent.name}</p>
                  <Badge tone={enabled ? 'success' : 'muted'}>{enabled ? 'Enabled' : 'Disabled'}</Badge>
                </div>
                <p className="mt-1.5 text-[11px] leading-5 text-slate-500">{agent.responsibility}</p>
                <Button
                  variant="secondary"
                  className="mt-3"
                  onClick={() => void ask(`Acting as the ${agent.name}, assess ${agent.responsibility.toLowerCase()} for this property. State what the records prove, what is missing, and what a professional must verify.`)}
                  disabled={asking || !enabled}
                >
                  Run this agent
                </Button>
              </li>
            )
          })}
        </ul>
      </Card>
    </div>
  )
}
