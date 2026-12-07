import 'server-only'
import { lookup } from 'node:dns/promises'
import { readFile } from 'node:fs/promises'
import { isIP } from 'node:net'
import { join } from 'node:path'
import { gunzipSync } from 'node:zlib'
import { sql, type SQL } from 'drizzle-orm'
import { db } from '@/lib/db/index'
import { extractDocumentText } from '@/lib/documents/extract-text'
import { GstRecordError } from './crud'
import { CUSTOM_FAMILIES, OFFICIAL_TEXTS, isOfficialHost, type OfficialText } from './law-catalogue'
import { cleanPdfLegalText, htmlToLegalText, normaliseForCompare, splitActSections, type ParsedSection } from './law-parse'
import { notify } from '@/lib/notifications'
import { auditEvent, manualUploadSource, openReviewCase, sha256, type WorkflowActor } from './workflows'

/**
 * Loads official statute text into the library (spec §4, §8, §9): one
 * document version per loaded text, the Act split into provisions with a
 * version each (earlier versions are closed, never overwritten), and one
 * published passage per section for search and Ask Netfix. Every load keeps
 * its source URL and SHA-256, and opens a review case so an expert spot-checks
 * the machine-parsed sections.
 */

type Row = Record<string, unknown>
const rows = async (statement: SQL): Promise<Row[]> => (await db.execute(statement)).rows as Row[]
const str = (value: unknown, fallback = '') => (value === null || value === undefined ? fallback : String(value))
const num = (value: unknown) => (Number.isFinite(Number(value)) ? Number(value) : 0)
const isoDate = (value: unknown) => (value ? new Date(String(value)).toISOString().slice(0, 10) : null)

const MAX_FETCH = 30 * 1024 * 1024
const SNAPSHOT_DIR = () => join(process.cwd(), 'data', 'gst-law')

export type LoadMode = 'auto' | 'online' | 'bundled'

export type TextStatus = {
  key: string
  title: string
  documentCode: string
  versionLabel: string
  role: string
  era: string
  jurisdictionCode: string
  effectiveFrom: string
  publishers: string[]
  bundled: boolean
  note: string | null
  loaded: { at: string; method: string; url: string; sections: number; verification: string } | null
}

// ------------------------------------------------------------------ fetching

/** Only https to government hosts that resolve to public addresses. */
async function assertFetchable(url: string) {
  let parsed: URL
  try { parsed = new URL(url) } catch { throw new GstRecordError('Enter a full https:// address.') }
  if (parsed.protocol !== 'https:') throw new GstRecordError('Only https:// addresses can be fetched.')
  if (!isOfficialHost(parsed.hostname)) throw new GstRecordError('Only official government publishers (.gov.in or .nic.in) can be fetched. Upload the file instead.')
  const { address } = await lookup(parsed.hostname).catch(() => ({ address: '' }))
  if (!address) throw new GstRecordError(`${parsed.hostname} could not be found from this server.`, 502)
  const privateRange = isIP(address) === 4
    ? /^(10\.|127\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|192\.168\.|0\.)/.test(address)
    : /^(::1|f[cd]|fe80)/i.test(address)
  if (privateRange) throw new GstRecordError('That address points inside the network and cannot be fetched.', 400)
}

export async function fetchOfficial(url: string, options: { timeoutMs?: number; maxBytes?: number } = {}): Promise<{ bytes: Buffer; contentType: string; finalUrl: string }> {
  const maxBytes = options.maxBytes ?? MAX_FETCH
  let current = url
  let response: Response | null = null
  // Redirects are followed by hand so every hop is checked (government host, public address).
  for (let hop = 0; hop < 5; hop += 1) {
    await assertFetchable(current)
    try {
      response = await fetch(current, { headers: { 'user-agent': 'NetfixAI-LegalLibrary/1.0 (official source monitor)' }, redirect: 'manual', signal: AbortSignal.timeout(options.timeoutMs ?? 90_000) })
    } catch (error) {
      throw new GstRecordError(`The publisher could not be reached (${(error as Error).name === 'TimeoutError' ? 'timed out' : 'network error'}).`, 502)
    }
    const location = response.status >= 300 && response.status < 400 ? response.headers.get('location') : null
    if (!location) break
    current = new URL(location, current).toString()
    if (!isOfficialHost(new URL(current).hostname)) throw new GstRecordError('The publisher redirected outside government domains.', 502)
    response = null
  }
  if (!response) throw new GstRecordError('The publisher redirected too many times.', 502)
  if (!response.ok) throw new GstRecordError(`The publisher answered HTTP ${response.status}.`, 502)
  const length = Number(response.headers.get('content-length') ?? 0)
  if (length > maxBytes) throw new GstRecordError(`The document is larger than ${Math.round(maxBytes / 1048576)} MB.`, 413)
  const bytes = Buffer.from(await response.arrayBuffer())
  if (bytes.length > maxBytes) throw new GstRecordError(`The document is larger than ${Math.round(maxBytes / 1048576)} MB.`, 413)
  return { bytes, contentType: response.headers.get('content-type') ?? '', finalUrl: current }
}

/** Plain legal text of a downloaded or uploaded file. */
export async function legalTextOf(fileName: string, bytes: Buffer, contentType = ''): Promise<{ text: string; format: 'pdf' | 'html' | 'text'; ocr: boolean }> {
  const isPdf = bytes.subarray(0, 5).toString('latin1') === '%PDF-'
  if (isPdf) {
    const read = await extractDocumentText(fileName.toLowerCase().endsWith('.pdf') ? fileName : `${fileName}.pdf`, bytes)
    return { text: cleanPdfLegalText(read.text), format: 'pdf', ocr: read.ocr }
  }
  const head = bytes.subarray(0, 2000).toString('utf8')
  if (/html/i.test(contentType) || /<html|<!doctype html|<body/i.test(head) || /\.html?$/i.test(fileName)) return { text: htmlToLegalText(bytes.toString('utf8')), format: 'html', ocr: false }
  if (/\.docx$/i.test(fileName)) {
    const read = await extractDocumentText(fileName, bytes)
    return { text: read.text, format: 'text', ocr: false }
  }
  return { text: bytes.toString('utf8').replace(/\r/g, ''), format: 'text', ocr: false }
}

async function snapshotText(file: string): Promise<{ text: string; manifest: Record<string, unknown> | null }> {
  const raw = await readFile(join(SNAPSHOT_DIR(), file))
  const manifest = JSON.parse(await readFile(join(SNAPSHOT_DIR(), 'manifest.json'), 'utf8').catch(() => '{}')) as Record<string, Record<string, unknown>>
  const entry = Object.values(manifest).find((item) => item.file === file) ?? null
  return { text: gunzipSync(raw).toString('utf8'), manifest: entry }
}

// ------------------------------------------------------------------- status

export async function officialTextStatus(ownerUserId: string): Promise<{ texts: TextStatus[]; custom: Row[]; families: typeof CUSTOM_FAMILIES }> {
  const loaded = await rows(sql`
    select d.document_code, v.version_label, v.created_at, v.verification_status, s.retrieval_method, s.external_url,
           (select count(distinct c.metadata->>'section')::int from gst.rag_chunks c join gst.rag_documents r on r.id = c.rag_document_id
            where r.legal_document_id = d.id and r.document_class = 'STATUTE_TEXT' and r.citation = v.version_label) as sections
    from gst.legal_document_versions v
    join gst.legal_documents d on d.id = v.document_id
    left join gst.source_documents s on s.id = v.source_document_id
    where v.owner_user_id = ${ownerUserId} and s.retrieval_method in ('OFFICIAL_FETCH', 'BUNDLED_SNAPSHOT', 'OFFICIAL_UPLOAD')`)
  const texts = OFFICIAL_TEXTS.map((entry) => {
    const hit = loaded.find((row) => str(row.document_code) === entry.documentCode && str(row.version_label) === entry.versionLabel)
    return {
      key: entry.key, title: entry.title, documentCode: entry.documentCode, versionLabel: entry.versionLabel, role: entry.role, era: entry.era,
      jurisdictionCode: entry.jurisdictionCode, effectiveFrom: entry.effectiveFrom, publishers: [...new Set(entry.sources.map((s) => s.publisher))],
      bundled: Boolean(entry.bundled), note: entry.note ?? null,
      loaded: hit ? { at: str(hit.created_at), method: str(hit.retrieval_method), url: str(hit.external_url), sections: num(hit.sections), verification: str(hit.verification_status) } : null,
    }
  })
  const catalogueLabels = new Set(OFFICIAL_TEXTS.map((entry) => `${entry.documentCode}|${entry.versionLabel}`))
  const custom = loaded.filter((row) => !catalogueLabels.has(`${str(row.document_code)}|${str(row.version_label)}`))
  return { texts, custom, families: CUSTOM_FAMILIES }
}

// -------------------------------------------------------------------- loading

type LoadTarget = Omit<OfficialText, 'key' | 'sources' | 'bundled'> & { key: string | null }

export type LoadResult = {
  documentCode: string
  versionLabel: string
  method: string
  url: string
  sections: number
  provisionsCreated: number
  versionsCreated: number
  textsFilled: number
  unchanged: number
  passages: number
  reviewCaseId: string | null
  alreadyLoaded: boolean
}

/** Load a catalogue entry: from the publisher, else (mode auto) from the bundled snapshot. */
export async function loadOfficialText(actor: WorkflowActor, key: string, mode: LoadMode = 'auto'): Promise<LoadResult> {
  const entry = OFFICIAL_TEXTS.find((item) => item.key === key)
  if (!entry) throw new GstRecordError('Unknown official text', 404)
  const failures: string[] = []
  if (mode !== 'bundled') {
    for (const source of entry.sources) {
      try {
        const { bytes, contentType } = await fetchOfficial(source.url)
        const read = await legalTextOf(source.url.split('/').pop() ?? 'document', bytes, contentType)
        return await storeText(actor, { ...entry }, { text: read.text, method: 'OFFICIAL_FETCH', url: source.url, publisher: source.publisher, sourceHash: sha256(bytes), ocr: read.ocr })
      } catch (error) {
        failures.push(`${new URL(source.url).hostname}: ${(error as Error).message}`)
      }
    }
    if (mode === 'online' || !entry.bundled) throw new GstRecordError(`The official text could not be fetched — ${failures.join('; ')}. Upload the publisher's PDF instead.`, 502)
  }
  if (!entry.bundled) throw new GstRecordError('No bundled copy exists for this text. Load it from the publisher or upload it.', 400)
  const snapshot = await snapshotText(entry.bundled)
  const manifest = snapshot.manifest ?? {}
  return storeText(actor, { ...entry }, {
    text: snapshot.text, method: 'BUNDLED_SNAPSHOT', url: str(manifest.url, entry.sources[0]!.url), publisher: str(manifest.publisher, entry.sources[0]!.publisher),
    sourceHash: str(manifest.sourceSha256) || sha256(snapshot.text), ocr: false,
    note: failures.length ? `Publisher not reachable (${failures.join('; ')}); bundled copy downloaded ${str(manifest.builtAt)} used.` : `Bundled copy downloaded ${str(manifest.builtAt)} from the publisher.`,
  })
}

/** Load any Act by official URL or upload (state Acts, rules, service tax, VAT …). */
export async function loadCustomText(actor: WorkflowActor, input: {
  title: string; referencePrefix?: string; statutoryFamily: string; jurisdictionCode: string; versionLabel: string; effectiveFrom: string;
  url?: string | null; upload?: { name: string; bytes: Buffer } | null
}): Promise<LoadResult> {
  const family = CUSTOM_FAMILIES.find((item) => item.family === input.statutoryFamily)
  if (!family) throw new GstRecordError('Choose the kind of law.')
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.effectiveFrom)) throw new GstRecordError('Give the date the text applies from (YYYY-MM-DD).')
  const title = input.title.trim()
  if (title.length < 5) throw new GstRecordError('Give the full title of the Act or Rules.')
  const [jurisdiction] = await rows(sql`select jurisdiction_code from gst.jurisdictions where owner_user_id = ${actor.userId} and jurisdiction_code = ${input.jurisdictionCode} limit 1`)
  if (!jurisdiction) throw new GstRecordError('Unknown jurisdiction')
  const code = `LAW-${title.toUpperCase().replace(/[^A-Z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60)}`
  const target: LoadTarget = {
    key: null, documentCode: code, title, referencePrefix: input.referencePrefix?.trim() || title.replace(/^The\s+/i, ''),
    documentKind: /rules/i.test(title) ? 'RULES' : 'ACT', statutoryFamily: family.family, jurisdictionCode: input.jurisdictionCode,
    authorityLevel: family.family === 'CGST_RULES' ? 3 : input.jurisdictionCode === 'IN-CENTRAL' ? 2 : 3,
    legalEffect: family.era === 'PRE_GST' ? 'BINDING_FOR_PRE_GST_PERIODS' : 'BINDING', era: family.era, role: 'CONSOLIDATED',
    versionLabel: input.versionLabel.trim() || `Loaded ${new Date().toISOString().slice(0, 10)}`, effectiveFrom: input.effectiveFrom,
  }
  if (input.url) {
    const { bytes, contentType } = await fetchOfficial(input.url)
    const read = await legalTextOf(input.url.split('/').pop() ?? 'document', bytes, contentType)
    return storeText(actor, target, { text: read.text, method: 'OFFICIAL_FETCH', url: input.url, publisher: new URL(input.url).hostname, sourceHash: sha256(bytes), ocr: read.ocr })
  }
  if (!input.upload) throw new GstRecordError('Give the official URL or upload the file.')
  if (input.upload.bytes.length > MAX_FETCH) throw new GstRecordError('The file is larger than 30 MB.')
  const read = await legalTextOf(input.upload.name, input.upload.bytes)
  return storeText(actor, target, { text: read.text, method: 'OFFICIAL_UPLOAD', url: `upload://${input.upload.name}`, publisher: `Uploaded by ${actor.userName}`, sourceHash: sha256(input.upload.bytes), ocr: read.ocr })
}

/** Upload or fetch the official text for a catalogue entry (when the server cannot reach the publisher). */
export async function loadCatalogueUpload(actor: WorkflowActor, key: string, upload: { name: string; bytes: Buffer }): Promise<LoadResult> {
  const entry = OFFICIAL_TEXTS.find((item) => item.key === key)
  if (!entry) throw new GstRecordError('Unknown official text', 404)
  const read = await legalTextOf(upload.name, upload.bytes)
  return storeText(actor, { ...entry }, { text: read.text, method: 'OFFICIAL_UPLOAD', url: `upload://${upload.name}`, publisher: `Uploaded by ${actor.userName}`, sourceHash: sha256(upload.bytes), ocr: read.ocr })
}

function splitPassages(section: ParsedSection, prefix: string): { heading: string; content: string }[] {
  const label = section.kind === 'SCHEDULE' ? section.number : `Section ${section.number}`
  const heading = `${prefix} — ${label}${section.heading && section.heading !== section.number ? ` — ${section.heading}` : ''}`
  const body = section.text
  const out: { heading: string; content: string }[] = []
  let buffer = ''
  for (const paragraph of body.split('\n')) {
    if (buffer && buffer.length + paragraph.length > 1800) { out.push({ heading, content: `${heading}\n${buffer.trim()}` }); buffer = '' }
    buffer += `${paragraph}\n`
  }
  if (buffer.trim() || !out.length) out.push({ heading, content: `${heading}\n${buffer.trim()}` })
  return out
}

async function storeText(actor: WorkflowActor, target: LoadTarget | (OfficialText & { key: string }), input: {
  text: string; method: 'OFFICIAL_FETCH' | 'BUNDLED_SNAPSHOT' | 'OFFICIAL_UPLOAD'; url: string; publisher: string; sourceHash: string; ocr: boolean; note?: string
}): Promise<LoadResult> {
  const sections = target.documentKind === 'CONSTITUTION' ? splitActSections(input.text).map((s) => ({ ...s, kind: 'ARTICLE' as const })) : splitActSections(input.text)
  if (sections.length < 3) throw new GstRecordError(`Only ${sections.length} section(s) could be read from this text. Check that it is the full Act (not a scanned image without OCR text).`, 422)
  const textHash = sha256(input.text)

  // Document (created for texts that are not yet in the library).
  let [document] = await rows(sql`select id, effective_from from gst.legal_documents where owner_user_id = ${actor.userId} and document_code = ${target.documentCode} limit 1`)
  if (!document) {
    ;[document] = await rows(sql`
      insert into gst.legal_documents (owner_user_id, document_code, title, document_kind, jurisdiction_code, statutory_family, authority_level, legal_effect,
        original_date, effective_from, is_current, publication_status, verification_status, summary)
      values (${actor.userId}, ${target.documentCode}, ${target.title}, ${target.documentKind}, ${target.jurisdictionCode}, ${target.statutoryFamily}, ${target.authorityLevel}, ${target.legalEffect},
        ${target.role === 'ENACTED' ? target.effectiveFrom : null}, ${target.effectiveFrom}, true, 'PUBLISHED', 'SOURCE_VERIFIED',
        ${`${target.era === 'PRE_GST' ? 'Pre-GST law kept for transition and legacy periods. ' : ''}Official text loaded from ${input.publisher}.`})
      on conflict (owner_user_id, document_code) do update set updated_at = now()
      returning id, effective_from`)
  }
  const documentId = str(document!.id)

  // Same text already loaded for this version label: nothing to do.
  const [same] = await rows(sql`select v.id from gst.legal_document_versions v where v.document_id = ${documentId} and v.content_hash = ${textHash} limit 1`)
  if (same) {
    return { documentCode: target.documentCode, versionLabel: target.versionLabel, method: input.method, url: input.url, sections: sections.length, provisionsCreated: 0, versionsCreated: 0, textsFilled: 0, unchanged: sections.length, passages: 0, reviewCaseId: null, alreadyLoaded: true }
  }

  const official = input.method !== 'OFFICIAL_UPLOAD'
  const [source] = await rows(sql`
    insert into gst.source_documents (owner_user_id, source_id, jurisdiction_code, external_url, document_hash, content_hash, retrieval_method, raw_text, verification_status, notes)
    values (${actor.userId}, ${await sourceIdFor(actor.userId, input.url)}, ${target.jurisdictionCode}, ${input.url}, ${input.sourceHash}, ${textHash}, ${input.method},
            ${input.text.slice(0, 2_000_000)}, ${official ? 'SOURCE_VERIFIED' : 'UNVERIFIED'},
            ${[`${input.publisher}`, input.note, input.ocr ? 'read with OCR' : null].filter(Boolean).join(' · ')})
    returning id`)
  const sourceId = str(source!.id)

  // Document version: replaces an earlier load with the same label, else a new version.
  const [existingLabel] = await rows(sql`select id, version_number from gst.legal_document_versions where document_id = ${documentId} and version_label = ${target.versionLabel} limit 1`)
  let versionId: string
  if (existingLabel) {
    versionId = str(existingLabel.id)
    await db.execute(sql`update gst.legal_document_versions set source_document_id = ${sourceId}, content_hash = ${textHash}, full_text = ${input.text}, effective_from = ${target.effectiveFrom},
                         verification_status = ${official ? 'SOURCE_VERIFIED' : 'UNVERIFIED'}, publication_status = 'PUBLISHED', change_summary = ${`Reloaded from ${input.publisher}`}, updated_at = now()
                         where id = ${versionId}`)
  } else {
    const [last] = await rows(sql`select coalesce(max(version_number), 0)::int as v from gst.legal_document_versions where document_id = ${documentId}`)
    const [created] = await rows(sql`
      insert into gst.legal_document_versions (owner_user_id, document_id, version_number, version_label, effective_from, source_document_id, content_hash, full_text, change_summary, verification_status, publication_status, approved_at)
      values (${actor.userId}, ${documentId}, ${num(last?.v) + 1}, ${target.versionLabel}, ${target.effectiveFrom}, ${sourceId}, ${textHash}, ${input.text},
              ${`${target.role === 'ENACTED' ? 'Text as enacted' : 'Consolidated text'} from ${input.publisher}`}, ${official ? 'SOURCE_VERIFIED' : 'UNVERIFIED'}, 'PUBLISHED', now())
      returning id`)
    versionId = str(created!.id)
  }
  await rechainDocumentVersions(documentId)

  // Provisions and their versions.
  let provisionsCreated = 0
  let versionsCreated = 0
  let textsFilled = 0
  let unchanged = 0
  for (const section of sections) {
    const label = section.kind === 'SCHEDULE' ? section.number : `Section ${section.number}`
    const reference = `${target.referencePrefix} — ${label}`
    let [provision] = await rows(sql`select id, heading from gst.legal_provisions where owner_user_id = ${actor.userId} and provision_reference = ${reference} and jurisdiction_code = ${target.jurisdictionCode} limit 1`)
    if (!provision) {
      ;[provision] = await rows(sql`
        insert into gst.legal_provisions (owner_user_id, provision_reference, provision_type, document_id, jurisdiction_code, heading, chapter, ordinal, source_text_status, provenance)
        values (${actor.userId}, ${reference}, ${section.kind}, ${documentId}, ${target.jurisdictionCode}, ${section.heading || null}, ${section.chapter}, ${section.ordinal}, 'OFFICIAL_TEXT', 'OFFICIAL_SOURCE')
        on conflict (owner_user_id, provision_reference, jurisdiction_code) do update set updated_at = now()
        returning id, heading`)
      provisionsCreated += 1
    } else {
      await db.execute(sql`update gst.legal_provisions set heading = coalesce(heading, ${section.heading || null}), chapter = coalesce(chapter, ${section.chapter}), ordinal = coalesce(ordinal, ${section.ordinal}),
                           source_text_status = 'OFFICIAL_TEXT', updated_at = now() where id = ${str(provision.id)}`)
    }
    const provisionId = str(provision!.id)
    const operative = section.text.trim()
    const hash = sha256(normaliseForCompare(operative))
    const versions = await rows(sql`select id, version_number, effective_from, operative_text, content_hash, source_document_version_id from gst.provision_versions where provision_id = ${provisionId} order by effective_from`)

    // This load already wrote this provision (a reload under the same label): refresh it.
    const mine = versions.find((v) => str(v.source_document_version_id) === versionId)
    if (mine) {
      await db.execute(sql`update gst.provision_versions set operative_text = ${operative}, content_hash = ${hash}, effective_from = ${target.effectiveFrom}, updated_at = now() where id = ${str(mine.id)}`)
      unchanged += 1
      continue
    }
    // The register's commencement version without text: this text fills it.
    const empty = versions.find((v) => !str(v.operative_text) && (target.role === 'ENACTED' || versions.length === 1))
    if (empty && (target.role === 'ENACTED' || !versions.some((v) => str(v.operative_text)))) {
      await db.execute(sql`update gst.provision_versions set operative_text = ${operative}, content_hash = ${hash}, source_document_version_id = ${versionId},
                           verification_status = ${official ? 'SOURCE_VERIFIED' : 'UNVERIFIED'}, change_summary = coalesce(change_summary, '') || ${` Text from ${input.publisher}.`}, updated_at = now()
                           where id = ${str(empty.id)}`)
      textsFilled += 1
      await rechainProvisionVersions(provisionId)
      continue
    }
    // Same wording as the version in force just before this one: nothing changed.
    const before = [...versions].reverse().find((v) => str(v.operative_text) && (isoDate(v.effective_from) ?? '') <= target.effectiveFrom)
    if (before && str(before.content_hash) === hash) { unchanged += 1; continue }
    const next = Math.max(0, ...versions.map((v) => num(v.version_number))) + 1
    await db.execute(sql`
      insert into gst.provision_versions (owner_user_id, provision_id, version_number, effective_from, operative_text, source_document_version_id, content_hash, change_type, change_summary, verification_status)
      values (${actor.userId}, ${provisionId}, ${next}, ${target.effectiveFrom}, ${operative}, ${versionId}, ${hash},
              ${target.role === 'ENACTED' ? (versions.length ? 'COMMENCEMENT' : 'COMMENCEMENT') : versions.length ? 'CONSOLIDATED_TEXT' : 'INSERTION_OR_FIRST_TEXT'},
              ${target.role === 'ENACTED' ? `Text as enacted, from ${input.publisher}.` : `${target.versionLabel}. The wording differs from the earlier version; amendment dates are in the footnotes of the source.`},
              ${official ? 'SOURCE_VERIFIED' : 'UNVERIFIED'})`)
    versionsCreated += 1
    await rechainProvisionVersions(provisionId)
  }

  // Published passages (one RAG document per loaded version, a passage per section).
  await db.execute(sql`delete from gst.rag_documents where owner_user_id = ${actor.userId} and legal_document_id = ${documentId} and document_class = 'STATUTE_TEXT' and citation = ${target.versionLabel}`)
  const [rag] = await rows(sql`
    insert into gst.rag_documents (owner_user_id, document_class, jurisdiction_code, legal_document_id, title, citation, authority_level, legal_effect, publication_status, verification_status, as_of_date, chunk_count, embedding_status)
    values (${actor.userId}, 'STATUTE_TEXT', ${target.jurisdictionCode}, ${documentId}, ${target.title}, ${target.versionLabel}, ${target.authorityLevel}, ${target.legalEffect},
            'PUBLISHED', ${official ? 'SOURCE_VERIFIED' : 'UNVERIFIED'}, ${target.effectiveFrom}, 0, 'PENDING')
    returning id`)
  const ragId = str(rag!.id)
  let ordinal = 0
  for (const section of sections) {
    for (const passage of splitPassages(section, target.referencePrefix)) {
      ordinal += 1
      await db.execute(sql`insert into gst.rag_chunks (owner_user_id, rag_document_id, ordinal, heading, content, token_count, content_hash, metadata)
                           values (${actor.userId}, ${ragId}, ${ordinal}, ${passage.heading.slice(0, 300)}, ${passage.content}, ${Math.ceil(passage.content.length / 4)}, ${sha256(passage.content)},
                                   ${JSON.stringify({ versionId, section: section.number, effectiveFrom: target.effectiveFrom, source: input.url })}::jsonb)`)
    }
  }
  await db.execute(sql`update gst.rag_documents set chunk_count = ${ordinal} where id = ${ragId}`)
  await db.execute(sql`update gst.legal_documents set source_document_id = coalesce(source_document_id, ${sourceId}), publication_status = 'PUBLISHED', updated_at = now() where id = ${documentId}`)

  const reviewCaseId = await openReviewCase(actor, {
    reviewType: 'LEGAL_VERSION',
    title: `Spot-check official text: ${target.title} — ${target.versionLabel} (${sections.length} sections parsed)`,
    subjectTable: 'gst.legal_document_versions',
    subjectId: versionId,
    jurisdictionCode: target.jurisdictionCode,
    priority: 'MEDIUM',
  })
  await notify({ ownerUserId: actor.userId, surface: 'GST notices & filings', severity: 'INFO', category: 'LAW_TEXT_LOADED',
    title: `Official text loaded: ${target.title} — ${target.versionLabel}`.slice(0, 300),
    body: `${sections.length} sections from ${input.publisher} (${input.method.replaceAll('_', ' ').toLowerCase()}), in force from ${target.effectiveFrom}: ${textsFilled} provisions got text, ${versionsCreated} new versions. Search, research and Ask Netfix now quote it. Status: SOURCE VERIFIED, expert spot-check pending.`,
    link: 'Legal Knowledge Library|Official law text', sourceRef: `gst.legal_document_versions:${versionId}:${textHash.slice(0, 12)}`, detail: { documentCode: target.documentCode } })
  await auditEvent(actor, 'load_official_text', 'legal_document_version', versionId, { documentCode: target.documentCode, versionLabel: target.versionLabel, method: input.method, url: input.url, sections: sections.length, textHash }, null, target.jurisdictionCode)
  return { documentCode: target.documentCode, versionLabel: target.versionLabel, method: input.method, url: input.url, sections: sections.length, provisionsCreated, versionsCreated, textsFilled, unchanged, passages: ordinal, reviewCaseId, alreadyLoaded: false }
}

async function sourceIdFor(ownerUserId: string, url: string): Promise<string> {
  if (/^https:/.test(url)) {
    const host = new URL(url).hostname
    const [source] = await rows(sql`select id from gst.legal_sources where owner_user_id = ${ownerUserId} and (base_url ilike ${`%${host}%`} or coalesce(listing_url, '') ilike ${`%${host}%`})
                                    order by (base_url ilike ${`%${host}%`}) desc limit 1`)
    if (source) return str(source.id)
  }
  return manualUploadSource(ownerUserId)
}

/** effective_to of each version = effective_from of the next one; current version = latest in force today. */
async function rechainDocumentVersions(documentId: string) {
  await db.execute(sql`
    with ordered as (select id, lead(effective_from) over (order by effective_from, version_number) as next_from from gst.legal_document_versions where document_id = ${documentId})
    update gst.legal_document_versions v set effective_to = o.next_from from ordered o where v.id = o.id and v.effective_to is distinct from o.next_from`)
  await db.execute(sql`
    update gst.legal_documents d set current_version_id = (
      select id from gst.legal_document_versions where document_id = ${documentId} and effective_from <= current_date order by effective_from desc, version_number desc limit 1)
    where d.id = ${documentId}`)
}

async function rechainProvisionVersions(provisionId: string) {
  await db.execute(sql`
    with ordered as (select id, lead(effective_from) over (order by effective_from, version_number) as next_from from gst.provision_versions where provision_id = ${provisionId})
    update gst.provision_versions v set effective_to = o.next_from from ordered o where v.id = o.id and v.effective_to is distinct from o.next_from`)
  await db.execute(sql`
    update gst.legal_provisions p set current_version_id = (
      select id from gst.provision_versions where provision_id = ${provisionId} and effective_from <= current_date order by effective_from desc, version_number desc limit 1)
    where p.id = ${provisionId}`)
}

/** Load every bundled text the organisation does not yet have (used for new organisations and "Load all"). */
export async function loadAllBundled(actor: WorkflowActor, mode: LoadMode = 'auto'): Promise<{ key: string; ok: boolean; message: string }[]> {
  const status = await officialTextStatus(actor.userId)
  const out: { key: string; ok: boolean; message: string }[] = []
  // Enacted texts first, so consolidated texts become later versions.
  const order = [...OFFICIAL_TEXTS].sort((a, b) => (a.role === b.role ? a.effectiveFrom.localeCompare(b.effectiveFrom) : a.role === 'ENACTED' ? -1 : 1))
  for (const entry of order) {
    if (status.texts.find((item) => item.key === entry.key)?.loaded) continue
    if (mode === 'bundled' && !entry.bundled) continue
    try {
      const result = await loadOfficialText(actor, entry.key, entry.bundled ? mode : 'online')
      out.push({ key: entry.key, ok: true, message: `${result.sections} sections (${result.method === 'BUNDLED_SNAPSHOT' ? 'bundled copy' : 'from publisher'})` })
    } catch (error) {
      out.push({ key: entry.key, ok: false, message: (error as Error).message })
    }
  }
  return out
}

// ---------------------------------------------------------------- judgments

const PRECEDENT_BY_COURT: Record<string, string> = {
  SUPREME_COURT: 'BINDING_NATIONWIDE', HIGH_COURT: 'BINDING_IN_JURISDICTION', GST_APPELLATE_TRIBUNAL: 'BINDING_IN_JURISDICTION',
}

/**
 * A judgment or order (upload, or an official court URL). It is stored UNVERIFIED with its full
 * text; its passages are searchable only after an expert approves the review case (spec §11).
 */
export async function uploadJudgment(actor: WorkflowActor, input: {
  caseName: string; court: string; citation: string; judgmentDate?: string | null; jurisdictionCode?: string | null
  provisions?: string | null; outcome?: string | null; url?: string | null; upload?: { name: string; bytes: Buffer } | null
}) {
  const caseName = input.caseName.trim()
  const citation = input.citation.trim()
  if (caseName.length < 3) throw new GstRecordError('Enter the case name (parties).')
  if (citation.length < 3) throw new GstRecordError('Enter the citation or case number.')
  if (!/^[A-Z_]+$/.test(input.court)) throw new GstRecordError('Choose the court or forum.')
  if (input.judgmentDate && !/^\d{4}-\d{2}-\d{2}$/.test(input.judgmentDate)) throw new GstRecordError('The judgment date must be a date.')
  let bytes: Buffer
  let name: string
  let contentType = ''
  let url = ''
  if (input.upload) { bytes = input.upload.bytes; name = input.upload.name }
  else if (input.url) { const fetched = await fetchOfficial(input.url); bytes = fetched.bytes; contentType = fetched.contentType; url = input.url; name = new URL(input.url).pathname.split('/').pop() || 'judgment' }
  else throw new GstRecordError('Upload the judgment or give its official court URL.')
  const read = await legalTextOf(name, bytes, contentType)
  const text = read.text.trim()
  if (text.length < 200) throw new GstRecordError('No readable text was found in this judgment.')
  const textHash = sha256(normaliseForCompare(text))
  const [dupe] = await rows(sql`select id from gst.case_law where owner_user_id = ${actor.userId} and (citation = ${citation} or source_document_id in (select id from gst.source_documents where owner_user_id = ${actor.userId} and content_hash = ${textHash})) limit 1`)
  if (dupe) throw new GstRecordError('This judgment is already in the library (same citation or same text).', 409)

  const [source] = await rows(sql`
    insert into gst.source_documents (owner_user_id, source_id, jurisdiction_code, external_url, document_hash, content_hash, retrieval_method, raw_text, verification_status, notes)
    values (${actor.userId}, ${await sourceIdFor(actor.userId, url)}, ${input.jurisdictionCode || 'IN-CENTRAL'}, ${url || null}, ${sha256(bytes)}, ${textHash}, ${url ? 'OFFICIAL_FETCH' : 'OFFICIAL_UPLOAD'},
            ${text.slice(0, 2_000_000)}, 'UNVERIFIED', ${read.ocr ? 'Judgment read with OCR' : 'Judgment'})
    returning id`)
  const headnote = text.replace(/\s+/g, ' ').slice(0, 1500)
  const [judgment] = await rows(sql`
    insert into gst.case_law (owner_user_id, citation, case_name, court, judgment_date, jurisdiction_code, statutory_family, provisions_considered, headnote, outcome,
                              precedential_value, treatment, source_document_id, verification_status)
    values (${actor.userId}, ${citation}, ${caseName}, ${input.court}, ${input.judgmentDate || null}, ${input.jurisdictionCode || 'IN-CENTRAL'}, 'CGST_ACT',
            ${input.provisions || null}, ${headnote}, ${input.outcome || null}, ${PRECEDENT_BY_COURT[input.court] ?? 'PERSUASIVE'}, 'PENDING', ${str(source!.id)}, 'UNVERIFIED')
    returning id`)
  const caseLawId = str(judgment!.id)

  // Passages wait for review (REVIEW_PENDING) — published when the review case is approved.
  const [rag] = await rows(sql`
    insert into gst.rag_documents (owner_user_id, document_class, jurisdiction_code, case_law_id, title, citation, authority_level, legal_effect, publication_status, verification_status, as_of_date, chunk_count, embedding_status)
    values (${actor.userId}, 'JUDGMENT', ${input.jurisdictionCode || 'IN-CENTRAL'}, ${caseLawId}, ${`${caseName} (${input.court.replaceAll('_', ' ').toLowerCase()})`}, ${citation}, 5,
            ${PRECEDENT_BY_COURT[input.court] ?? 'PERSUASIVE'}, 'REVIEW_PENDING', 'UNVERIFIED', ${input.judgmentDate || null}, 0, 'PENDING')
    returning id`)
  const paragraphs = text.split(/\n+/).map((line) => line.trim()).filter(Boolean)
  let chunk = ''
  let ordinal = 0
  const flush = async () => {
    if (!chunk.trim()) return
    ordinal += 1
    await db.execute(sql`insert into gst.rag_chunks (owner_user_id, rag_document_id, ordinal, heading, content, token_count, content_hash, metadata)
                         values (${actor.userId}, ${str(rag!.id)}, ${ordinal}, ${`${citation} — part ${ordinal}`}, ${chunk}, ${Math.ceil(chunk.length / 4)}, ${sha256(chunk)}, ${JSON.stringify({ caseLawId })}::jsonb)`)
    chunk = ''
  }
  for (const paragraph of paragraphs) {
    if (chunk.length + paragraph.length > 1800) await flush()
    chunk += `${chunk ? '\n' : ''}${paragraph}`
  }
  await flush()
  await db.execute(sql`update gst.rag_documents set chunk_count = ${ordinal} where id = ${str(rag!.id)}`)
  const reviewCaseId = await openReviewCase(actor, {
    reviewType: 'JUDGMENT_VERIFICATION', title: `Verify judgment: ${caseName} — ${citation}`, subjectTable: 'gst.case_law', subjectId: caseLawId,
    jurisdictionCode: input.jurisdictionCode || 'IN-CENTRAL', priority: input.court === 'SUPREME_COURT' ? 'HIGH' : 'MEDIUM',
  })
  await auditEvent(actor, 'upload_judgment', 'case_law', caseLawId, { citation, court: input.court, url: url || null, textHash, passages: ordinal }, null, input.jurisdictionCode || 'IN-CENTRAL')
  return { caseLawId, reviewCaseId, passages: ordinal, ocr: read.ocr }
}
