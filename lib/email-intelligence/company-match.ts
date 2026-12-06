import { and, eq } from 'drizzle-orm'
import { db } from '@/lib/db/index'
import { organizationMasterCompanies } from '@/lib/db/schema'
import { CIN_PATTERN, GSTIN_PATTERN, PAN_PATTERN } from './constants'
import { domainOf, lookalikeScore } from './text'
import type { CompanyMatch } from './types'

export type CompanyRecord = {
  id: string
  legalName: string
  tradeName: string | null
  companyCode: string | null
  previousNames: string | null
  website: string | null
  email: string | null
  phone: string | null
  gstin: string | null
  pan: string | null
  cin: string | null
  tan: string | null
  groupCode: string | null
}

/**
 * Loads the canonical company master for an owner. Email Intelligence never
 * keeps its own company table — it resolves against `organization_master_companies`
 * and stores only that UUID on email records.
 */
export async function loadCompanyMaster(ownerUserId: string): Promise<CompanyRecord[]> {
  const rows = await db.select({
    id: organizationMasterCompanies.id,
    legalName: organizationMasterCompanies.legalName,
    tradeName: organizationMasterCompanies.tradeName,
    companyCode: organizationMasterCompanies.companyCode,
    previousNames: organizationMasterCompanies.previousNames,
    website: organizationMasterCompanies.website,
    email: organizationMasterCompanies.email,
    phone: organizationMasterCompanies.phone,
    gstin: organizationMasterCompanies.gstin,
    pan: organizationMasterCompanies.pan,
    cin: organizationMasterCompanies.cin,
    tan: organizationMasterCompanies.tan,
    groupCode: organizationMasterCompanies.groupCode,
  }).from(organizationMasterCompanies)
    .where(and(eq(organizationMasterCompanies.ownerUserId, ownerUserId)))
    .orderBy(organizationMasterCompanies.legalName)
    .limit(5000)
  return rows
}

function domainFromUrl(url: string | null): string {
  if (!url) return ''
  try {
    const withProtocol = /^https?:\/\//i.test(url) ? url : `https://${url}`
    return new URL(withProtocol).hostname.toLowerCase().replace(/^www\./, '')
  } catch { return '' }
}

function nameTokens(name: string): string[] {
  return name.toLowerCase()
    .replace(/\b(private|pvt|limited|ltd|llp|inc|corp|corporation|company|co|the|and|&)\b/g, ' ')
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/).filter((token) => token.length > 2)
}

/**
 * Identifies which canonical company an email belongs to, using every signal the
 * specification calls for: statutory identifiers first (highest confidence),
 * then registered email domains, then sender/recipient domains, then name and
 * signature matching. Returns null when nothing is confident enough — an
 * unmatched email stays unlinked rather than being attached to a wrong company.
 */
export function matchCompany(input: {
  companies: CompanyRecord[]
  sender: string
  recipients: string[]
  subject: string
  bodyText: string
  internalDomains: string[]
}): CompanyMatch | null {
  const { companies } = input
  if (!companies.length) return null
  const text = `${input.subject}\n${input.bodyText}`
  const senderDomain = domainOf(input.sender)
  const isInternalSender = input.internalDomains.includes(senderDomain)

  const candidates: { company: CompanyRecord; score: number; matchedOn: string }[] = []
  const push = (company: CompanyRecord, score: number, matchedOn: string) => {
    const existing = candidates.find((c) => c.company.id === company.id)
    if (existing) {
      if (score > existing.score) { existing.score = score; existing.matchedOn = matchedOn }
      else if (score === existing.score) existing.matchedOn = `${existing.matchedOn}, ${matchedOn}`
    } else candidates.push({ company, score, matchedOn })
  }

  // 1. Statutory identifiers present in the message body — strongest evidence.
  const gstins = text.match(GSTIN_PATTERN) ?? []
  const pans = text.match(PAN_PATTERN) ?? []
  const cins = text.match(CIN_PATTERN) ?? []
  for (const company of companies) {
    if (company.gstin && gstins.some((value) => value.toUpperCase() === company.gstin!.toUpperCase())) push(company, 0.99, `GSTIN ${company.gstin}`)
    if (company.pan && pans.some((value) => value.toUpperCase() === company.pan!.toUpperCase())) push(company, 0.97, `PAN ${company.pan}`)
    if (company.cin && cins.some((value) => value.toUpperCase().includes(company.cin!.toUpperCase().slice(0, 16)))) push(company, 0.96, `CIN ${company.cin}`)
    if (company.tan && text.toUpperCase().includes(company.tan.toUpperCase())) push(company, 0.94, `TAN ${company.tan}`)
  }

  // 2. Registered company email address or website domain.
  for (const company of companies) {
    const registeredDomain = domainOf(company.email ?? '')
    const websiteDomain = domainFromUrl(company.website)
    for (const domain of [registeredDomain, websiteDomain]) {
      if (!domain) continue
      if (senderDomain === domain) push(company, 0.95, `sender domain ${domain}`)
      if (input.recipients.some((r) => domainOf(r) === domain)) push(company, 0.9, `recipient domain ${domain}`)
    }
  }

  // 3. External sender domain matched against a company's own domain. When the
  //    sender is internal, the domain tells us nothing about the counterparty.
  if (!isInternalSender && senderDomain) {
    for (const company of companies) {
      const websiteDomain = domainFromUrl(company.website)
      if (!websiteDomain) continue
      if (senderDomain === websiteDomain) push(company, 0.92, `sender domain ${senderDomain}`)
      else {
        const score = lookalikeScore(senderDomain, websiteDomain)
        if (score > 0.9) push(company, 0.7, `sender domain resembles ${websiteDomain}`)
      }
    }
  }

  // 4. Legal / trade / previous name and company code appearing in the message.
  const lowerText = text.toLowerCase()
  for (const company of companies) {
    const names = [company.legalName, company.tradeName, company.previousNames, company.companyCode]
      .filter((n): n is string => Boolean(n && n.trim().length > 3))
    for (const name of names) {
      if (lowerText.includes(name.toLowerCase())) {
        push(company, name === company.legalName ? 0.88 : 0.8, `name "${name}"`)
        break
      }
    }
    // Token overlap for names that are paraphrased in a signature block.
    const tokens = nameTokens(company.legalName)
    if (tokens.length >= 2) {
      const hits = tokens.filter((token) => lowerText.includes(token)).length
      if (hits === tokens.length) push(company, 0.72, `all name tokens of "${company.legalName}"`)
      else if (hits / tokens.length >= 0.75) push(company, 0.55, `${hits}/${tokens.length} name tokens of "${company.legalName}"`)
    }
  }

  if (!candidates.length) return null
  candidates.sort((a, b) => b.score - a.score)
  const best = candidates[0]!
  // Below this bar the match is a guess; leave the email unlinked for review.
  if (best.score < 0.5) return null
  return { companyId: best.company.id, legalName: best.company.legalName, matchedOn: best.matchedOn, confidence: Number(best.score.toFixed(3)) }
}

/** Domains belonging to the owner's own companies — used for internal/external split. */
export function internalDomainsOf(companies: CompanyRecord[]): string[] {
  const domains = new Set<string>()
  for (const company of companies) {
    const emailDomain = domainOf(company.email ?? '')
    const websiteDomain = domainFromUrl(company.website)
    if (emailDomain) domains.add(emailDomain)
    if (websiteDomain) domains.add(websiteDomain)
  }
  return [...domains]
}
