'use client'

import { useMemo, useState } from 'react'
import useSWR from 'swr'
import { Cable, FileCode2, Lock, PlayCircle } from 'lucide-react'
import { Badge, Button, Card, CardHeader, Field, Metric, ViewHeader, formatDate, inputClass } from '../primitives'
import { useSurface, type SurfaceProps } from './shared'
import { Outcome, Pill, SimpleTable, Warnings } from './bits'

type Catalogue = {
  tools: { name: string; purpose: string; sideEffect: string; guarded: boolean; invocations: number; lastInvoked: string | null; status: string }[]
  totals: { tools: number; guarded: number; readOnly: number; invocations: number; failed: number }
  dualControl: boolean
  warnings: string[]
}
type Schema = { type: string; properties?: Record<string, { type?: string; description?: string }>; required?: string[] }
type ServerInfo = { endpoint: string; transport: string; protocolVersion: string; schemaVersion: string; tools: { name: string; description: string; inputSchema: Schema; annotations: { guarded: boolean; readOnlyHint: boolean } }[] }

const fetcher = (url: string) => fetch(url).then((response) => response.json())

/** Menu 13 — the private MCP server other AI Legal modules call. */
export function McpView({ panel, scope }: SurfaceProps) {
  const { result, refresh } = useSurface<Catalogue>('mcp', scope)
  const { data: server } = useSWR<ServerInfo>('/api/gst-intelligence/mcp', fetcher)
  const totals = result?.totals

  return (
    <div className="space-y-5">
      <ViewHeader eyebrow="Menu 13 · MCP Integrations" title={panel} description="GST Intelligence is exposed to the other AI Legal modules as an MCP server (JSON-RPC 2.0 over HTTP). Every call is checked against the caller's organisation and logged with a hash of its arguments. Filing, payment and publication are guarded and never run through MCP." />
      <div className="grid gap-3 sm:grid-cols-4">
        <Metric label="Tools" value={totals?.tools ?? 0} />
        <Metric label="Read-only / analysis" value={totals?.readOnly ?? 0} tone="success" />
        <Metric label="Guarded" value={totals?.guarded ?? 0} tone="warning" />
        <Metric label="Calls logged" value={totals?.invocations ?? 0} detail={`${totals?.failed ?? 0} failed`} />
      </div>

      {panel === 'Internal AI Legal connectivity' && server && (
        <Card>
          <CardHeader title="Server endpoint" icon={Cable} />
          <dl className="grid gap-2 px-5 py-4 text-[11px] sm:grid-cols-2">
            <div><dt className="text-slate-500">Endpoint</dt><dd className="font-mono text-[#173a5b]">{server.endpoint}</dd></div>
            <div><dt className="text-slate-500">Transport</dt><dd className="text-[#173a5b]">{server.transport}</dd></div>
            <div><dt className="text-slate-500">Protocol version</dt><dd className="text-[#173a5b]">{server.protocolVersion}</dd></div>
            <div><dt className="text-slate-500">Tool schema version</dt><dd className="text-[#173a5b]">{server.schemaVersion}</dd></div>
          </dl>
          <p className="border-t border-slate-100 px-5 py-3 text-[11px] leading-5 text-slate-500">Methods: <code>initialize</code>, <code>ping</code>, <code>tools/list</code>, <code>tools/call</code>. Callers sign in as a portal user; results are scoped to that user&apos;s organisation.</p>
        </Card>
      )}

      {(panel === 'MCP tool catalogue' || panel === 'Internal AI Legal connectivity') && <TryTool tools={server?.tools ?? []} onDone={refresh} />}

      {panel === 'Tool contracts' ? (
        <Card>
          <CardHeader title="Tool contracts" subtitle="Input schema of each tool (JSON Schema). Unknown or missing required arguments are refused." icon={FileCode2} />
          <SimpleTable
            head={['Tool', 'Arguments', 'Required']}
            rows={(server?.tools ?? []).map((tool) => [
              <span key="n" className="font-mono font-semibold text-[#173a5b]">{tool.name}</span>,
              <span key="a" className="block max-w-[460px]">{Object.entries(tool.inputSchema.properties ?? {}).map(([key, value]) => `${key} (${value.type ?? 'any'})`).join(', ') || 'none'}</span>,
              (tool.inputSchema.required ?? []).join(', ') || '—',
            ])}
          />
        </Card>
      ) : (
        <Card>
          <CardHeader title={panel === 'Guarded tools' ? 'Guarded tools' : 'Tool catalogue'} subtitle={result?.dualControl ? 'Dual control is on for guarded tools.' : undefined} icon={panel === 'Guarded tools' ? Lock : Cable} />
          <SimpleTable
            head={['Tool', 'Purpose', 'Side effect', 'Calls', 'Last call', 'Status']}
            rows={(result?.tools ?? []).filter((tool) => panel !== 'Guarded tools' || tool.guarded).map((tool) => [
              <span key="n" className="font-mono font-semibold text-[#173a5b]">{tool.name}</span>,
              <span key="p" className="block max-w-[320px]">{tool.purpose}</span>,
              tool.guarded ? <Badge key="g" tone="danger">{tool.sideEffect}</Badge> : tool.sideEffect,
              tool.invocations, formatDate(tool.lastInvoked),
              <Pill key="s" tone={tool.guarded ? 'warning' : 'success'}>{tool.status.replaceAll('_', ' ')}</Pill>,
            ])}
          />
        </Card>
      )}
      <Warnings items={result?.warnings} />
    </div>
  )
}

function TryTool({ tools, onDone }: { tools: ServerInfo['tools']; onDone: () => void }) {
  const runnable = tools.filter((tool) => !tool.annotations.guarded)
  const [name, setName] = useState('gst.search_law')
  const tool = useMemo(() => runnable.find((item) => item.name === name) ?? runnable[0], [runnable, name])
  const [args, setArgs] = useState<Record<string, string>>({ query: 'Section 16 input tax credit' })
  const [busy, setBusy] = useState(false)
  const [output, setOutput] = useState<{ ok: boolean; text: string } | null>(null)

  async function call() {
    if (!tool) return
    setBusy(true)
    setOutput(null)
    const properties = tool.inputSchema.properties ?? {}
    const payload: Record<string, unknown> = {}
    for (const [key, raw] of Object.entries(args)) {
      if (!(key in properties) || raw === '') continue
      const type = properties[key]?.type
      payload[key] = type === 'number' ? Number(raw) : type === 'boolean' ? raw === 'true' : type === 'array' ? raw.split(',').map((item) => item.trim()) : raw
    }
    try {
      const response = await fetch('/api/gst-intelligence/mcp', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: Date.now(), method: 'tools/call', params: { name: tool.name, arguments: payload } }),
      })
      const body = await response.json()
      const text = body?.result?.structuredContent ? JSON.stringify(body.result.structuredContent.result, null, 2) : body?.result?.content?.[0]?.text ?? body?.error?.message ?? 'No result'
      setOutput({ ok: !body?.result?.isError && !body?.error, text })
      onDone()
    } catch {
      setOutput({ ok: false, text: 'The MCP server could not be reached.' })
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card>
      <CardHeader title="Try a tool" subtitle="Runs a real call through the MCP endpoint and logs it in Invocation log." icon={PlayCircle} />
      <div className="grid gap-4 px-5 py-4 md:grid-cols-3">
        <Field label="Tool">
          <select value={tool?.name ?? ''} onChange={(event) => { setName(event.target.value); setArgs({}) }} className={inputClass}>
            {runnable.map((item) => <option key={item.name} value={item.name}>{item.name}</option>)}
          </select>
        </Field>
        {Object.entries(tool?.inputSchema.properties ?? {}).map(([key, property]) => (
          <Field key={key} label={`${key}${tool?.inputSchema.required?.includes(key) ? ' *' : ''}`} hint={property.description}>
            <input value={args[key] ?? ''} onChange={(event) => setArgs({ ...args, [key]: event.target.value })} className={inputClass} />
          </Field>
        ))}
      </div>
      <div className="border-t border-slate-100 px-5 py-3"><Button variant="primary" onClick={() => void call()} disabled={busy || !tool}>{busy ? 'Calling…' : 'Call tool'}</Button></div>
      {output && (
        <div className="space-y-2 px-5 pb-4">
          <Outcome kind={output.ok ? 'ok' : 'error'} message={output.ok ? 'Tool returned a result.' : output.text} />
          {output.ok && <pre className="max-h-80 overflow-auto rounded-lg bg-slate-50 p-3 font-mono text-[10px] leading-4 text-slate-700">{output.text}</pre>}
        </div>
      )}
    </Card>
  )
}
