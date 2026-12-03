'use client'

import { useState, type FormEvent } from 'react'
import useSWR from 'swr'
import { ArrowRight, CheckCircle2, Copy, Download, KeyRound, LoaderCircle, RefreshCw, Send, Workflow, XCircle } from 'lucide-react'
import {
  Badge, Button, Card, CardHeader, Empty, ErrorNotice, Field, Loading, inputClass, statusTone, titleCase,
} from './primitives'
import { apiFetch, apiSend, formatDateTime, formatRelative } from './types'

type N8nRun = {
  id: string; event: string; direction: string; status: string; executionId: string | null
  httpStatus: number | null; durationMs: number | null; error: string | null; createdAt: string
}

type N8nResponse = {
  config: {
    enabled: boolean; baseUrl: string; webhookPath: string; webhookUrl: string; events: string[]
    secretSet: boolean; lastDeliveryAt: string | null; lastDeliveryStatus: string | null
  }
  callbackUrl: string
  availableEvents: { id: string; label: string; description: string }[]
  runs: N8nRun[]
  canConfigure: boolean
}

const FLOW = [
  { node: 'Webhook', type: 'Trigger', detail: 'Receives signed events on your webhook path.' },
  { node: 'Verify signature', type: 'Code', detail: 'HMAC-SHA256 over timestamp.body; rejects stale or forged events.' },
  { node: 'Route by event', type: 'Switch', detail: 'Branches on email.received, security.alert, task.created.' },
  { node: 'Build action', type: 'Code', detail: 'Produces classify, create_task, draft_reply or ack.' },
  { node: 'Sign callback', type: 'Code', detail: 'Signs the response with the same secret.' },
  { node: 'POST callback', type: 'HTTP Request', detail: 'Writes back into V-INTEL MAIL. Replies land as drafts.' },
]

/**
 * n8n automation. One endpoint per workspace: outbound signed events to an
 * n8n Webhook node, inbound signed callbacks for classification, tasks and
 * draft replies. The downloadable workflow is pre-wired to both ends.
 */
export function N8nPanel({ onNotice }: { onNotice: (message: string) => void }) {
  const { data, error, isLoading, mutate } = useSWR<N8nResponse>('/api/email-intelligence/n8n', apiFetch)
  const [draft, setDraft] = useState<{ enabled: boolean; baseUrl: string; webhookPath: string; events: string[] } | null>(null)
  const [saving, setSaving] = useState(false)
  const [testing, setTesting] = useState(false)
  const [revealedSecret, setRevealedSecret] = useState<string | null>(null)

  if (isLoading) return <Loading label="Loading n8n configuration" />
  if (error || !data) return <ErrorNotice message="Unable to load the n8n configuration." onRetry={() => mutate()} />

  const form = draft ?? {
    enabled: data.config.enabled,
    baseUrl: data.config.baseUrl,
    webhookPath: data.config.webhookPath || 'netfix-mail',
    events: data.config.events.length ? data.config.events : ['email.received', 'security.alert'],
  }
  const update = (patch: Partial<typeof form>) => setDraft({ ...form, ...patch })
  const readOnly = !data.canConfigure

  async function save(event: FormEvent, rotateSecret = false) {
    event.preventDefault()
    setSaving(true)
    const result = await apiSend<{ signingSecret: string | null }>('/api/email-intelligence/n8n', 'PUT', { ...form, rotateSecret })
    setSaving(false)
    if (!result.ok) return onNotice(result.error ?? 'Unable to save the n8n configuration.')
    if (result.data?.signingSecret) setRevealedSecret(result.data.signingSecret)
    setDraft(null)
    await mutate()
    onNotice(rotateSecret ? 'Signing secret rotated. Update NETFIX_SIGNING_SECRET in n8n.' : 'n8n configuration saved.')
  }

  async function sendTest() {
    setTesting(true)
    const result = await apiSend<{ delivered: boolean; httpStatus?: number; error?: string }>('/api/email-intelligence/n8n/test', 'POST')
    setTesting(false)
    await mutate()
    onNotice(result.ok ? 'Test event delivered to n8n.' : (result.error ?? 'n8n did not accept the test event.'))
  }

  const copy = async (value: string, label: string) => {
    await navigator.clipboard.writeText(value)
    onNotice(`${label} copied.`)
  }

  return (
    <div className="flex flex-col gap-5">
      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_380px]">
        <Card>
          <CardHeader
            title="n8n connection"
            subtitle="V-INTEL MAIL posts signed events to your n8n Webhook node and accepts signed callbacks."
            icon={Workflow}
            action={<Badge tone={data.config.enabled ? 'success' : 'muted'}>{data.config.enabled ? 'Enabled' : 'Disabled'}</Badge>}
          />
          <form onSubmit={(event) => save(event)} className="flex flex-col gap-4 p-5">
            <div className="grid gap-4 md:grid-cols-2">
              <Field label="n8n instance URL" hint="Base URL only, e.g. https://n8n.yourcompany.com">
                <input className={inputClass} value={form.baseUrl} disabled={readOnly} placeholder="https://n8n.example.com" onChange={(e) => update({ baseUrl: e.target.value })} />
              </Field>
              <Field label="Webhook path" hint="Must match the Webhook node path. Production URL uses /webhook/.">
                <input className={inputClass} value={form.webhookPath} disabled={readOnly} placeholder="netfix-mail" onChange={(e) => update({ webhookPath: e.target.value })} />
              </Field>
            </div>

            <fieldset className="flex flex-col gap-2">
              <legend className="mb-1 text-[11px] font-semibold text-slate-600">Events to send</legend>
              <div className="grid gap-2 md:grid-cols-2">
                {data.availableEvents.map((item) => {
                  const checked = form.events.includes(item.id)
                  return (
                    <label key={item.id} className={`flex cursor-pointer items-start gap-3 rounded-lg border p-3 transition ${checked ? 'border-cyan-300 bg-cyan-50/50' : 'border-slate-200 bg-white hover:bg-slate-50'}`}>
                      <input
                        type="checkbox"
                        className="mt-0.5 accent-cyan-600"
                        checked={checked}
                        disabled={readOnly}
                        onChange={() => update({ events: checked ? form.events.filter((id) => id !== item.id) : [...form.events, item.id] })}
                      />
                      <span className="flex flex-col gap-0.5">
                        <span className="text-xs font-semibold text-[#102d4b]">{item.label} <code className="ml-1 font-mono text-[10px] font-normal text-slate-400">{item.id}</code></span>
                        <span className="text-[11px] leading-4 text-slate-500">{item.description}</span>
                      </span>
                    </label>
                  )
                })}
              </div>
            </fieldset>

            <label className="flex items-center gap-3 rounded-lg border border-slate-200 p-3">
              <input type="checkbox" className="accent-cyan-600" checked={form.enabled} disabled={readOnly} onChange={(e) => update({ enabled: e.target.checked })} />
              <span className="text-xs font-semibold text-[#102d4b]">Deliver events to n8n</span>
            </label>

            {!readOnly && (
              <div className="flex flex-wrap items-center gap-2">
                <Button type="submit" variant="primary" disabled={saving}>
                  {saving ? <LoaderCircle className="size-3.5 animate-spin" /> : <CheckCircle2 className="size-3.5" />} Save configuration
                </Button>
                <Button onClick={sendTest} disabled={testing || !data.config.webhookUrl}>
                  {testing ? <LoaderCircle className="size-3.5 animate-spin" /> : <Send className="size-3.5" />} Send test event
                </Button>
                {data.config.secretSet && (
                  <Button variant="ghost" onClick={() => save({ preventDefault() {} } as FormEvent, true)} disabled={saving}>
                    <RefreshCw className="size-3.5" /> Rotate secret
                  </Button>
                )}
              </div>
            )}
          </form>
        </Card>

        <Card>
          <CardHeader title="Endpoints & secret" subtitle="Wire these into n8n once." icon={KeyRound} />
          <div className="flex flex-col gap-4 p-5">
            <EndpointRow label="Outbound — n8n Webhook URL" value={data.config.webhookUrl || 'Save a URL and path first'} onCopy={data.config.webhookUrl ? () => copy(data.config.webhookUrl, 'Webhook URL') : undefined} />
            <EndpointRow label="Inbound — callback URL" value={data.callbackUrl} onCopy={() => copy(data.callbackUrl, 'Callback URL')} />
            <div className="flex flex-col gap-1.5">
              <span className="text-[11px] font-semibold text-slate-600">Signing secret</span>
              {revealedSecret ? (
                <div className="flex flex-col gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3">
                  <code className="break-all font-mono text-[11px] text-amber-900">{revealedSecret}</code>
                  <p className="text-[10px] leading-4 text-amber-800">Shown once. Set it as <code className="font-mono">NETFIX_SIGNING_SECRET</code> in the n8n environment.</p>
                  <Button onClick={() => copy(revealedSecret, 'Signing secret')}><Copy className="size-3.5" /> Copy secret</Button>
                </div>
              ) : (
                <Badge tone={data.config.secretSet ? 'success' : 'muted'}>{data.config.secretSet ? 'Sealed in vault' : 'Generated on first save'}</Badge>
              )}
            </div>
            <a
              href="/api/email-intelligence/n8n/workflow"
              className="inline-flex h-9 items-center justify-center gap-2 rounded-lg bg-[#08233f] px-3 text-xs font-semibold text-white transition hover:opacity-90"
            >
              <Download className="size-3.5" /> Download n8n workflow
            </a>
            <p className="text-[10px] leading-4 text-slate-400">In n8n: Workflows → Import from file, set <code className="font-mono">NETFIX_SIGNING_SECRET</code> and allow the built-in <code className="font-mono">crypto</code> module (<code className="font-mono">NODE_FUNCTION_ALLOW_BUILTIN=crypto</code>), then activate.</p>
          </div>
        </Card>
      </div>

      <Card>
        <CardHeader title="Execution flow" subtitle="The nodes in the downloadable workflow, in order." icon={ArrowRight} />
        <ol className="grid gap-3 p-5 md:grid-cols-3 xl:grid-cols-6">
          {FLOW.map((step, index) => (
            <li key={step.node} className="flex flex-col gap-1.5 rounded-lg border border-slate-200 p-3">
              <span className="flex items-center justify-between gap-2">
                <span className="font-mono text-[10px] text-slate-400">Step {index + 1}</span>
                <Badge tone="info">{step.type}</Badge>
              </span>
              <span className="text-xs font-bold text-[#102d4b]">{step.node}</span>
              <span className="text-[11px] leading-4 text-slate-500">{step.detail}</span>
            </li>
          ))}
        </ol>
      </Card>

      <Card>
        <CardHeader
          title="Recent executions"
          subtitle={data.config.lastDeliveryAt ? `Last delivery ${formatRelative(data.config.lastDeliveryAt)} · ${titleCase(data.config.lastDeliveryStatus)}` : 'Every outbound event and inbound callback is logged here.'}
          icon={Workflow}
          action={<Button variant="ghost" onClick={() => mutate()}><RefreshCw className="size-3.5" /> Refresh</Button>}
        />
        {data.runs.length === 0 ? (
          <div className="p-5"><Empty title="No executions yet" body="Send a test event to confirm n8n is reachable." icon={Workflow} /></div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-left text-xs">
              <thead className="border-b border-slate-100 text-[10px] uppercase tracking-wide text-slate-400">
                <tr>
                  <th scope="col" className="px-5 py-2.5 font-semibold">Event</th>
                  <th scope="col" className="px-3 py-2.5 font-semibold">Direction</th>
                  <th scope="col" className="px-3 py-2.5 font-semibold">Status</th>
                  <th scope="col" className="px-3 py-2.5 font-semibold">HTTP</th>
                  <th scope="col" className="px-3 py-2.5 font-semibold">Latency</th>
                  <th scope="col" className="px-5 py-2.5 font-semibold">When</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.runs.map((run) => (
                  <tr key={run.id}>
                    <td className="px-5 py-2.5">
                      <code className="font-mono text-[11px] text-[#102d4b]">{run.event}</code>
                      {run.error && <p className="mt-0.5 max-w-xs truncate text-[10px] text-rose-600" title={run.error}>{run.error}</p>}
                    </td>
                    <td className="px-3 py-2.5 text-slate-500">{titleCase(run.direction)}</td>
                    <td className="px-3 py-2.5">
                      <Badge tone={statusTone(run.status)}>
                        {run.status === 'failed' ? <XCircle className="size-3" /> : <CheckCircle2 className="size-3" />}
                        {titleCase(run.status)}
                      </Badge>
                    </td>
                    <td className="px-3 py-2.5 font-mono text-slate-500">{run.httpStatus ?? '—'}</td>
                    <td className="px-3 py-2.5 font-mono text-slate-500">{run.durationMs != null ? `${run.durationMs} ms` : '—'}</td>
                    <td className="px-5 py-2.5 text-slate-500" title={formatDateTime(run.createdAt)}>{formatRelative(run.createdAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  )
}

function EndpointRow({ label, value, onCopy }: { label: string; value: string; onCopy?: () => void }) {
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-[11px] font-semibold text-slate-600">{label}</span>
      <div className="flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
        <code className="min-w-0 flex-1 truncate font-mono text-[11px] text-[#173a5b]" title={value}>{value}</code>
        {onCopy && (
          <button type="button" onClick={onCopy} aria-label={`Copy ${label}`} className="text-slate-400 transition hover:text-primary">
            <Copy className="size-3.5" />
          </button>
        )}
      </div>
    </div>
  )
}
