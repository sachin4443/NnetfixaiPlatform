'use client'

import { useState } from 'react'
import { GitCompare, Radar, Upload, Workflow } from 'lucide-react'
import { Badge, Button, Card, CardHeader, Field, Metric, ViewHeader, formatDate, inputClass, publicationTone } from '../primitives'
import { postGst, useRecords, useSurface, type SurfaceProps } from './shared'
import { Outcome, Pill, SimpleTable, Warnings, fileInputClass } from './bits'

type UpdateQueue = {
  states: { state: string; count: number; description: string }[]
  sources: { code: string; name: string; authority: string; jurisdiction: string; type: string; cadence: string; reliability: string; termsReviewed: boolean; health: string; baseUrl: string | null }[]
  totals: { queued: number; reviewPending: number; published: number; rejected: number; sources: number; monitoringEnabled: number }
  warnings: string[]
}

type Ingested = { queueId: string; state: string; reviewCaseId: string | null; priority: string; diffSummary: string; impactSummary: string; classification?: { kind: string } }

/** Menu 11 — Automatic Legal Updates: ingest, detect, assess, review, publish. */
export function UpdatesView({ panel, scope, jurisdictions, jurisdictionCode, onNotice, onRefresh }: SurfaceProps) {
  const { result, refresh: refreshQueue } = useSurface<UpdateQueue>('update-queue', scope)
  const { rows, isLoading, refresh } = useRecords('update_queue', scope)
  const [file, setFile] = useState<File | null>(null)
  const [jurisdiction, setJurisdiction] = useState(jurisdictionCode ?? 'IN-CENTRAL')
  const [externalUrl, setExternalUrl] = useState('')
  const [busy, setBusy] = useState<string | null>(null)
  const [outcome, setOutcome] = useState<{ kind: 'ok' | 'error'; message: string } | null>(null)

  const reload = () => { refresh(); refreshQueue(); onRefresh() }

  async function ingest() {
    if (!file) { setOutcome({ kind: 'error', message: 'Choose the notification, circular or order (PDF, Word or text).' }); return }
    setBusy('ingest')
    setOutcome(null)
    try {
      const form = new FormData()
      form.set('file', file)
      if (jurisdiction) form.set('jurisdictionCode', jurisdiction)
      if (externalUrl) form.set('externalUrl', externalUrl)
      const result = await postGst<Ingested>('/api/gst-intelligence/updates', form)
      setOutcome({ kind: 'ok', message: result.state === 'DUPLICATE' ? 'This document is already in the queue (same content).' : `Queued as ${result.state.replaceAll('_', ' ')}, priority ${result.priority}. ${result.diffSummary ?? ''}` })
      onNotice('Legal update ingested')
      reload()
    } catch (error) {
      setOutcome({ kind: 'error', message: error instanceof Error ? error.message : 'The document could not be ingested' })
    } finally {
      setBusy(null)
    }
  }

  async function act(queueId: string, action: string) {
    setBusy(`${queueId}:${action}`)
    setOutcome(null)
    try {
      const path = action === 'publish' ? '/api/gst-intelligence/updates/publish' : '/api/gst-intelligence/updates/action'
      const result = await postGst<{ state: string; chunks?: number }>(path, { queueId, action })
      setOutcome({ kind: 'ok', message: action === 'publish' ? `Published to the library and the knowledge base (${result.chunks ?? 0} passages).` : `Update is now ${String(result.state).replaceAll('_', ' ')}.` })
      reload()
    } catch (error) {
      setOutcome({ kind: 'error', message: error instanceof Error ? error.message : 'The action failed' })
    } finally {
      setBusy(null)
    }
  }

  const totals = result?.totals
  const showStates = panel === 'Publication states'

  return (
    <div className="space-y-5">
      <ViewHeader eyebrow="Menu 11 · Automatic Legal Updates" title={panel} description="Official documents pass through quarantine, parsing, classification, change detection and impact analysis, then wait for a verified expert. Nothing reaches the library or the AI knowledge base until it is approved and the source is verified." />
      <div className="grid gap-3 sm:grid-cols-4">
        <Metric label="In the pipeline" value={totals?.queued ?? 0} />
        <Metric label="Waiting for review" value={totals?.reviewPending ?? 0} tone="warning" />
        <Metric label="Published" value={totals?.published ?? 0} tone="success" />
        <Metric label="Monitored sources" value={totals?.sources ?? 0} detail={`${totals?.monitoringEnabled ?? 0} jurisdictions monitored`} />
      </div>

      {!showStates && (
        <Card>
          <CardHeader title="Ingest an official document" subtitle="Notification, circular, instruction, order or judgment. Scans are read with OCR." icon={Upload} />
          <div className="grid gap-4 px-5 py-4 md:grid-cols-3">
            <Field label="Document"><input type="file" accept=".pdf,.docx,.txt,.html,.md" onChange={(event) => setFile(event.target.files?.[0] ?? null)} className={fileInputClass} /></Field>
            <Field label="Jurisdiction">
              <select value={jurisdiction} onChange={(event) => setJurisdiction(event.target.value)} className={inputClass}>
                {jurisdictions.map((item) => <option key={item.code} value={item.code}>{item.name}</option>)}
              </select>
            </Field>
            <Field label="Official URL (optional)"><input value={externalUrl} onChange={(event) => setExternalUrl(event.target.value)} className={inputClass} placeholder="https://cbic-gst.gov.in/..." /></Field>
          </div>
          <div className="flex flex-wrap items-center gap-3 border-t border-slate-100 px-5 py-3">
            <Button variant="primary" onClick={() => void ingest()} disabled={busy !== null}>{busy === 'ingest' ? 'Ingesting…' : 'Ingest'}</Button>
          </div>
        </Card>
      )}
      {outcome && <Outcome kind={outcome.kind} message={outcome.message} />}

      {showStates ? (
        <Card>
          <CardHeader title="Publication states" subtitle="Every update moves through these states; each move is recorded in Update events." icon={Workflow} />
          <SimpleTable head={['State', 'Updates', 'Meaning']} rows={(result?.states ?? []).map((state) => [<Pill key="s" tone={publicationTone(state.state)}>{state.state.replaceAll('_', ' ')}</Pill>, state.count, state.description])} />
        </Card>
      ) : (
        <Card>
          <CardHeader title="Update queue" subtitle="Verify the source, approve in Auditor & Expert Panel → Review cases, then publish." icon={panel === 'Impact analysis' ? Radar : GitCompare} />
          {isLoading && !rows.length ? <p className="px-5 py-4 text-[11px] text-slate-400">Loading the queue…</p> : (
            <SimpleTable
              empty="No updates yet. Ingest an official document above."
              head={['Update', 'Detected', 'State', panel === 'Impact analysis' ? 'Impact' : 'Change detected', 'Actions']}
              rows={rows.map((row) => {
                const id = String(row.id)
                const state = String(row.state)
                const closed = ['PUBLISHED', 'REJECTED', 'WITHDRAWN', 'DUPLICATE'].includes(state)
                return [
                  <span key="t" className="block max-w-[260px]"><span className="font-semibold text-[#173a5b]">{String(row.title ?? row.reference_number ?? 'Untitled')}</span><span className="block text-[10px] text-slate-400">{String(row.document_kind ?? '')} · {String(row.jurisdiction_code)} · <Badge tone={row.priority === 'CRITICAL' ? 'danger' : row.priority === 'HIGH' ? 'warning' : 'info'}>{String(row.priority)}</Badge></span></span>,
                  formatDate(row.detected_at),
                  <Pill key="s" tone={publicationTone(state)}>{state.replaceAll('_', ' ')}</Pill>,
                  <span key="d" className="block max-w-[320px] text-[11px] leading-4">{String((panel === 'Impact analysis' ? row.impact_summary : row.diff_summary) ?? '—')}</span>,
                  closed ? <span key="a" className="text-[10px] text-slate-400">—</span> : (
                    <span key="a" className="flex flex-wrap gap-1.5">
                      <Button onClick={() => void act(id, 'verify_source')} disabled={busy !== null}>Verify source</Button>
                      <Button variant="primary" onClick={() => void act(id, 'publish')} disabled={busy !== null} title="Needs an approved review and a verified source">Publish</Button>
                      <Button variant="danger" onClick={() => void act(id, 'reject')} disabled={busy !== null}>Reject</Button>
                    </span>
                  ),
                ]
              })}
            />
          )}
        </Card>
      )}
      <Warnings items={result?.warnings} />
    </div>
  )
}
