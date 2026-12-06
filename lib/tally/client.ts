import { XMLParser } from 'fast-xml-parser'

/**
 * Tally XML-over-HTTP client that works with TallyPrime (all releases) and
 * Tally.ERP 9 (Release 6.x) without configuration.
 *
 * - Edition: Tally answers a plain GET on its port with
 *   "<RESPONSE>TallyPrime Server is Running</RESPONSE>" (or "Tally.ERP 9 ...").
 * - Requests: the TDL "Collection" export (VERSION 1, TALLYREQUEST Export,
 *   TYPE Collection) works on TallyPrime and ERP 9 6.x. Older ERP 9 builds
 *   only answer the legacy "Export Data" envelope, so detection falls back to
 *   it and remembers which style answered.
 * - Field names that differ between releases (GST number, ledger entry lists)
 *   are read from every known variant.
 */

export type TallyTarget = { host: string; port: number; company?: string; style?: RequestStyle | null }
export type RequestStyle = 'collection' | 'legacy'
export type TallyProduct = 'TallyPrime' | 'Tally.ERP 9' | 'Tally'

export class TallyError extends Error {}

const parser = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: '@', parseTagValue: false, trimValues: true, isArray: (name) => ['LEDGER', 'VOUCHER', 'COMPANY', 'ALLLEDGERENTRIES.LIST', 'LEDGERENTRIES.LIST'].includes(name) })

const HOST = /^[A-Za-z0-9.-]{1,253}$/

function baseUrl(target: TallyTarget) {
  if (!HOST.test(target.host)) throw new TallyError('Host must be a computer name or IP address (no http:// or path).')
  if (!Number.isInteger(target.port) || target.port < 1 || target.port > 65535) throw new TallyError('Port must be 1-65535 (Tally default: 9000).')
  return `http://${target.host}:${target.port}`
}

function decode(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer)
  // Tally.ERP 9 can answer in UTF-16 LE (with or without a BOM).
  if ((bytes[0] === 0xff && bytes[1] === 0xfe) || (bytes.length > 3 && bytes[1] === 0 && bytes[3] === 0)) return new TextDecoder('utf-16le').decode(bytes).replace(/^﻿/, '')
  return new TextDecoder('utf-8').decode(bytes).replace(/^﻿/, '')
}

async function http(target: TallyTarget, body?: string, timeoutMs = 20_000): Promise<string> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const response = await fetch(baseUrl(target), {
      method: body ? 'POST' : 'GET',
      headers: body ? { 'Content-Type': 'text/xml; charset=utf-8' } : undefined,
      body,
      signal: controller.signal,
    })
    if (!response.ok) throw new TallyError(`Tally answered HTTP ${response.status}.`)
    return decode(await response.arrayBuffer())
  } catch (error) {
    if (error instanceof TallyError) throw error
    if ((error as Error).name === 'AbortError') throw new TallyError(`No answer from Tally at ${target.host}:${target.port} within ${timeoutMs / 1000} s.`)
    throw new TallyError(`Cannot reach Tally at ${target.host}:${target.port}. Is Tally open with "Enable ODBC / Tally as server" on this port? (${(error as Error).message})`)
  }
}

export function escapeXml(value: string) {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;')
}

function staticVariables(target: TallyTarget, extra: Record<string, string> = {}) {
  const vars: Record<string, string> = { SVEXPORTFORMAT: '$$SysName:XML', ...extra }
  if (target.company) vars.SVCURRENTCOMPANY = target.company
  return Object.entries(vars).map(([key, value]) => `<${key}>${escapeXml(value)}</${key}>`).join('')
}

/** TDL collection export (TallyPrime, ERP 9 6.x). */
export function collectionRequest(target: TallyTarget, collection: { id: string; type: string; fetch: string[]; filters?: string[]; childOf?: string }, extra: Record<string, string> = {}) {
  const filterNames = (collection.filters ?? []).map((_f, i) => `${collection.id.replace(/\W/g, '')}F${i}`)
  return `<ENVELOPE><HEADER><VERSION>1</VERSION><TALLYREQUEST>Export</TALLYREQUEST><TYPE>Collection</TYPE><ID>${escapeXml(collection.id)}</ID></HEADER>`
    + `<BODY><DESC><STATICVARIABLES>${staticVariables(target, extra)}</STATICVARIABLES><TDL><TDLMESSAGE>`
    + `<COLLECTION NAME="${escapeXml(collection.id)}" ISMODIFY="No"><TYPE>${escapeXml(collection.type)}</TYPE>`
    + (collection.childOf ? `<CHILDOF>${escapeXml(collection.childOf)}</CHILDOF>` : '')
    + `<FETCH>${collection.fetch.join(', ')}</FETCH>`
    + (filterNames.length ? `<FILTERS>${filterNames.join(', ')}</FILTERS>` : '')
    + `</COLLECTION>`
    + (collection.filters ?? []).map((formula, i) => `<SYSTEM TYPE="Formulae" NAME="${filterNames[i]}">${escapeXml(formula)}</SYSTEM>`).join('')
    + `</TDLMESSAGE></TDL></DESC></BODY></ENVELOPE>`
}

/** Legacy report export ("Export Data"), understood by every Tally.ERP 9 release. */
export function legacyRequest(target: TallyTarget, report: string, extra: Record<string, string> = {}) {
  return `<ENVELOPE><HEADER><TALLYREQUEST>Export Data</TALLYREQUEST></HEADER><BODY><EXPORTDATA><REQUESTDESC>`
    + `<REPORTNAME>${escapeXml(report)}</REPORTNAME><STATICVARIABLES>${staticVariables(target, extra)}</STATICVARIABLES>`
    + `</REQUESTDESC></EXPORTDATA></BODY></ENVELOPE>`
}

function parse(xml: string): Record<string, unknown> {
  // Tally emits control characters as &#4; etc.; drop the ones XML forbids.
  const cleaned = xml.replace(/&#(?:[0-8]|1[124-9]|2\d|3[01]);/g, '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
  try {
    return parser.parse(cleaned) as Record<string, unknown>
  } catch (error) {
    throw new TallyError(`Tally sent a reply that is not valid XML: ${(error as Error).message}`)
  }
}

function tallyErrorIn(doc: Record<string, unknown>): string | null {
  const envelope = doc.ENVELOPE as Record<string, unknown> | undefined
  const response = doc.RESPONSE
  const lineError = (envelope?.BODY as Record<string, unknown> | undefined)?.DATA && ((envelope?.BODY as Record<string, Record<string, unknown>>).DATA.LINEERROR as string | undefined)
  if (typeof lineError === 'string' && lineError) return lineError
  if (typeof response === 'string' && /unknown request|could not|error/i.test(response)) return response
  if (typeof envelope?.LINEERROR === 'string') return envelope.LINEERROR as string
  return null
}

/** All elements with this tag name anywhere in the parsed reply. */
export function findAll(node: unknown, tag: string, out: Record<string, unknown>[] = []): Record<string, unknown>[] {
  if (Array.isArray(node)) { for (const item of node) findAll(item, tag, out); return out }
  if (node && typeof node === 'object') {
    for (const [key, value] of Object.entries(node as Record<string, unknown>)) {
      if (key === tag) {
        for (const item of Array.isArray(value) ? value : [value]) if (item && typeof item === 'object') out.push(item as Record<string, unknown>)
      } else {
        findAll(value, tag, out)
      }
    }
  }
  return out
}

export function text(value: unknown): string {
  if (value === undefined || value === null) return ''
  if (typeof value === 'string' || typeof value === 'number') return String(value).trim()
  if (Array.isArray(value)) return text(value[0])
  if (typeof value === 'object') {
    const record = value as Record<string, unknown>
    if ('#text' in record) return text(record['#text'])
  }
  return ''
}

/** "1,234.00 Dr" / "-1234.00" / "1234.00" -> number (debit negative, as Tally stores it). */
export function amount(value: unknown): number | null {
  const raw = text(value).replace(/,/g, '')
  if (!raw) return null
  const match = raw.match(/-?\d+(?:\.\d+)?/)
  if (!match) return null
  let result = Number(match[0])
  if (/\bDr\b/i.test(raw) && result > 0) result = -result
  return Number.isFinite(result) ? result : null
}

/** Tally dates: 20240401 or 1-Apr-2024 -> 2024-04-01. */
export function tallyDate(value: unknown): string | null {
  const raw = text(value)
  if (/^\d{8}$/.test(raw)) return `${raw.slice(0, 4)}-${raw.slice(4, 6)}-${raw.slice(6, 8)}`
  const match = raw.match(/^(\d{1,2})-([A-Za-z]{3})-(\d{2,4})$/)
  if (match) {
    const month = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'].indexOf(match[2].toLowerCase()) + 1
    const year = match[3].length === 2 ? 2000 + Number(match[3]) : Number(match[3])
    if (month) return `${year}-${String(month).padStart(2, '0')}-${match[1].padStart(2, '0')}`
  }
  return null
}

export const toTallyDate = (iso: string) => iso.replace(/-/g, '')

export type DetectResult = { product: TallyProduct; version: string; style: RequestStyle; companies: string[] }

/** Finds the edition and the request style this Tally answers, and lists its open companies. */
export async function detectTally(target: TallyTarget): Promise<DetectResult> {
  const banner = await http({ ...target, company: undefined }, undefined, 10_000)
  const bannerText = text(parse(banner).RESPONSE) || banner
  const product: TallyProduct = /tallyprime/i.test(bannerText) ? 'TallyPrime' : /erp\s*9/i.test(bannerText) ? 'Tally.ERP 9' : 'Tally'
  const version = bannerText.replace(/<[^>]+>/g, '').trim().slice(0, 120)

  const attempts: Array<[RequestStyle, string]> = [
    ['collection', collectionRequest({ ...target, company: undefined }, { id: 'NetfixCompanies', type: 'Company', fetch: ['NAME', 'GUID', 'STARTINGFROM'] })],
    ['legacy', legacyRequest({ ...target, company: undefined }, 'List of Companies')],
  ]
  const failures: string[] = []
  for (const [style, body] of attempts) {
    try {
      const doc = parse(await http({ ...target, company: undefined }, body))
      const error = tallyErrorIn(doc)
      if (error) { failures.push(`${style}: ${error}`); continue }
      const companies = findAll(doc, 'COMPANY').map((company) => text(company['@NAME']) || text(company.NAME)).filter(Boolean)
      if (companies.length || style === 'legacy' || findAll(doc, 'COLLECTION').length || 'ENVELOPE' in doc) {
        return { product, version, style, companies: [...new Set(companies)] }
      }
    } catch (error) {
      failures.push(`${style}: ${(error as Error).message}`)
    }
  }
  throw new TallyError(`Tally is running (${version || product}) but did not answer a company list. ${failures.join(' | ')}`)
}

export type TallyLedger = { guid: string; name: string; parent: string | null; gstin: string | null; openingBalance: number | null; closingBalance: number | null; alterId: number | null }

export async function fetchLedgers(target: TallyTarget): Promise<TallyLedger[]> {
  const fetch = ['NAME', 'GUID', 'PARENT', 'OPENINGBALANCE', 'CLOSINGBALANCE', 'PARTYGSTIN', 'LEDGSTREGDETAILS.GSTIN', 'GSTREGISTRATIONNUMBER', 'ALTERID']
  const body = target.style === 'legacy'
    ? legacyRequest(target, 'List of Accounts', { ACCOUNTTYPE: 'Ledgers' })
    : collectionRequest(target, { id: 'NetfixLedgers', type: 'Ledger', fetch })
  const doc = parse(await http(target, body, 120_000))
  const error = tallyErrorIn(doc)
  if (error) throw new TallyError(`Tally refused the ledger export: ${error}`)
  return findAll(doc, 'LEDGER').map((ledger) => {
    const gstDetails = findAll(ledger, 'LEDGSTREGDETAILS.LIST')
    const gstin = text(ledger.PARTYGSTIN) || text(gstDetails.at(-1)?.GSTIN) || text(ledger.GSTREGISTRATIONNUMBER)
    const name = text(ledger['@NAME']) || text(ledger.NAME)
    return {
      guid: text(ledger.GUID) || `name:${name}`,
      name,
      parent: text(ledger.PARENT) || null,
      gstin: gstin || null,
      openingBalance: amount(ledger.OPENINGBALANCE),
      closingBalance: amount(ledger.CLOSINGBALANCE),
      alterId: Number(text(ledger.ALTERID)) || null,
    }
  }).filter((ledger) => ledger.name)
}

export type TallyVoucher = {
  guid: string; date: string | null; type: string | null; number: string | null; party: string | null; amount: number | null
  narration: string | null; cancelled: boolean; alterId: number | null; entries: Array<{ ledger: string; amount: number | null; isDeemedPositive: boolean }>
}

export async function fetchVouchers(target: TallyTarget, from: string, to: string): Promise<TallyVoucher[]> {
  const period = { SVFROMDATE: toTallyDate(from), SVTODATE: toTallyDate(to) }
  const body = target.style === 'legacy'
    ? legacyRequest(target, 'Voucher Register', period)
    : collectionRequest(target, {
      id: 'NetfixVouchers',
      type: 'Voucher',
      fetch: ['DATE', 'GUID', 'VOUCHERTYPENAME', 'VOUCHERNUMBER', 'PARTYLEDGERNAME', 'AMOUNT', 'NARRATION', 'ISCANCELLED', 'ALTERID', 'ALLLEDGERENTRIES.LIST', 'LEDGERENTRIES.LIST'],
    }, period)
  const doc = parse(await http(target, body, 300_000))
  const error = tallyErrorIn(doc)
  if (error) throw new TallyError(`Tally refused the voucher export: ${error}`)
  return findAll(doc, 'VOUCHER').map((voucher) => {
    // ERP 9 reports ALLLEDGERENTRIES.LIST; TallyPrime often LEDGERENTRIES.LIST.
    const lines = [...(voucher['ALLLEDGERENTRIES.LIST'] as unknown[] ?? []), ...(voucher['LEDGERENTRIES.LIST'] as unknown[] ?? [])] as Record<string, unknown>[]
    const entries = lines.map((line) => ({
      ledger: text(line.LEDGERNAME),
      amount: amount(line.AMOUNT),
      isDeemedPositive: /yes/i.test(text(line.ISDEEMEDPOSITIVE)),
    })).filter((line) => line.ledger)
    const partyLine = entries.find((line) => line.ledger === text(voucher.PARTYLEDGERNAME))
    const voucherAmount = amount(voucher.AMOUNT) ?? partyLine?.amount ?? entries.reduce((sum, line) => sum + Math.max(line.amount ?? 0, 0), 0)
    return {
      guid: text(voucher.GUID) || `${text(voucher.DATE)}:${text(voucher.VOUCHERTYPENAME)}:${text(voucher.VOUCHERNUMBER)}`,
      date: tallyDate(voucher.DATE),
      type: text(voucher.VOUCHERTYPENAME) || text(voucher['@VCHTYPE']) || null,
      number: text(voucher.VOUCHERNUMBER) || null,
      party: text(voucher.PARTYLEDGERNAME) || null,
      amount: voucherAmount,
      narration: text(voucher.NARRATION) || null,
      cancelled: /yes/i.test(text(voucher.ISCANCELLED)),
      alterId: Number(text(voucher.ALTERID)) || null,
      entries,
    }
  })
}
