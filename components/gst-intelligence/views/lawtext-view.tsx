'use client'

import { useState } from 'react'
import useSWR from 'swr'
import { BookOpenText, Gavel, Library, Upload } from 'lucide-react'
import { COURT_TIERS } from '@/lib/gst-intelligence/constants'
import { Button, Card, CardHeader, Field, Metric, ViewHeader, formatDate, inputClass } from '../primitives'
import { postGst, type SurfaceProps } from './shared'
import { Outcome, Pill, SimpleTable, fileInputClass } from './bits'

type TextStatus = {
  key: string; title: string; documentCode: string; versionLabel: string; role: string; era: string; jurisdictionCode: string; effectiveFrom: string
  publishers: string[]; bundled: boolean; note: string | null
  loaded: { at: string; method: string; url: string; sections: number; verification: string } | null
}
type Status = { texts: TextStatus[]; custom: Record<string, unknown>[]; families: readonly { family: string; label: string; era: string }[] }
type LoadResult = { sections: number; method: string; versionsCreated: number; textsFilled: number; passages: number; alreadyLoaded: boolean; reviewCaseId: string | null }

const fetcher = (url: string) => fetch(url, { cache: 'no-store' }).then(async (response) => {
  const body = await response.json()
  if (!response.ok) throw new Error(body?.error ?? 'Request failed')
  return body
})

const METHOD: Record<string, string> = { OFFICIAL_FETCH: 'Fetched from publisher', BUNDLED_SNAPSHOT: 'Bundled official copy', OFFICIAL_UPLOAD: 'Uploaded by you' }

/** Menu 03 — official statute text (load, upload, custom Acts) and judgment upload. */
export function LawTextView({ panel, jurisdictions, jurisdictionCode, onNotice, onRefresh }: SurfaceProps) {
  const { data, mutate } = useSWR<Status>('/api/gst-intelligence/law-texts', fetcher)
  const [busy, setBusy] = useState<string | null>(null)
  const [outcome, setOutcome] = useState<{ kind: 'ok' | 'error'; message: string } | null>(null)
  const [uploads, setUploads] = useState<Record<string, File | null>>({})
  const [custom, setCustom] = useState({ title: '', family: 'SGST_ACT', jurisdictionCode: jurisdictionCode ?? 'IN-CENTRAL', versionLabel: '', effectiveFrom: '', url: '' })
  const [customFile, setCustomFile] = useState<File | null>(null)
  const [judgment, setJudgment] = useState({ caseName: '', citation: '', court: 'HIGH_COURT', judgmentDate: '', jurisdictionCode: jurisdictionCode ?? 'IN-CENTRAL', provisions: '', outcome: '', url: '' })
  const [judgmentFile, setJudgmentFile] = useState<File | null>(null)

  const done = (message: string) => { setOutcome({ kind: 'ok', message }); onNotice(message); void mutate(); onRefresh() }
  async function run(id: string, task: () => Promise<string>) {
    setBusy(id)
    setOutcome(null)
    try { done(await task()) } catch (error) { setOutcome({ kind: 'error', message: error instanceof Error ? error.message : 'The request failed' }) } finally { setBusy(null) }
  }
  const describe = (result: LoadResult) => result.alreadyLoaded
    ? 'This exact text is already loaded — nothing changed.'
    : `${result.sections} sections loaded (${METHOD[result.method] ?? result.method}): ${result.textsFilled} provisions got their first text, ${result.versionsCreated} new provision versions, ${result.passages} searchable passages. A review case was opened for an expert spot-check.`

  const load = (key: string, mode: string) => run(`${key}:${mode}`, async () => describe(await postGst<LoadResult>('/api/gst-intelligence/law-texts', { action: 'load', key, mode })))
  const loadAll = () => run('all', async () => {
    const result = await postGst<{ results: { key: string; ok: boolean; message: string }[] }>('/api/gst-intelligence/law-texts', { action: 'load_all', mode: 'auto' })
    const ok = result.results.filter((item) => item.ok).length
    const failed = result.results.filter((item) => !item.ok)
    return result.results.length ? `${ok} text(s) loaded.${failed.length ? ` Not reachable now — upload the publisher's file instead: ${failed.map((item) => item.key).join(', ')}.` : ''}` : 'Every available text is already loaded.'
  })
  const upload = (key: string) => run(`${key}:upload`, async () => {
    const file = uploads[key]
    if (!file) throw new Error('Choose the publisher\'s PDF or HTML file first.')
    const form = new FormData()
    form.set('key', key)
    form.set('file', file)
    return describe(await postGst<LoadResult>('/api/gst-intelligence/law-texts', form))
  })
  const loadCustom = () => run('custom', async () => {
    const form = new FormData()
    for (const [key, value] of Object.entries(custom)) if (value) form.set(key, value)
    if (customFile) form.set('file', customFile)
    return describe(await postGst<LoadResult>('/api/gst-intelligence/law-texts', form))
  })
  const addJudgment = () => run('judgment', async () => {
    const form = new FormData()
    form.set('kind', 'judgment')
    for (const [key, value] of Object.entries(judgment)) if (value) form.set(key, value)
    if (judgmentFile) form.set('file', judgmentFile)
    const result = await postGst<{ passages: number; ocr: boolean }>('/api/gst-intelligence/law-texts', form)
    return `Judgment stored (${result.passages} passages${result.ocr ? ', read with OCR' : ''}). It stays UNVERIFIED and out of search answers until an expert approves it in Auditor & Expert Panel → Review cases.`
  })

  const texts = data?.texts ?? []
  const loaded = texts.filter((item) => item.loaded).length
  const sections = texts.reduce((sum, item) => sum + (item.loaded?.sections ?? 0), 0)

  if (panel === 'Case law') {
    return (
      <div className="space-y-5">
        <ViewHeader eyebrow="Menu 03 · Legal Knowledge Library" title="Case law" description="Upload a judgment or order (PDF, Word, HTML or a scan) or give its official court URL. The full text is stored with its SHA-256; it becomes searchable and quotable only after an expert verifies it." />
        <Card>
          <CardHeader title="Add a judgment" subtitle="Supreme Court, High Court, Tribunal or Advance Ruling. Scans are read with OCR." icon={Gavel} />
          <div className="grid gap-4 px-5 py-4 md:grid-cols-3">
            <Field label="Case name (parties)"><input value={judgment.caseName} onChange={(event) => setJudgment({ ...judgment, caseName: event.target.value })} className={inputClass} placeholder="ABC Traders v. Union of India" /></Field>
            <Field label="Citation / case number"><input value={judgment.citation} onChange={(event) => setJudgment({ ...judgment, citation: event.target.value })} className={inputClass} placeholder="W.P. No. 1234 of 2024" /></Field>
            <Field label="Court / forum">
              <select value={judgment.court} onChange={(event) => setJudgment({ ...judgment, court: event.target.value })} className={inputClass}>
                {COURT_TIERS.map((court) => <option key={court} value={court}>{court.replaceAll('_', ' ').toLowerCase()}</option>)}
              </select>
            </Field>
            <Field label="Judgment date"><input type="date" value={judgment.judgmentDate} onChange={(event) => setJudgment({ ...judgment, judgmentDate: event.target.value })} className={inputClass} /></Field>
            <Field label="Jurisdiction">
              <select value={judgment.jurisdictionCode} onChange={(event) => setJudgment({ ...judgment, jurisdictionCode: event.target.value })} className={inputClass}>
                {jurisdictions.map((item) => <option key={item.code} value={item.code}>{item.name}</option>)}
              </select>
            </Field>
            <Field label="Provisions considered"><input value={judgment.provisions} onChange={(event) => setJudgment({ ...judgment, provisions: event.target.value })} className={inputClass} placeholder="Section 16(2)(c), Section 73" /></Field>
            <Field label="Outcome (optional)"><input value={judgment.outcome} onChange={(event) => setJudgment({ ...judgment, outcome: event.target.value })} className={inputClass} placeholder="Allowed / Dismissed / Remanded" /></Field>
            <Field label="Judgment file"><input type="file" accept=".pdf,.docx,.txt,.html,.htm,.png,.jpg,.jpeg" onChange={(event) => setJudgmentFile(event.target.files?.[0] ?? null)} className={fileInputClass} /></Field>
            <Field label="…or official court URL"><input value={judgment.url} onChange={(event) => setJudgment({ ...judgment, url: event.target.value })} className={inputClass} placeholder="https://…gov.in/…pdf" /></Field>
          </div>
          <div className="flex items-center gap-3 border-t border-slate-100 px-5 py-3">
            <Button variant="primary" onClick={() => void addJudgment()} disabled={busy !== null}>{busy === 'judgment' ? 'Reading…' : 'Add judgment'}</Button>
            <span className="text-[10px] text-slate-400">Only .gov.in / .nic.in addresses can be fetched by URL.</span>
          </div>
        </Card>
        {outcome && <Outcome kind={outcome.kind} message={outcome.message} />}
      </div>
    )
  }

  return (
    <div className="space-y-5" data-law-text-view>
      <ViewHeader eyebrow="Menu 03 · Legal Knowledge Library" title="Official law text" description="The bare text of the GST Acts, loaded from the official publisher (or the bundled official copy when the publisher is unreachable). Every section becomes a provision version with its effective date, and a searchable passage that Ask Netfix and AI research quote." />
      <div className="grid gap-3 sm:grid-cols-3">
        <Metric label="Official texts loaded" value={`${loaded} / ${texts.length}`} />
        <Metric label="Sections with official text" value={sections} tone="success" />
        <Metric label="Other Acts you loaded" value={data?.custom.length ?? 0} />
      </div>
      {outcome && <Outcome kind={outcome.kind} message={outcome.message} />}

      <Card>
        <CardHeader title="Official texts" subtitle="Load tries the publisher first, then the bundled official copy (same text, kept with its source URL and SHA-256)." icon={Library} />
        <div className="flex flex-wrap items-center gap-3 border-b border-slate-100 px-5 py-3">
          <Button variant="primary" onClick={() => void loadAll()} disabled={busy !== null}>{busy === 'all' ? 'Loading… (can take a few minutes)' : 'Load all available texts'}</Button>
          <span className="text-[10px] text-slate-400">Publishers that do not answer can be loaded by uploading their PDF on the row.</span>
        </div>
        <SimpleTable
          head={['Text', 'Effective from', 'Status', 'Load', 'Upload publisher file']}
          rows={texts.map((item) => [
            <span key="t" className="block max-w-[300px]"><span className="font-semibold text-[#173a5b]">{item.title}</span><span className="block text-[10px] text-slate-400">{item.versionLabel} · {item.jurisdictionCode} · {item.publishers.join(', ')}</span>{item.note && <span className="block text-[10px] text-amber-700">{item.note}</span>}</span>,
            formatDate(item.effectiveFrom),
            item.loaded
              ? <span key="s" className="block text-[10px] leading-4"><Pill tone="success">{item.loaded.sections} sections</Pill><span className="block text-slate-500">{METHOD[item.loaded.method] ?? item.loaded.method} · {item.loaded.verification.replaceAll('_', ' ').toLowerCase()}</span></span>
              : <Pill key="s" tone="warning">not loaded</Pill>,
            <span key="l" className="flex flex-wrap gap-1.5">
              <Button onClick={() => void load(item.key, 'auto')} disabled={busy !== null}>{busy === `${item.key}:auto` ? 'Loading…' : item.loaded ? 'Reload' : 'Load'}</Button>
              {item.bundled && <Button onClick={() => void load(item.key, 'online')} disabled={busy !== null} title="Fetch only from the publisher">{busy === `${item.key}:online` ? '…' : 'From publisher'}</Button>}
            </span>,
            <span key="u" className="flex items-center gap-1.5">
              <input type="file" accept=".pdf,.html,.htm,.docx,.txt" onChange={(event) => setUploads({ ...uploads, [item.key]: event.target.files?.[0] ?? null })} className={`${fileInputClass} max-w-[180px]`} />
              <Button onClick={() => void upload(item.key)} disabled={busy !== null || !uploads[item.key]}>{busy === `${item.key}:upload` ? '…' : 'Upload'}</Button>
            </span>,
          ])}
        />
      </Card>

      <Card>
        <CardHeader title="Load another Act or Rules" subtitle="State GST Acts, GST Rules, VAT, Service Tax, Central Excise, Customs — upload the publisher's file or give its official URL." icon={Upload} />
        <div className="grid gap-4 px-5 py-4 md:grid-cols-3">
          <Field label="Title"><input value={custom.title} onChange={(event) => setCustom({ ...custom, title: event.target.value })} className={inputClass} placeholder="Karnataka Goods and Services Tax Act, 2017" /></Field>
          <Field label="Law family">
            <select value={custom.family} onChange={(event) => setCustom({ ...custom, family: event.target.value })} className={inputClass}>
              {(data?.families ?? []).map((item) => <option key={item.family} value={item.family}>{item.label}</option>)}
            </select>
          </Field>
          <Field label="Jurisdiction">
            <select value={custom.jurisdictionCode} onChange={(event) => setCustom({ ...custom, jurisdictionCode: event.target.value })} className={inputClass}>
              {jurisdictions.map((item) => <option key={item.code} value={item.code}>{item.name}</option>)}
            </select>
          </Field>
          <Field label="Version label"><input value={custom.versionLabel} onChange={(event) => setCustom({ ...custom, versionLabel: event.target.value })} className={inputClass} placeholder="As amended up to 01-04-2025" /></Field>
          <Field label="Text in force from"><input type="date" value={custom.effectiveFrom} onChange={(event) => setCustom({ ...custom, effectiveFrom: event.target.value })} className={inputClass} /></Field>
          <Field label="Publisher file"><input type="file" accept=".pdf,.html,.htm,.docx,.txt" onChange={(event) => setCustomFile(event.target.files?.[0] ?? null)} className={fileInputClass} /></Field>
          <Field label="…or official URL"><input value={custom.url} onChange={(event) => setCustom({ ...custom, url: event.target.value })} className={inputClass} placeholder="https://…gov.in/…pdf" /></Field>
        </div>
        <div className="border-t border-slate-100 px-5 py-3"><Button variant="primary" onClick={() => void loadCustom()} disabled={busy !== null}>{busy === 'custom' ? 'Reading…' : 'Load text'}</Button></div>
        {!!data?.custom.length && (
          <SimpleTable head={['Document', 'Version', 'Sections', 'Loaded']} rows={data.custom.map((row) => [String(row.document_code), String(row.version_label), String(row.sections), formatDate(row.created_at)])} />
        )}
      </Card>
      <p className="flex items-center gap-1.5 text-[10px] text-slate-400"><BookOpenText className="size-3" />Machine-parsed sections open a review case; approving it marks the text LEGAL REVIEWED.</p>
    </div>
  )
}
