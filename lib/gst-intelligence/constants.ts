/**
 * The GST Intelligence Engine expressed as data.
 *
 * Everything the specification names — the 15 navigation menus, all 28 states
 * and 8 Union Territories with their statutory GST state codes, the official
 * source registry, the GST and pre-GST statutory families, the CGST provision
 * register, the HSN/SAC rate schedule, the remedy catalogue, the 100 analytical
 * dimensions, the 12 reasoning agents and the 22 MCP tools — lives here as
 * typed constants. The DDL, the seed corpus, the engines and the UI all read
 * from this one file, so a vocabulary can never drift between the database and
 * the screen.
 *
 * Nothing here asserts that statutory text has been ingested. Section headings
 * are recorded; the operative wording is marked `PENDING_INGESTION` until it is
 * captured from India Code or the CBIC portal, because the specification
 * forbids fabricating legal wording.
 */

// --------------------------------------------------------------------- menus

export type GstMenu = {
  id: string
  label: string
  view: string
  description: string
  submenus: string[]
}

/** Blueprint §11.1 — the AI GST Intelligence main navigation. */
export const GST_MENUS: GstMenu[] = [
  {
    id: '01',
    label: 'National Engine',
    view: 'National Engine',
    description: 'One national engine with central and state layers: health, statutory families, authority ranking and the official source register.',
    submenus: ['Engine overview', 'Statutory families', 'Authority hierarchy', 'Legal source registry', 'Source health'],
  },
  {
    id: '02',
    label: 'GST Command Center',
    view: 'GST Command Center',
    description: 'Live KPIs, deadlines, exposure and review queues computed from your own GST records.',
    submenus: ['Command KPIs', 'Alerts & attention queue', 'Compliance calendar', 'Company GST exposure', 'Engine health'],
  },
  {
    id: '03',
    label: 'Legal Knowledge Library',
    view: 'Legal Knowledge Library',
    description: 'Acts, rules, notifications, circulars and judgments with versions, effective dates and relationships.',
    submenus: ['Official law text', 'Legal documents', 'Document versions', 'Provisions', 'Amendments', 'Legal relationships', 'Case law'],
  },
  {
    id: '04',
    label: 'Historical Taxation',
    view: 'Historical Taxation',
    description: 'Pre-GST law (sales tax, CST, VAT, excise, service tax, MODVAT/CENVAT) kept for transition and legacy matters.',
    submenus: ['Historical timeline', 'Pre-GST central Acts', 'Pre-GST state Acts', 'Transition provisions', 'Legacy proceedings'],
  },
  {
    id: '05',
    label: 'State GST Intelligence',
    view: 'State GST Intelligence',
    description: 'All 28 states and 8 Union Territories: coverage, comparison, state notifications and case law.',
    submenus: ['Jurisdiction master', 'Coverage dashboard', 'State comparison', 'State notifications', 'State case law'],
  },
  {
    id: '06',
    label: 'Legal Research & Remedies',
    view: 'Legal Research & Remedies',
    description: 'Source-backed research drafts, remedies and the law as it applied on a date. Drafts need professional review.',
    submenus: ['AI GST research', 'Research runs', 'Research citations', 'Remedy catalogue', 'Remedy analyses', 'Law as of date'],
  },
  {
    id: '07',
    label: 'GST Calculation Engine',
    view: 'GST Calculation Engine',
    description: 'Deterministic tax, rate, interest and late-fee calculations with the rate source and rule version.',
    submenus: ['Tax calculator', 'Calculation runs', 'Invoice register', 'HSN / SAC classifications', 'Tax rates', 'Rate resolution log'],
  },
  {
    id: '08',
    label: 'Returns & Reconciliation',
    view: 'Returns & Reconciliation',
    description: 'Return calendar, compliance tasks, GSTR-2B reconciliation from Excel and ITC analysis.',
    submenus: ['Return calendar', 'Filing evidence', 'Compliance tasks', 'GSTR-2B reconciliation', 'ITC analysis', 'Interest & late fee'],
  },
  {
    id: '09',
    label: 'Notice Intelligence',
    view: 'Notice Intelligence',
    description: 'Upload a notice (scans read with OCR), extract its fields, analyse limitation and exposure, and draft a reply for review.',
    submenus: ['Notice register', 'Allegation matrix', 'Limitation analysis', 'Draft replies', 'Exposure calculation'],
  },
  {
    id: '10',
    label: 'Litigation & Appeals',
    view: 'Litigation & Appeals',
    description: 'Appeals, pre-deposit, forum hierarchy, judgments and how each precedent has been treated.',
    submenus: ['Appeal tracker', 'Pre-deposit calculator', 'Forum hierarchy', 'Judgment library', 'Precedent treatment'],
  },
  {
    id: '11',
    label: 'Automatic Legal Updates',
    view: 'Automatic Legal Updates',
    description: 'Ingest official documents, detect changes, analyse impact and publish only after expert approval.',
    submenus: ['Update queue', 'Monitored sources', 'Change detection', 'Impact analysis', 'Publication states'],
  },
  {
    id: '12',
    label: 'Auditor & Expert Panel',
    view: 'Auditor & Expert Panel',
    description: 'Verified reviewers, review cases and decisions. Nothing is published or approved without a recorded decision.',
    submenus: ['Expert profiles', 'Review cases', 'Expert reviews', 'Certification dashboard', 'Conflict declarations'],
  },
  {
    id: '13',
    label: 'MCP Integrations',
    view: 'MCP Integrations',
    description: 'The private MCP server other AI Legal modules use: tools, contracts, invocation log and guarded tools.',
    submenus: ['MCP tool catalogue', 'Tool contracts', 'Invocation log', 'Internal AI Legal connectivity', 'Guarded tools'],
  },
  {
    id: '14',
    label: 'Audit & Validation Reports',
    view: 'Audit & Validation Reports',
    description: '100-dimension audit runs and findings, multi-agent reasoning and the immutable audit log.',
    submenus: ['Audit runs', 'Audit findings', '100D analysis', 'Multi-agent reasoning', 'Audit event log'],
  },
  {
    id: '15',
    label: 'Engine Configuration',
    view: 'Engine Configuration',
    description: 'Rounding, interest, ITC limits, review policy, retrieval settings, knowledge graph and requirement traceability.',
    submenus: ['Engine settings', 'Rounding & precision policy', 'RAG configuration', 'Knowledge graph', 'Requirement traceability'],
  },
]

export type GstMenuLabel = (typeof GST_MENUS)[number]['view']

export const GST_MENU_VIEWS = GST_MENUS.map((menu) => menu.view) as unknown as GstMenuLabel[]

export function isGstIntelligenceView(label: string): label is GstMenuLabel {
  return (GST_MENU_VIEWS as string[]).includes(label)
}

// --------------------------------------------------------------- jurisdictions

export type JurisdictionSeed = {
  code: string
  name: string
  type: 'CENTRAL' | 'STATE' | 'UNION_TERRITORY'
  /** Statutory GSTIN state code. Not interchangeable with postal or ISO codes. */
  gstStateCode: string | null
  /** UTs with a legislature levy SGST; UTs without levy UTGST. */
  hasLegislature: boolean
  website: string
  sgstAct: string
  historicalVat: string
}

/**
 * Spec §5.1 — all 28 states, all 8 Union Territories and the Central
 * jurisdiction. GST state codes are the statutory identifiers used in a GSTIN.
 */
export const JURISDICTIONS: JurisdictionSeed[] = [
  { code: 'IN-CENTRAL', name: 'Central (Union GST)', type: 'CENTRAL', gstStateCode: '99', hasLegislature: true, website: 'https://www.gst.gov.in', sgstAct: 'CGST Act, 2017 / IGST Act, 2017 / UTGST Act, 2017', historicalVat: 'Central Excise Act, 1944; Central Sales Tax Act, 1956; Finance Act, 1994 (Service Tax)' },

  { code: 'IN-AP', name: 'Andhra Pradesh', type: 'STATE', gstStateCode: '37', hasLegislature: true, website: 'https://www.ap.gov.in', sgstAct: 'Andhra Pradesh Goods and Services Tax Act, 2017', historicalVat: 'Andhra Pradesh Value Added Tax Act, 2005; Andhra Pradesh General Sales Tax Act, 1957' },
  { code: 'IN-AR', name: 'Arunachal Pradesh', type: 'STATE', gstStateCode: '12', hasLegislature: true, website: 'https://www.arunachalpradesh.gov.in', sgstAct: 'Arunachal Pradesh Goods and Services Tax Act, 2017', historicalVat: 'Arunachal Pradesh Value Added Tax Act, 2005; Arunachal Pradesh Sales Tax Act, 1987' },
  { code: 'IN-AS', name: 'Assam', type: 'STATE', gstStateCode: '18', hasLegislature: true, website: 'https://www.assam.gov.in', sgstAct: 'Assam Goods and Services Tax Act, 2017', historicalVat: 'Assam Value Added Tax Act, 2003; Assam General Sales Tax Act, 1993' },
  { code: 'IN-BR', name: 'Bihar', type: 'STATE', gstStateCode: '10', hasLegislature: true, website: 'https://www.bihar.gov.in', sgstAct: 'Bihar Goods and Services Tax Act, 2017', historicalVat: 'Bihar Value Added Tax Act, 2005; Bihar Sales Tax Act, 1959' },
  { code: 'IN-CT', name: 'Chhattisgarh', type: 'STATE', gstStateCode: '22', hasLegislature: true, website: 'https://www.cg.gov.in', sgstAct: 'Chhattisgarh Goods and Services Tax Act, 2017', historicalVat: 'Chhattisgarh Value Added Tax Act, 2005; Madhya Pradesh General Sales Tax Act, 1958 (as applicable)' },
  { code: 'IN-GA', name: 'Goa', type: 'STATE', gstStateCode: '30', hasLegislature: true, website: 'https://www.goa.gov.in', sgstAct: 'Goa Goods and Services Tax Act, 2017', historicalVat: 'Goa Value Added Tax Act, 2005; Goa Sales Tax Act, 1964' },
  { code: 'IN-GJ', name: 'Gujarat', type: 'STATE', gstStateCode: '24', hasLegislature: true, website: 'https://www.gujarat.gov.in', sgstAct: 'Gujarat Goods and Services Tax Act, 2017', historicalVat: 'Gujarat Value Added Tax Act, 2003; Gujarat Sales Tax Act, 1969' },
  { code: 'IN-HR', name: 'Haryana', type: 'STATE', gstStateCode: '06', hasLegislature: true, website: 'https://www.haryana.gov.in', sgstAct: 'Haryana Goods and Services Tax Act, 2017', historicalVat: 'Haryana Value Added Tax Act, 2003; Haryana General Sales Tax Act, 1973' },
  { code: 'IN-HP', name: 'Himachal Pradesh', type: 'STATE', gstStateCode: '02', hasLegislature: true, website: 'https://www.himachal.gov.in', sgstAct: 'Himachal Pradesh Goods and Services Tax Act, 2017', historicalVat: 'Himachal Pradesh Value Added Tax Act, 2005; Himachal Pradesh General Sales Tax Act, 1968' },
  { code: 'IN-JH', name: 'Jharkhand', type: 'STATE', gstStateCode: '20', hasLegislature: true, website: 'https://www.jharkhand.gov.in', sgstAct: 'Jharkhand Goods and Services Tax Act, 2017', historicalVat: 'Jharkhand Value Added Tax Act, 2005; Bihar Sales Tax Act, 1959 (as applicable)' },
  { code: 'IN-KA', name: 'Karnataka', type: 'STATE', gstStateCode: '29', hasLegislature: true, website: 'https://www.karnataka.gov.in', sgstAct: 'Karnataka Goods and Services Tax Act, 2017', historicalVat: 'Karnataka Value Added Tax Act, 2003; Karnataka Sales Tax Act, 1957' },
  { code: 'IN-KL', name: 'Kerala', type: 'STATE', gstStateCode: '32', hasLegislature: true, website: 'https://www.kerala.gov.in', sgstAct: 'Kerala Goods and Services Tax Act, 2017', historicalVat: 'Kerala Value Added Tax Act, 2003; Kerala General Sales Tax Act, 1963' },
  { code: 'IN-MP', name: 'Madhya Pradesh', type: 'STATE', gstStateCode: '23', hasLegislature: true, website: 'https://www.mp.gov.in', sgstAct: 'Madhya Pradesh Goods and Services Tax Act, 2017', historicalVat: 'Madhya Pradesh Value Added Tax Act, 2002; Madhya Pradesh General Sales Tax Act, 1958' },
  { code: 'IN-MH', name: 'Maharashtra', type: 'STATE', gstStateCode: '27', hasLegislature: true, website: 'https://www.maharashtra.gov.in', sgstAct: 'Maharashtra Goods and Services Tax Act, 2017', historicalVat: 'Maharashtra Value Added Tax Act, 2002; Bombay Sales Tax Act, 1959' },
  { code: 'IN-MN', name: 'Manipur', type: 'STATE', gstStateCode: '14', hasLegislature: true, website: 'https://www.manipur.gov.in', sgstAct: 'Manipur Goods and Services Tax Act, 2017', historicalVat: 'Manipur Value Added Tax Act, 2004; Manipur Sales Tax Act, 1990' },
  { code: 'IN-ML', name: 'Meghalaya', type: 'STATE', gstStateCode: '17', hasLegislature: true, website: 'https://www.meghalaya.gov.in', sgstAct: 'Meghalaya Goods and Services Tax Act, 2017', historicalVat: 'Meghalaya Value Added Tax Act, 2003; Meghalaya Sales Tax Act, 1982' },
  { code: 'IN-MZ', name: 'Mizoram', type: 'STATE', gstStateCode: '15', hasLegislature: true, website: 'https://www.mizoram.gov.in', sgstAct: 'Mizoram Goods and Services Tax Act, 2017', historicalVat: 'Mizoram Value Added Tax Act, 2005; Mizoram Sales Tax Act, 1998' },
  { code: 'IN-NL', name: 'Nagaland', type: 'STATE', gstStateCode: '13', hasLegislature: true, website: 'https://www.nagaland.gov.in', sgstAct: 'Nagaland Goods and Services Tax Act, 2017', historicalVat: 'Nagaland Value Added Tax Act, 2004; Nagaland Sales Tax Act, 1981' },
  { code: 'IN-OR', name: 'Odisha', type: 'STATE', gstStateCode: '21', hasLegislature: true, website: 'https://www.odisha.gov.in', sgstAct: 'Odisha Goods and Services Tax Act, 2017', historicalVat: 'Odisha Value Added Tax Act, 2004; Orissa Sales Tax Act, 1947' },
  { code: 'IN-PB', name: 'Punjab', type: 'STATE', gstStateCode: '03', hasLegislature: true, website: 'https://www.punjab.gov.in', sgstAct: 'Punjab Goods and Services Tax Act, 2017', historicalVat: 'Punjab Value Added Tax Act, 2005; Punjab General Sales Tax Act, 1948' },
  { code: 'IN-RJ', name: 'Rajasthan', type: 'STATE', gstStateCode: '08', hasLegislature: true, website: 'https://www.rajasthan.gov.in', sgstAct: 'Rajasthan Goods and Services Tax Act, 2017', historicalVat: 'Rajasthan Value Added Tax Act, 2003; Rajasthan Sales Tax Act, 1994' },
  { code: 'IN-SK', name: 'Sikkim', type: 'STATE', gstStateCode: '11', hasLegislature: true, website: 'https://www.sikkim.gov.in', sgstAct: 'Sikkim Goods and Services Tax Act, 2017', historicalVat: 'Sikkim Value Added Tax Act, 2005; Sikkim Sales Tax Act, 1997' },
  { code: 'IN-TN', name: 'Tamil Nadu', type: 'STATE', gstStateCode: '33', hasLegislature: true, website: 'https://www.tn.gov.in', sgstAct: 'Tamil Nadu Goods and Services Tax Act, 2017', historicalVat: 'Tamil Nadu Value Added Tax Act, 2006; Tamil Nadu General Sales Tax Act, 1959' },
  { code: 'IN-TG', name: 'Telangana', type: 'STATE', gstStateCode: '36', hasLegislature: true, website: 'https://www.telangana.gov.in', sgstAct: 'Telangana Goods and Services Tax Act, 2017', historicalVat: 'Andhra Pradesh Value Added Tax Act, 2005 (as applicable to Telangana)' },
  { code: 'IN-TR', name: 'Tripura', type: 'STATE', gstStateCode: '16', hasLegislature: true, website: 'https://www.tripura.gov.in', sgstAct: 'Tripura Goods and Services Tax Act, 2017', historicalVat: 'Tripura Value Added Tax Act, 2004; Tripura Sales Tax Act, 1976' },
  { code: 'IN-UP', name: 'Uttar Pradesh', type: 'STATE', gstStateCode: '09', hasLegislature: true, website: 'https://www.up.gov.in', sgstAct: 'Uttar Pradesh Goods and Services Tax Act, 2017', historicalVat: 'Uttar Pradesh Value Added Tax Act, 2008; Uttar Pradesh Sales Tax Act, 1948' },
  { code: 'IN-UT', name: 'Uttarakhand', type: 'STATE', gstStateCode: '05', hasLegislature: true, website: 'https://www.uk.gov.in', sgstAct: 'Uttarakhand Goods and Services Tax Act, 2017', historicalVat: 'Uttarakhand Value Added Tax Act, 2005; Uttar Pradesh Sales Tax Act, 1948 (as applicable)' },
  { code: 'IN-WB', name: 'West Bengal', type: 'STATE', gstStateCode: '19', hasLegislature: true, website: 'https://www.wb.gov.in', sgstAct: 'West Bengal Goods and Services Tax Act, 2017', historicalVat: 'West Bengal Value Added Tax Act, 2003; Bengal Finance (Sales Tax) Act, 1941' },

  { code: 'IN-AN', name: 'Andaman and Nicobar Islands', type: 'UNION_TERRITORY', gstStateCode: '35', hasLegislature: false, website: 'https://www.andamannicobar.gov.in', sgstAct: 'UTGST Act, 2017 (UT without legislature)', historicalVat: 'Andaman and Nicobar Islands Sales Tax Regulation' },
  { code: 'IN-CH', name: 'Chandigarh', type: 'UNION_TERRITORY', gstStateCode: '04', hasLegislature: false, website: 'https://www.chandigarh.gov.in', sgstAct: 'UTGST Act, 2017 (UT without legislature)', historicalVat: 'Chandigarh General Sales Tax Act' },
  { code: 'IN-DN', name: 'Dadra and Nagar Haveli and Daman and Diu', type: 'UNION_TERRITORY', gstStateCode: '26', hasLegislature: false, website: 'https://www.ddd.gov.in', sgstAct: 'UTGST Act, 2017 (UT without legislature)', historicalVat: 'Dadra and Nagar Haveli Sales Tax Regulation; Goa Sales Tax Act, 1964 (Daman and Diu)' },
  { code: 'IN-DL', name: 'Delhi', type: 'UNION_TERRITORY', gstStateCode: '07', hasLegislature: true, website: 'https://www.delhi.gov.in', sgstAct: 'Delhi Goods and Services Tax Act, 2017 (UT with legislature)', historicalVat: 'Delhi Value Added Tax Act, 2001; Delhi Sales Tax Act, 1975' },
  { code: 'IN-JK', name: 'Jammu and Kashmir', type: 'UNION_TERRITORY', gstStateCode: '01', hasLegislature: true, website: 'https://www.jammukashmir.gov.in', sgstAct: 'Jammu and Kashmir Goods and Services Tax Act, 2017 (UT with legislature)', historicalVat: 'Jammu and Kashmir General Sales Tax Act, 1962' },
  { code: 'IN-LA', name: 'Ladakh', type: 'UNION_TERRITORY', gstStateCode: '38', hasLegislature: false, website: 'https://www.ladakh.gov.in', sgstAct: 'UTGST Act, 2017 (UT without legislature)', historicalVat: 'Jammu and Kashmir General Sales Tax Act, 1962 (as applicable)' },
  { code: 'IN-LD', name: 'Lakshadweep', type: 'UNION_TERRITORY', gstStateCode: '31', hasLegislature: false, website: 'https://www.lakshadweep.gov.in', sgstAct: 'UTGST Act, 2017 (UT without legislature)', historicalVat: 'Lakshadweep Sales Tax Regulation' },
  { code: 'IN-PY', name: 'Puducherry', type: 'UNION_TERRITORY', gstStateCode: '34', hasLegislature: true, website: 'https://www.py.gov.in', sgstAct: 'Puducherry Goods and Services Tax Act, 2017 (UT with legislature)', historicalVat: 'Puducherry Value Added Tax Act, 2007; Pondicherry General Sales Tax Act, 1972' },
]

export const JURISDICTION_BY_CODE: Record<string, JurisdictionSeed> = Object.fromEntries(
  JURISDICTIONS.map((jurisdiction) => [jurisdiction.code, jurisdiction]),
)

/** UTs without a legislature are governed by the UTGST Act rather than an SGST Act. */
export function localTaxHead(jurisdiction: JurisdictionSeed): 'SGST' | 'UTGST' | 'CGST+IGST' {
  if (jurisdiction.type === 'CENTRAL') return 'CGST+IGST'
  return jurisdiction.hasLegislature ? 'SGST' : 'UTGST'
}

// ------------------------------------------------------------- official sources

export type SourceSeed = {
  code: string
  name: string
  authority: string
  jurisdictionCode: string
  type: string
  baseUrl: string
  accessMethod: 'RSS' | 'SITEMAP' | 'LISTING_PAGE' | 'DOCUMENT_INDEX' | 'PAGE_DIFF' | 'MANUAL_UPLOAD'
  cadence: string
  reliability: 'PRIMARY' | 'SECONDARY'
}

/** Spec §10.1 — the official-source registry. Monitoring is registered, not claimed live. */
export const OFFICIAL_SOURCES: SourceSeed[] = [
  { code: 'CBIC-TAXINFO', name: 'CBIC Tax Information Portal', authority: 'Central Board of Indirect Taxes and Customs', jurisdictionCode: 'IN-CENTRAL', type: 'NOTIFICATIONS_CIRCULARS', baseUrl: 'https://taxinformation.cbic.gov.in', accessMethod: 'LISTING_PAGE', cadence: 'Every 30–60 minutes where permitted', reliability: 'PRIMARY' },
  { code: 'CBIC-GST', name: 'CBIC GST portal — GST Acts and Rules', authority: 'Central Board of Indirect Taxes and Customs', jurisdictionCode: 'IN-CENTRAL', type: 'LEGISLATION', baseUrl: 'https://cbic-gst.gov.in/gst-acts.html', accessMethod: 'DOCUMENT_INDEX', cadence: 'Daily', reliability: 'PRIMARY' },
  { code: 'GST-COUNCIL', name: 'GST Council — recommendations and meeting material', authority: 'Goods and Services Tax Council', jurisdictionCode: 'IN-CENTRAL', type: 'COUNCIL_RECOMMENDATION', baseUrl: 'https://gstcouncil.gov.in', accessMethod: 'LISTING_PAGE', cadence: 'Daily', reliability: 'PRIMARY' },
  { code: 'GST-PORTAL', name: 'GST Portal advisories and help material', authority: 'Goods and Services Tax Network', jurisdictionCode: 'IN-CENTRAL', type: 'ADVISORY', baseUrl: 'https://www.gst.gov.in', accessMethod: 'LISTING_PAGE', cadence: 'Every 1–2 hours', reliability: 'PRIMARY' },
  { code: 'EGAZETTE-IN', name: 'e-Gazette of India', authority: 'Ministry of Electronics and Information Technology', jurisdictionCode: 'IN-CENTRAL', type: 'GAZETTE', baseUrl: 'https://egazette.nic.in', accessMethod: 'DOCUMENT_INDEX', cadence: 'Every 30–60 minutes where permitted', reliability: 'PRIMARY' },
  { code: 'INDIACODE', name: 'India Code — consolidated Acts', authority: 'Ministry of Law and Justice', jurisdictionCode: 'IN-CENTRAL', type: 'LEGISLATION', baseUrl: 'https://www.indiacode.nic.in', accessMethod: 'DOCUMENT_INDEX', cadence: 'Weekly', reliability: 'PRIMARY' },
  { code: 'MOF-REVENUE', name: 'Ministry of Finance — Department of Revenue', authority: 'Department of Revenue', jurisdictionCode: 'IN-CENTRAL', type: 'ORDER', baseUrl: 'https://dor.gov.in', accessMethod: 'LISTING_PAGE', cadence: 'Daily', reliability: 'PRIMARY' },
  { code: 'SCI-JUDGMENTS', name: 'Supreme Court of India — judgments', authority: 'Supreme Court of India', jurisdictionCode: 'IN-CENTRAL', type: 'JUDGMENT', baseUrl: 'https://main.sci.gov.in', accessMethod: 'LISTING_PAGE', cadence: 'Daily', reliability: 'PRIMARY' },
  { code: 'GSTAT', name: 'GST Appellate Tribunal — official resources', authority: 'Goods and Services Tax Appellate Tribunal', jurisdictionCode: 'IN-CENTRAL', type: 'TRIBUNAL_DECISION', baseUrl: 'https://gstcouncil.gov.in', accessMethod: 'MANUAL_UPLOAD', cadence: 'Daily when published', reliability: 'PRIMARY' },
  { code: 'STATE-TAX-DEPTS', name: 'State / UT commercial tax and GST departments', authority: 'State and Union Territory tax departments', jurisdictionCode: 'IN-CENTRAL', type: 'STATE_NOTIFICATION', baseUrl: 'https://www.gst.gov.in/statewise', accessMethod: 'LISTING_PAGE', cadence: 'Every 4–12 hours', reliability: 'PRIMARY' },
  { code: 'STATE-GAZETTES', name: 'State / UT Gazette portals', authority: 'State and Union Territory governments', jurisdictionCode: 'IN-CENTRAL', type: 'GAZETTE', baseUrl: 'https://egazette.nic.in', accessMethod: 'MANUAL_UPLOAD', cadence: 'Every 4–12 hours', reliability: 'PRIMARY' },
  { code: 'HIGH-COURTS', name: 'High Court judgment portals', authority: 'High Courts of the States', jurisdictionCode: 'IN-CENTRAL', type: 'JUDGMENT', baseUrl: 'https://services.ecourts.gov.in', accessMethod: 'LISTING_PAGE', cadence: 'Daily', reliability: 'PRIMARY' },
]

// ------------------------------------------------------------- statutory families

/** Spec §4.3 — GST statutory families, with the authority level each carries. */
export const GST_STATUTORY_FAMILIES = [
  { family: 'CONSTITUTION', label: 'Constitution of India and Constitution (101st Amendment) Act, 2016', authorityLevel: 1, legalEffect: 'BINDING' },
  { family: 'CGST_ACT', label: 'Central Goods and Services Tax Act, 2017', authorityLevel: 2, legalEffect: 'BINDING' },
  { family: 'IGST_ACT', label: 'Integrated Goods and Services Tax Act, 2017', authorityLevel: 2, legalEffect: 'BINDING' },
  { family: 'UTGST_ACT', label: 'Union Territory Goods and Services Tax Act, 2017', authorityLevel: 2, legalEffect: 'BINDING' },
  { family: 'COMPENSATION_ACT', label: 'GST (Compensation to States) Act, 2017', authorityLevel: 2, legalEffect: 'BINDING' },
  { family: 'SGST_ACT', label: 'State Goods and Services Tax Acts', authorityLevel: 2, legalEffect: 'BINDING' },
  { family: 'CGST_RULES', label: 'CGST Rules, 2017 and corresponding State / UT rules', authorityLevel: 3, legalEffect: 'BINDING' },
  { family: 'NOTIFICATION', label: 'Rate, exemption, classification and procedural notifications', authorityLevel: 4, legalEffect: 'BINDING' },
  { family: 'JUDGMENT', label: 'Judicial and tribunal decisions', authorityLevel: 5, legalEffect: 'BINDING_SUBJECT_TO_HIERARCHY' },
  { family: 'CIRCULAR', label: 'CBIC circulars, instructions, orders and clarifications', authorityLevel: 6, legalEffect: 'PERSUASIVE_ADMINISTRATIVE' },
  { family: 'COUNCIL_RECOMMENDATION', label: 'GST Council recommendations and press releases', authorityLevel: 7, legalEffect: 'NOT_OPERATIVE_UNTIL_IMPLEMENTED' },
  { family: 'PORTAL_ADVISORY', label: 'Portal advisories and technical FAQs', authorityLevel: 8, legalEffect: 'TECHNICAL_GUIDANCE' },
  { family: 'COMMENTARY', label: 'Professional commentary and secondary research', authorityLevel: 9, legalEffect: 'PERSUASIVE_ONLY' },
] as const

/** Spec §4.2 — pre-GST law families the historical engine must keep separate. */
export const HISTORICAL_LAW_FAMILIES = [
  { family: 'CENTRAL_EXCISE', label: 'Central Excise Act, 1944 and Central Excise Tariff Act, 1985', scope: 'CENTRAL', period: '1944–2017' },
  { family: 'SERVICE_TAX', label: 'Finance Act provisions governing service tax', scope: 'CENTRAL', period: '1994–2017' },
  { family: 'CST', label: 'Central Sales Tax Act, 1956 and rules, forms, notifications', scope: 'CENTRAL', period: '1956–2017' },
  { family: 'MODVAT_CENVAT', label: 'MODVAT and CENVAT Credit Rules, 2004', scope: 'CENTRAL', period: '1986–2017' },
  { family: 'CUSTOMS', label: 'Customs Act, 1962 and Customs Tariff Act, 1975 (indirect-tax interaction)', scope: 'CENTRAL', period: '1962–present' },
  { family: 'CONSTITUTIONAL_TAX', label: 'Constitution provisions and amendments governing taxation powers', scope: 'CENTRAL', period: '1950–present' },
  { family: 'GST_TRANSITION', label: 'GST transition provisions, transitional credit and pending proceedings', scope: 'CENTRAL', period: '2017–present' },
  { family: 'STATE_SALES_TAX', label: 'State Sales Tax Acts and rules', scope: 'STATE', period: '1950s–2005' },
  { family: 'STATE_VAT', label: 'State VAT Acts, rules, schedules and forms', scope: 'STATE', period: '2005–2017' },
  { family: 'ENTRY_LUXURY_TAX', label: 'Entry tax, purchase tax, luxury tax, entertainment tax and other historical state levies', scope: 'STATE', period: '1950s–2017' },
  { family: 'STATE_INCENTIVES', label: 'State-specific industrial incentives and exemption schemes', scope: 'STATE', period: '1950s–2017' },
  { family: 'STATE_REPEAL_SAVINGS', label: 'State repeal, savings, transition and pending-proceeding provisions', scope: 'STATE', period: '2017–present' },
] as const

/** Blueprint §1.1 — the historical taxation timeline the engine reasons over. */
export const HISTORICAL_TIMELINE = [
  { period: '1950s–1960s', framework: 'State sales tax, Central Sales Tax development', coverage: 'State legislation, inter-state trade' },
  { period: '1970s', framework: 'Sales tax, excise, customs', coverage: 'Classification, valuation, exemptions' },
  { period: '1980s', framework: 'Central excise and state sales tax', coverage: 'MODVAT and input credit evolution' },
  { period: '1990s', framework: 'MODVAT, service tax introduction', coverage: 'Credit, service classification' },
  { period: '2000–2005', framework: 'CENVAT, service tax expansion', coverage: 'Central indirect tax structure' },
  { period: '2005–2010', framework: 'State VAT implementation', coverage: 'State-wise VAT laws and rates' },
  { period: '2010–2016', framework: 'GST constitutional and legislative preparation', coverage: 'GST proposals, constitutional changes' },
  { period: '2016–2017', framework: '101st Constitutional Amendment and GST legislation', coverage: 'Transition to GST' },
  { period: '2017 onwards', framework: 'GST implementation', coverage: 'CGST, SGST, IGST, UTGST' },
  { period: '2018 onwards', framework: 'GST amendments and operational changes', coverage: 'Rules, notifications, circulars' },
  { period: '2020 onwards', framework: 'E-invoicing, e-way bills, digital compliance expansion', coverage: 'Technology-driven taxation' },
  { period: '2021–2026', framework: 'GST Council recommendations and continuing reforms', coverage: 'Latest law, case law and compliance' },
] as const

// ------------------------------------------------------------- provision register

export type SectionSeed = {
  number: string
  heading: string
  act: string
  chapter: string | null
  /** Blueprint-named sections carry the highest provenance in this register. */
  provenance: 'BLUEPRINT_NAMED' | 'CORE_REGISTER'
}

/**
 * The CGST Act, 2017 provision register.
 *
 * Headings are recorded so the library can be navigated and cross-referenced.
 * The operative statutory wording is deliberately absent: `source_text_status`
 * stays `PENDING_INGESTION` until the text is captured from India Code or the
 * CBIC portal, because the specification forbids fabricating legal wording.
 * Chapter assignment is recorded only where the boundary is unambiguous.
 */
export const CGST_SECTIONS: SectionSeed[] = [
  { number: '1', heading: 'Short title, extent and commencement', act: 'CGST Act, 2017', chapter: 'Chapter I — Preliminary', provenance: 'CORE_REGISTER' },
  { number: '2', heading: 'Definitions', act: 'CGST Act, 2017', chapter: 'Chapter I — Preliminary', provenance: 'CORE_REGISTER' },
  { number: '3', heading: 'Appointment of officers', act: 'CGST Act, 2017', chapter: 'Chapter II — Administration', provenance: 'CORE_REGISTER' },
  { number: '4', heading: 'Appointment of President and Members of the Appellate Tribunal', act: 'CGST Act, 2017', chapter: 'Chapter II — Administration', provenance: 'CORE_REGISTER' },
  { number: '5', heading: 'Powers of officers', act: 'CGST Act, 2017', chapter: 'Chapter II — Administration', provenance: 'CORE_REGISTER' },
  { number: '6', heading: 'Authorisation of officers', act: 'CGST Act, 2017', chapter: 'Chapter II — Administration', provenance: 'CORE_REGISTER' },
  { number: '7', heading: 'Scope of supply', act: 'CGST Act, 2017', chapter: 'Chapter III — Levy and Collection', provenance: 'CORE_REGISTER' },
  { number: '8', heading: 'Composite supply and mixed supply', act: 'CGST Act, 2017', chapter: 'Chapter III — Levy and Collection', provenance: 'CORE_REGISTER' },
  { number: '9', heading: 'Levy and collection of tax', act: 'CGST Act, 2017', chapter: 'Chapter III — Levy and Collection', provenance: 'CORE_REGISTER' },
  { number: '10', heading: 'Levy and collection of tax in certain cases (composition)', act: 'CGST Act, 2017', chapter: 'Chapter III — Levy and Collection', provenance: 'CORE_REGISTER' },
  { number: '11', heading: 'Exemption from tax', act: 'CGST Act, 2017', chapter: 'Chapter III — Levy and Collection', provenance: 'CORE_REGISTER' },
  { number: '12', heading: 'Time of supply of goods', act: 'CGST Act, 2017', chapter: 'Chapter IV — Time and Value of Supply', provenance: 'CORE_REGISTER' },
  { number: '13', heading: 'Time of supply of services', act: 'CGST Act, 2017', chapter: 'Chapter IV — Time and Value of Supply', provenance: 'CORE_REGISTER' },
  { number: '14', heading: 'Change in rate of tax in respect of supply of goods or services', act: 'CGST Act, 2017', chapter: 'Chapter IV — Time and Value of Supply', provenance: 'CORE_REGISTER' },
  { number: '15', heading: 'Value of taxable supply', act: 'CGST Act, 2017', chapter: 'Chapter IV — Time and Value of Supply', provenance: 'CORE_REGISTER' },
  { number: '16', heading: 'Eligibility and conditions for taking input tax credit', act: 'CGST Act, 2017', chapter: 'Chapter V — Input Tax Credit', provenance: 'BLUEPRINT_NAMED' },
  { number: '17', heading: 'Apportionment of credit and blocked credits', act: 'CGST Act, 2017', chapter: 'Chapter V — Input Tax Credit', provenance: 'BLUEPRINT_NAMED' },
  { number: '18', heading: 'Availability of credit in special circumstances', act: 'CGST Act, 2017', chapter: 'Chapter V — Input Tax Credit', provenance: 'BLUEPRINT_NAMED' },
  { number: '19', heading: 'Taking of input tax credit in respect of inputs and capital goods sent for job work', act: 'CGST Act, 2017', chapter: 'Chapter V — Input Tax Credit', provenance: 'CORE_REGISTER' },
  { number: '20', heading: 'Manner of distribution of credit by Input Service Distributor', act: 'CGST Act, 2017', chapter: 'Chapter V — Input Tax Credit', provenance: 'CORE_REGISTER' },
  { number: '21', heading: 'Conditions and restrictions in respect of distribution of credit by Input Service Distributor', act: 'CGST Act, 2017', chapter: 'Chapter V — Input Tax Credit', provenance: 'CORE_REGISTER' },
  { number: '22', heading: 'Persons liable for registration', act: 'CGST Act, 2017', chapter: 'Chapter VI — Registration', provenance: 'CORE_REGISTER' },
  { number: '23', heading: 'Exemption from registration', act: 'CGST Act, 2017', chapter: 'Chapter VI — Registration', provenance: 'CORE_REGISTER' },
  { number: '24', heading: 'Compulsory registration in certain cases', act: 'CGST Act, 2017', chapter: 'Chapter VI — Registration', provenance: 'CORE_REGISTER' },
  { number: '25', heading: 'Procedure for registration', act: 'CGST Act, 2017', chapter: 'Chapter VI — Registration', provenance: 'CORE_REGISTER' },
  { number: '26', heading: 'GSTIN', act: 'CGST Act, 2017', chapter: 'Chapter VI — Registration', provenance: 'CORE_REGISTER' },
  { number: '27', heading: 'Amendment of registration', act: 'CGST Act, 2017', chapter: 'Chapter VI — Registration', provenance: 'CORE_REGISTER' },
  { number: '28', heading: 'Information to be furnished', act: 'CGST Act, 2017', chapter: 'Chapter VI — Registration', provenance: 'CORE_REGISTER' },
  { number: '29', heading: 'Cancellation or suspension of registration', act: 'CGST Act, 2017', chapter: 'Chapter VI — Registration', provenance: 'BLUEPRINT_NAMED' },
  { number: '30', heading: 'Revocation of cancellation of registration', act: 'CGST Act, 2017', chapter: 'Chapter VI — Registration', provenance: 'CORE_REGISTER' },
  { number: '31', heading: 'Tax invoice', act: 'CGST Act, 2017', chapter: 'Chapter VII — Tax Invoice, Credit and Debit Notes', provenance: 'BLUEPRINT_NAMED' },
  { number: '32', heading: 'Bill of supply', act: 'CGST Act, 2017', chapter: 'Chapter VII — Tax Invoice, Credit and Debit Notes', provenance: 'CORE_REGISTER' },
  { number: '33', heading: 'Amount of tax indicated in invoice', act: 'CGST Act, 2017', chapter: 'Chapter VII — Tax Invoice, Credit and Debit Notes', provenance: 'CORE_REGISTER' },
  { number: '34', heading: 'Credit and debit notes', act: 'CGST Act, 2017', chapter: 'Chapter VII — Tax Invoice, Credit and Debit Notes', provenance: 'CORE_REGISTER' },
  { number: '35', heading: 'Accounts and records', act: 'CGST Act, 2017', chapter: 'Chapter VIII — Accounts and Records', provenance: 'CORE_REGISTER' },
  { number: '36', heading: 'Period of retention of accounts', act: 'CGST Act, 2017', chapter: 'Chapter VIII — Accounts and Records', provenance: 'CORE_REGISTER' },
  { number: '37', heading: 'Furnishing details of outward supplies', act: 'CGST Act, 2017', chapter: 'Chapter IX — Returns', provenance: 'BLUEPRINT_NAMED' },
  { number: '38', heading: 'Furnishing details of inward supplies', act: 'CGST Act, 2017', chapter: 'Chapter IX — Returns', provenance: 'CORE_REGISTER' },
  { number: '39', heading: 'Furnishing of returns', act: 'CGST Act, 2017', chapter: 'Chapter IX — Returns', provenance: 'BLUEPRINT_NAMED' },
  { number: '40', heading: 'First return', act: 'CGST Act, 2017', chapter: 'Chapter IX — Returns', provenance: 'CORE_REGISTER' },
  { number: '41', heading: 'Claim of input tax credit and provisional acceptance thereof', act: 'CGST Act, 2017', chapter: 'Chapter IX — Returns', provenance: 'CORE_REGISTER' },
  { number: '44', heading: 'Annual return', act: 'CGST Act, 2017', chapter: 'Chapter IX — Returns', provenance: 'CORE_REGISTER' },
  { number: '45', heading: 'Final return', act: 'CGST Act, 2017', chapter: 'Chapter IX — Returns', provenance: 'CORE_REGISTER' },
  { number: '46', heading: 'Notice to return defaulters', act: 'CGST Act, 2017', chapter: 'Chapter IX — Returns', provenance: 'CORE_REGISTER' },
  { number: '47', heading: 'Late fee', act: 'CGST Act, 2017', chapter: 'Chapter IX — Returns', provenance: 'CORE_REGISTER' },
  { number: '48', heading: 'Agents', act: 'CGST Act, 2017', chapter: 'Chapter IX — Returns', provenance: 'CORE_REGISTER' },
  { number: '49', heading: 'Payment of tax', act: 'CGST Act, 2017', chapter: 'Chapter X — Payment of Tax', provenance: 'CORE_REGISTER' },
  { number: '50', heading: 'Interest on delayed payment of tax', act: 'CGST Act, 2017', chapter: 'Chapter X — Payment of Tax', provenance: 'BLUEPRINT_NAMED' },
  { number: '51', heading: 'Tax deducted at source', act: 'CGST Act, 2017', chapter: 'Chapter X — Payment of Tax', provenance: 'CORE_REGISTER' },
  { number: '52', heading: 'Tax collected at source', act: 'CGST Act, 2017', chapter: 'Chapter X — Payment of Tax', provenance: 'CORE_REGISTER' },
  { number: '53', heading: 'Interest on delayed payment of tax collected at source', act: 'CGST Act, 2017', chapter: 'Chapter X — Payment of Tax', provenance: 'CORE_REGISTER' },
  { number: '54', heading: 'Refunds', act: 'CGST Act, 2017', chapter: 'Chapter XI — Refunds', provenance: 'BLUEPRINT_NAMED' },
  { number: '55', heading: 'Refund in certain cases', act: 'CGST Act, 2017', chapter: 'Chapter XI — Refunds', provenance: 'CORE_REGISTER' },
  { number: '56', heading: 'Refund of unutilised input tax credit in special economic zones', act: 'CGST Act, 2017', chapter: 'Chapter XI — Refunds', provenance: 'CORE_REGISTER' },
  { number: '57', heading: 'Consumer Welfare Fund', act: 'CGST Act, 2017', chapter: 'Chapter XI — Refunds', provenance: 'CORE_REGISTER' },
  { number: '58', heading: 'Utilisation of Fund', act: 'CGST Act, 2017', chapter: 'Chapter XI — Refunds', provenance: 'CORE_REGISTER' },
  { number: '59', heading: 'Provisional assessment', act: 'CGST Act, 2017', chapter: 'Chapter XII — Assessment and Audit', provenance: 'CORE_REGISTER' },
  { number: '60', heading: 'Summary assessment in certain special cases', act: 'CGST Act, 2017', chapter: 'Chapter XII — Assessment and Audit', provenance: 'CORE_REGISTER' },
  { number: '61', heading: 'Scrutiny of returns', act: 'CGST Act, 2017', chapter: 'Chapter XII — Assessment and Audit', provenance: 'BLUEPRINT_NAMED' },
  { number: '62', heading: 'Assessment of unregistered persons', act: 'CGST Act, 2017', chapter: 'Chapter XII — Assessment and Audit', provenance: 'BLUEPRINT_NAMED' },
  { number: '63', heading: 'Assessment of non-filers of returns', act: 'CGST Act, 2017', chapter: 'Chapter XII — Assessment and Audit', provenance: 'BLUEPRINT_NAMED' },
  { number: '65', heading: 'Audit by tax authorities', act: 'CGST Act, 2017', chapter: 'Chapter XII — Assessment and Audit', provenance: 'BLUEPRINT_NAMED' },
  { number: '66', heading: 'Special audit', act: 'CGST Act, 2017', chapter: 'Chapter XII — Assessment and Audit', provenance: 'CORE_REGISTER' },
  { number: '67', heading: 'Inspection, search and seizure', act: 'CGST Act, 2017', chapter: 'Chapter XIII — Inspection, Search, Seizure and Arrest', provenance: 'CORE_REGISTER' },
  { number: '68', heading: 'Inspection of goods in movement', act: 'CGST Act, 2017', chapter: 'Chapter XIII — Inspection, Search, Seizure and Arrest', provenance: 'CORE_REGISTER' },
  { number: '69', heading: 'Arrest', act: 'CGST Act, 2017', chapter: 'Chapter XIII — Inspection, Search, Seizure and Arrest', provenance: 'CORE_REGISTER' },
  { number: '70', heading: 'Summoning', act: 'CGST Act, 2017', chapter: 'Chapter XIII — Inspection, Search, Seizure and Arrest', provenance: 'CORE_REGISTER' },
  { number: '71', heading: 'Access to business premises', act: 'CGST Act, 2017', chapter: 'Chapter XIII — Inspection, Search, Seizure and Arrest', provenance: 'CORE_REGISTER' },
  { number: '72', heading: 'Liability in certain cases', act: 'CGST Act, 2017', chapter: 'Chapter XIV — Liability to Pay in Certain Cases', provenance: 'CORE_REGISTER' },
  { number: '73', heading: 'Determination of tax not paid or short paid or erroneously refunded or input tax credit wrongly availed or utilised for reasons other than fraud or any wilful misstatement or suppression of facts', act: 'CGST Act, 2017', chapter: 'Chapter XIV — Liability to Pay in Certain Cases', provenance: 'BLUEPRINT_NAMED' },
  { number: '74', heading: 'Determination of tax not paid or short paid or erroneously refunded or input tax credit wrongly availed or utilised by reason of fraud or any wilful misstatement or suppression of facts', act: 'CGST Act, 2017', chapter: 'Chapter XIV — Liability to Pay in Certain Cases', provenance: 'BLUEPRINT_NAMED' },
  { number: '74A', heading: 'Determination of tax for relevant periods under the amended framework', act: 'CGST Act, 2017', chapter: 'Chapter XIV — Liability to Pay in Certain Cases', provenance: 'BLUEPRINT_NAMED' },
  { number: '75', heading: 'General provisions relating to determination of tax', act: 'CGST Act, 2017', chapter: 'Chapter XIV — Liability to Pay in Certain Cases', provenance: 'CORE_REGISTER' },
  { number: '76', heading: 'Tax collected but not paid to Government', act: 'CGST Act, 2017', chapter: 'Chapter XIV — Liability to Pay in Certain Cases', provenance: 'CORE_REGISTER' },
  { number: '77', heading: 'Recovery of tax', act: 'CGST Act, 2017', chapter: 'Chapter XIV — Liability to Pay in Certain Cases', provenance: 'CORE_REGISTER' },
  { number: '78', heading: 'Initiation of recovery proceedings', act: 'CGST Act, 2017', chapter: 'Chapter XIV — Liability to Pay in Certain Cases', provenance: 'CORE_REGISTER' },
  { number: '79', heading: 'Recovery of tax', act: 'CGST Act, 2017', chapter: 'Chapter XIV — Liability to Pay in Certain Cases', provenance: 'CORE_REGISTER' },
  { number: '80', heading: 'Payment of tax and other amount in instalments', act: 'CGST Act, 2017', chapter: 'Chapter XIV — Liability to Pay in Certain Cases', provenance: 'CORE_REGISTER' },
  { number: '81', heading: 'Transfer of property by taxable person after notice to be void in certain cases', act: 'CGST Act, 2017', chapter: 'Chapter XV — Demand and Recovery', provenance: 'CORE_REGISTER' },
  { number: '82', heading: 'Tax to be a first charge on property', act: 'CGST Act, 2017', chapter: 'Chapter XV — Demand and Recovery', provenance: 'CORE_REGISTER' },
  { number: '83', heading: 'Provisional attachment to protect revenue in certain cases', act: 'CGST Act, 2017', chapter: 'Chapter XV — Demand and Recovery', provenance: 'CORE_REGISTER' },
  { number: '84', heading: 'Publication of information', act: 'CGST Act, 2017', chapter: 'Chapter XV — Demand and Recovery', provenance: 'CORE_REGISTER' },
  { number: '95', heading: 'Definitions (advance ruling)', act: 'CGST Act, 2017', chapter: 'Chapter XVII — Advance Ruling', provenance: 'CORE_REGISTER' },
  { number: '96', heading: 'Composition of Authority for Advance Ruling', act: 'CGST Act, 2017', chapter: 'Chapter XVII — Advance Ruling', provenance: 'CORE_REGISTER' },
  { number: '97', heading: 'Application for advance ruling', act: 'CGST Act, 2017', chapter: 'Chapter XVII — Advance Ruling', provenance: 'CORE_REGISTER' },
  { number: '98', heading: 'Procedure on receipt of application', act: 'CGST Act, 2017', chapter: 'Chapter XVII — Advance Ruling', provenance: 'CORE_REGISTER' },
  { number: '99', heading: 'Constitution of Appellate Authority for Advance Ruling', act: 'CGST Act, 2017', chapter: 'Chapter XVII — Advance Ruling', provenance: 'CORE_REGISTER' },
  { number: '100', heading: 'Appeal to the Appellate Authority for Advance Ruling', act: 'CGST Act, 2017', chapter: 'Chapter XVII — Advance Ruling', provenance: 'CORE_REGISTER' },
  { number: '101', heading: 'Rectification of advance ruling', act: 'CGST Act, 2017', chapter: 'Chapter XVII — Advance Ruling', provenance: 'CORE_REGISTER' },
  { number: '102', heading: 'Powers of Appellate Authority for Advance Ruling', act: 'CGST Act, 2017', chapter: 'Chapter XVII — Advance Ruling', provenance: 'CORE_REGISTER' },
  { number: '103', heading: 'Advance ruling to be binding', act: 'CGST Act, 2017', chapter: 'Chapter XVII — Advance Ruling', provenance: 'CORE_REGISTER' },
  { number: '104', heading: 'Circumstances in which advance ruling to be void', act: 'CGST Act, 2017', chapter: 'Chapter XVII — Advance Ruling', provenance: 'CORE_REGISTER' },
  { number: '105', heading: 'Constitution of Appellate Authority', act: 'CGST Act, 2017', chapter: 'Chapter XVIII — Appeals and Revision', provenance: 'CORE_REGISTER' },
  { number: '106', heading: 'Constitution of Appellate Tribunal', act: 'CGST Act, 2017', chapter: 'Chapter XVIII — Appeals and Revision', provenance: 'CORE_REGISTER' },
  { number: '107', heading: 'Appeals to Appellate Authority', act: 'CGST Act, 2017', chapter: 'Chapter XVIII — Appeals and Revision', provenance: 'BLUEPRINT_NAMED' },
  { number: '108', heading: 'Powers of Appellate Authority', act: 'CGST Act, 2017', chapter: 'Chapter XVIII — Appeals and Revision', provenance: 'CORE_REGISTER' },
  { number: '109', heading: 'Procedure of Appellate Authority', act: 'CGST Act, 2017', chapter: 'Chapter XVIII — Appeals and Revision', provenance: 'CORE_REGISTER' },
  { number: '110', heading: 'Powers of Appellate Tribunal', act: 'CGST Act, 2017', chapter: 'Chapter XVIII — Appeals and Revision', provenance: 'CORE_REGISTER' },
  { number: '111', heading: 'Procedure of Appellate Tribunal', act: 'CGST Act, 2017', chapter: 'Chapter XVIII — Appeals and Revision', provenance: 'CORE_REGISTER' },
  { number: '112', heading: 'Appeals to Appellate Tribunal', act: 'CGST Act, 2017', chapter: 'Chapter XVIII — Appeals and Revision', provenance: 'BLUEPRINT_NAMED' },
  { number: '114', heading: 'Interest on delayed payment of tax in appellate proceedings', act: 'CGST Act, 2017', chapter: 'Chapter XVIII — Appeals and Revision', provenance: 'CORE_REGISTER' },
  { number: '116', heading: 'Appearance by authorised representative', act: 'CGST Act, 2017', chapter: 'Chapter XVIII — Appeals and Revision', provenance: 'CORE_REGISTER' },
  { number: '117', heading: 'Appeal to High Court', act: 'CGST Act, 2017', chapter: 'Chapter XVIII — Appeals and Revision', provenance: 'CORE_REGISTER' },
  { number: '118', heading: 'Appeal to Supreme Court', act: 'CGST Act, 2017', chapter: 'Chapter XVIII — Appeals and Revision', provenance: 'CORE_REGISTER' },
  { number: '119', heading: 'Power of Government to issue instructions', act: 'CGST Act, 2017', chapter: 'Chapter XVIII — Appeals and Revision', provenance: 'CORE_REGISTER' },
  { number: '121', heading: 'Bar of jurisdiction of civil courts', act: 'CGST Act, 2017', chapter: 'Chapter XVIII — Appeals and Revision', provenance: 'CORE_REGISTER' },
  { number: '122', heading: 'Penalties', act: 'CGST Act, 2017', chapter: 'Chapter XIX — Offences and Penalties', provenance: 'BLUEPRINT_NAMED' },
  { number: '123', heading: 'Power to impose penalty in lieu of prosecution', act: 'CGST Act, 2017', chapter: 'Chapter XIX — Offences and Penalties', provenance: 'CORE_REGISTER' },
  { number: '125', heading: 'Persons deemed to be public servants', act: 'CGST Act, 2017', chapter: 'Chapter XIX — Offences and Penalties', provenance: 'CORE_REGISTER' },
  { number: '126', heading: 'Protection of action taken in good faith', act: 'CGST Act, 2017', chapter: 'Chapter XIX — Offences and Penalties', provenance: 'CORE_REGISTER' },
  { number: '127', heading: 'Power of adjudicating authority', act: 'CGST Act, 2017', chapter: 'Chapter XIX — Offences and Penalties', provenance: 'CORE_REGISTER' },
  { number: '128', heading: 'Power to exempt', act: 'CGST Act, 2017', chapter: 'Chapter XIX — Offences and Penalties', provenance: 'CORE_REGISTER' },
  { number: '129', heading: 'Detention, seizure and release of goods and conveyances in transit', act: 'CGST Act, 2017', chapter: 'Chapter XIX — Offences and Penalties', provenance: 'BLUEPRINT_NAMED' },
  { number: '130', heading: 'Confiscation of goods or conveyances and levy of penalty', act: 'CGST Act, 2017', chapter: 'Chapter XIX — Offences and Penalties', provenance: 'CORE_REGISTER' },
  { number: '131', heading: 'Confiscation of conveyances', act: 'CGST Act, 2017', chapter: 'Chapter XIX — Offences and Penalties', provenance: 'CORE_REGISTER' },
  { number: '132', heading: 'Offences and prosecution', act: 'CGST Act, 2017', chapter: 'Chapter XX — Prosecution and Compounding', provenance: 'BLUEPRINT_NAMED' },
  { number: '138', heading: 'Compounding of offences', act: 'CGST Act, 2017', chapter: 'Chapter XX — Prosecution and Compounding', provenance: 'CORE_REGISTER' },
  { number: '140', heading: 'Transitional arrangements for input tax credit', act: 'CGST Act, 2017', chapter: null, provenance: 'CORE_REGISTER' },
  { number: '141', heading: 'Transitional arrangements for goods sent on approval basis', act: 'CGST Act, 2017', chapter: null, provenance: 'CORE_REGISTER' },
  { number: '142', heading: 'Miscellaneous transitional provisions', act: 'CGST Act, 2017', chapter: null, provenance: 'CORE_REGISTER' },
  { number: '143', heading: 'Power to make rules', act: 'CGST Act, 2017', chapter: null, provenance: 'CORE_REGISTER' },
  { number: '146', heading: 'Common portal', act: 'CGST Act, 2017', chapter: null, provenance: 'CORE_REGISTER' },
  { number: '147', heading: 'Deemed exports', act: 'CGST Act, 2017', chapter: null, provenance: 'CORE_REGISTER' },
  { number: '149', heading: 'Date of filing of returns and other documents', act: 'CGST Act, 2017', chapter: null, provenance: 'CORE_REGISTER' },
  { number: '151', heading: 'Power to collect statistics', act: 'CGST Act, 2017', chapter: null, provenance: 'CORE_REGISTER' },
  { number: '168', heading: 'Power to issue instructions', act: 'CGST Act, 2017', chapter: null, provenance: 'CORE_REGISTER' },
  { number: '168A', heading: 'Power to make rules', act: 'CGST Act, 2017', chapter: null, provenance: 'CORE_REGISTER' },
  { number: '169', heading: 'Service of decision, order or summons', act: 'CGST Act, 2017', chapter: null, provenance: 'CORE_REGISTER' },
  { number: '170', heading: 'Power to take samples', act: 'CGST Act, 2017', chapter: null, provenance: 'CORE_REGISTER' },
  { number: '171', heading: 'Anti-profiteering', act: 'CGST Act, 2017', chapter: null, provenance: 'CORE_REGISTER' },
  { number: '174', heading: 'Repeal and savings', act: 'CGST Act, 2017', chapter: null, provenance: 'CORE_REGISTER' },
]

/** Statutory text has not been ingested; the engine surfaces this rather than inventing wording. */
export const SOURCE_TEXT_STATUS = ['PENDING_INGESTION', 'INGESTED_UNVERIFIED', 'SOURCE_VERIFIED', 'LEGAL_REVIEWED'] as const

// ------------------------------------------------------------------ rate schedule

export type RateSeed = {
  code: string
  codeType: 'HSN' | 'SAC'
  description: string
  parentCode: string | null
  cgst: number
  sgst: number
  igst: number
  cess: number
  exemptionType: string | null
  /** Notification No. 1/2017-Central Tax (Rate), dated 28 June 2017, as amended. */
  source: string
}

/**
 * The rate schedule the calculation engine resolves against.
 *
 * Every row carries the instrument it comes from. Rates are stored as
 * percentages with four decimal places and are never floating-point rounded in
 * the engine — see `ROUNDING_POLICIES`.
 */
export const RATE_SCHEDULE: RateSeed[] = [
  { code: '0701', codeType: 'HSN', description: 'Potatoes, fresh or chilled', parentCode: '07', cgst: 0, sgst: 0, igst: 0, cess: 0, exemptionType: 'NIL_RATED', source: 'Notification No. 1/2017-Central Tax (Rate), dated 28.06.2017' },
  { code: '0702', codeType: 'HSN', description: 'Tomatoes, fresh or chilled', parentCode: '07', cgst: 0, sgst: 0, igst: 0, cess: 0, exemptionType: 'NIL_RATED', source: 'Notification No. 1/2017-Central Tax (Rate), dated 28.06.2017' },
  { code: '0703', codeType: 'HSN', description: 'Onions, shallots, garlic, fresh or chilled', parentCode: '07', cgst: 0, sgst: 0, igst: 0, cess: 0, exemptionType: 'NIL_RATED', source: 'Notification No. 1/2017-Central Tax (Rate), dated 28.06.2017' },
  { code: '0407', codeType: 'HSN', description: 'Birds eggs, in shell, fresh', parentCode: '04', cgst: 0, sgst: 0, igst: 0, cess: 0, exemptionType: 'NIL_RATED', source: 'Notification No. 1/2017-Central Tax (Rate), dated 28.06.2017' },
  { code: '1006', codeType: 'HSN', description: 'Rice', parentCode: '10', cgst: 0, sgst: 0, igst: 0, cess: 0, exemptionType: 'NIL_RATED', source: 'Notification No. 1/2017-Central Tax (Rate), dated 28.06.2017' },
  { code: '1101', codeType: 'HSN', description: 'Wheat or meslin flour', parentCode: '11', cgst: 0, sgst: 0, igst: 0, cess: 0, exemptionType: 'NIL_RATED', source: 'Notification No. 1/2017-Central Tax (Rate), dated 28.06.2017' },
  { code: '4901', codeType: 'HSN', description: 'Printed books, including Braille books', parentCode: '49', cgst: 0, sgst: 0, igst: 0, cess: 0, exemptionType: 'NIL_RATED', source: 'Notification No. 1/2017-Central Tax (Rate), dated 28.06.2017' },
  { code: '9992', codeType: 'SAC', description: 'Support services to education — pre-primary to higher secondary', parentCode: '99', cgst: 0, sgst: 0, igst: 0, cess: 0, exemptionType: 'EXEMPT', source: 'Notification No. 12/2017-Central Tax (Rate), dated 28.06.2017' },

  { code: '0902', codeType: 'HSN', description: 'Tea, whether or not flavoured', parentCode: '09', cgst: 2.5, sgst: 2.5, igst: 5, cess: 0, exemptionType: null, source: 'Notification No. 1/2017-Central Tax (Rate), dated 28.06.2017' },
  { code: '1701', codeType: 'HSN', description: 'Cane or beet sugar and chemically pure sucrose, in solid form', parentCode: '17', cgst: 2.5, sgst: 2.5, igst: 5, cess: 0, exemptionType: null, source: 'Notification No. 1/2017-Central Tax (Rate), dated 28.06.2017' },
  { code: '1507', codeType: 'HSN', description: 'Soya-bean oil and its fractions, refined', parentCode: '15', cgst: 2.5, sgst: 2.5, igst: 5, cess: 0, exemptionType: null, source: 'Notification No. 1/2017-Central Tax (Rate), dated 28.06.2017' },
  { code: '1509', codeType: 'HSN', description: 'Olive oil and its fractions, refined', parentCode: '15', cgst: 2.5, sgst: 2.5, igst: 5, cess: 0, exemptionType: null, source: 'Notification No. 1/2017-Central Tax (Rate), dated 28.06.2017' },
  { code: '2501', codeType: 'HSN', description: 'Salt, including table salt and denatured salt', parentCode: '25', cgst: 2.5, sgst: 2.5, igst: 5, cess: 0, exemptionType: null, source: 'Notification No. 1/2017-Central Tax (Rate), dated 28.06.2017' },
  { code: '2701', codeType: 'HSN', description: 'Coal, briquettes and similar solid fuels', parentCode: '27', cgst: 2.5, sgst: 2.5, igst: 5, cess: 0, exemptionType: null, source: 'Notification No. 1/2017-Central Tax (Rate), dated 28.06.2017' },
  { code: '3004', codeType: 'HSN', description: 'Medicaments consisting of mixed or unmixed products for therapeutic uses', parentCode: '30', cgst: 2.5, sgst: 2.5, igst: 5, cess: 0, exemptionType: null, source: 'Notification No. 1/2017-Central Tax (Rate), dated 28.06.2017' },
  { code: '6403', codeType: 'HSN', description: 'Footwear with outer soles of rubber or plastics (value not exceeding ₹1,000 per pair)', parentCode: '64', cgst: 2.5, sgst: 2.5, igst: 5, cess: 0, exemptionType: 'CONDITIONAL', source: 'Notification No. 1/2017-Central Tax (Rate), dated 28.06.2017' },
  { code: '996511', codeType: 'SAC', description: 'Railway passenger transport service — air-conditioned coach', parentCode: '9965', cgst: 2.5, sgst: 2.5, igst: 5, cess: 0, exemptionType: null, source: 'Notification No. 11/2017-Central Tax (Rate), dated 28.06.2017' },

  { code: '2009', codeType: 'HSN', description: 'Fruit juices and vegetable juices, unfermented', parentCode: '20', cgst: 6, sgst: 6, igst: 12, cess: 0, exemptionType: null, source: 'Notification No. 1/2017-Central Tax (Rate), dated 28.06.2017' },
  { code: '6109', codeType: 'HSN', description: 'T-shirts, singlets and other vests, knitted (value exceeding ₹1,000 per piece)', parentCode: '61', cgst: 6, sgst: 6, igst: 12, cess: 0, exemptionType: 'CONDITIONAL', source: 'Notification No. 1/2017-Central Tax (Rate), dated 28.06.2017' },
  { code: '6203', codeType: 'HSN', description: 'Men suits, ensembles and trousers, not knitted (value exceeding ₹1,000 per piece)', parentCode: '62', cgst: 6, sgst: 6, igst: 12, cess: 0, exemptionType: 'CONDITIONAL', source: 'Notification No. 1/2017-Central Tax (Rate), dated 28.06.2017' },
  { code: '6404', codeType: 'HSN', description: 'Footwear with outer soles of rubber or textiles (value exceeding ₹1,000 per pair)', parentCode: '64', cgst: 6, sgst: 6, igst: 12, cess: 0, exemptionType: 'CONDITIONAL', source: 'Notification No. 1/2017-Central Tax (Rate), dated 28.06.2017' },
  { code: '996331', codeType: 'SAC', description: 'Hotel and accommodation services — declared tariff ₹1,001 to ₹2,500 per unit per day', parentCode: '9963', cgst: 6, sgst: 6, igst: 12, cess: 0, exemptionType: 'CONDITIONAL', source: 'Notification No. 11/2017-Central Tax (Rate), dated 28.06.2017' },

  { code: '3304', codeType: 'HSN', description: 'Beauty or make-up preparations and skin care preparations', parentCode: '33', cgst: 9, sgst: 9, igst: 18, cess: 0, exemptionType: null, source: 'Notification No. 1/2017-Central Tax (Rate), dated 28.06.2017' },
  { code: '3923', codeType: 'HSN', description: 'Articles for the conveyance or packing of goods, of plastics', parentCode: '39', cgst: 9, sgst: 9, igst: 18, cess: 0, exemptionType: null, source: 'Notification No. 1/2017-Central Tax (Rate), dated 28.06.2017' },
  { code: '8418', codeType: 'HSN', description: 'Refrigerators, freezers and other refrigerating or freezing equipment', parentCode: '84', cgst: 9, sgst: 9, igst: 18, cess: 0, exemptionType: null, source: 'Notification No. 1/2017-Central Tax (Rate), dated 28.06.2017' },
  { code: '8471', codeType: 'HSN', description: 'Automatic data processing machines and units thereof', parentCode: '84', cgst: 9, sgst: 9, igst: 18, cess: 0, exemptionType: null, source: 'Notification No. 1/2017-Central Tax (Rate), dated 28.06.2017' },
  { code: '8517', codeType: 'HSN', description: 'Telephone sets, including smartphones and other cellular network handsets', parentCode: '85', cgst: 9, sgst: 9, igst: 18, cess: 0, exemptionType: null, source: 'Notification No. 1/2017-Central Tax (Rate), dated 28.06.2017' },
  { code: '997212', codeType: 'SAC', description: 'Rental or leasing services involving own or leased commercial property', parentCode: '9972', cgst: 9, sgst: 9, igst: 18, cess: 0, exemptionType: null, source: 'Notification No. 11/2017-Central Tax (Rate), dated 28.06.2017' },
  { code: '998314', codeType: 'SAC', description: 'Information technology design, development and consulting services', parentCode: '9983', cgst: 9, sgst: 9, igst: 18, cess: 0, exemptionType: null, source: 'Notification No. 11/2017-Central Tax (Rate), dated 28.06.2017' },
  { code: '998399', codeType: 'SAC', description: 'Other professional, technical and business services', parentCode: '9983', cgst: 9, sgst: 9, igst: 18, cess: 0, exemptionType: null, source: 'Notification No. 11/2017-Central Tax (Rate), dated 28.06.2017' },

  { code: '2202', codeType: 'HSN', description: 'Waters, including mineral waters and aerated waters, containing added sugar', parentCode: '22', cgst: 14, sgst: 14, igst: 28, cess: 12, exemptionType: null, source: 'Notification No. 1/2017-Central Tax (Rate) and No. 1/2017-Compensation Cess, dated 28.06.2017' },
  { code: '2401', codeType: 'HSN', description: 'Unmanufactured tobacco, tobacco refuse', parentCode: '24', cgst: 14, sgst: 14, igst: 28, cess: 65, exemptionType: null, source: 'Notification No. 1/2017-Central Tax (Rate) and No. 1/2017-Compensation Cess, dated 28.06.2017' },
  { code: '2402', codeType: 'HSN', description: 'Cigars, cheroots, cigarillos and cigarettes', parentCode: '24', cgst: 14, sgst: 14, igst: 28, cess: 36, exemptionType: null, source: 'Notification No. 1/2017-Central Tax (Rate) and No. 1/2017-Compensation Cess, dated 28.06.2017' },
  { code: '8703', codeType: 'HSN', description: 'Motor cars and other motor vehicles principally designed for the transport of persons', parentCode: '87', cgst: 14, sgst: 14, igst: 28, cess: 15, exemptionType: null, source: 'Notification No. 1/2017-Central Tax (Rate) and No. 1/2017-Compensation Cess, dated 28.06.2017' },
  { code: '8901', codeType: 'HSN', description: 'Yachts and other vessels for pleasure or sports', parentCode: '89', cgst: 14, sgst: 14, igst: 28, cess: 15, exemptionType: null, source: 'Notification No. 1/2017-Central Tax (Rate) and No. 1/2017-Compensation Cess, dated 28.06.2017' },
]

export const SUPPLY_TYPES = ['INTRA_STATE', 'INTER_STATE', 'IMPORT', 'EXPORT', 'SEZ', 'DEEMED_EXPORT'] as const
export const EXEMPTION_TYPES = ['NIL_RATED', 'EXEMPT', 'CONDITIONAL', 'ZERO_RATED', 'NON_TAXABLE'] as const
export const RATE_UNITS = ['PERCENT', 'PER_UNIT'] as const

// --------------------------------------------------------------- computation policy

/**
 * Spec §8.3 note 8 — every calculation is stored with its input snapshot,
 * rule version and rounding policy so it can be reproduced exactly.
 */
export const ROUNDING_POLICIES = ['ROUND_HALF_UP_TO_RUPEE', 'ROUND_HALF_UP_TO_PAISE', 'TRUNCATE_TO_RUPEE', 'NO_ROUNDING'] as const

/** Section 50 — interest on delayed payment of tax. */
export const INTEREST_RATES = {
  /** Normal delay in payment of tax, net cash liability basis. */
  delayedPaymentPercent: 18,
  /** Undue or excess claim of refund, or wrong availment or utilisation of ITC. */
  undueRefundPercent: 24,
  /** Delayed payment of tax collected at source. */
  delayedTcsPercent: 18,
  /** Section 114 — interest where an appeal is decided against the appellant. */
  appellatePercent: 18,
} as const

/** Section 47 — late fee for delayed returns, per day of delay. */
export const LATE_FEES = {
  gstr3bNormalPerDay: 50,
  gstr3bNilPerDay: 20,
  gstr1PerDay: 50,
  gstr1NilPerDay: 20,
  annualReturnPerDay: 200,
  /** Statutory caps as notified; the engine applies the lower of computed and capped. */
  gstr3bNormalCap: 10000,
  gstr3bNilCap: 1000,
  gstr1NormalCap: 10000,
  gstr1NilCap: 2000,
  annualReturnCap: 25000,
} as const

/** Section 107 / 112 / 117 / 118 — appeal pre-deposit percentages. */
export const PRE_DEPOSIT = {
  appellateAuthorityPercent: 10,
  appellateTribunalPercent: 20,
  highCourtPercent: 20,
  supremeCourtPercent: 20,
} as const

/**
 * Limitation periods. Section 73 (non-fraud) and Section 74 (fraud, wilful
 * misstatement or suppression) carry different windows; Section 74A applies to
 * the amended framework for the relevant periods.
 */
export const LIMITATION_RULES = [
  { key: 'S73_NORMAL_DEMAND', provision: 'Section 73', label: 'Demand — reasons other than fraud', years: 3, basis: 'Relevant date', noticeDays: 90, orderDays: 365 },
  { key: 'S74_FRAUD_DEMAND', provision: 'Section 74', label: 'Demand — fraud, wilful misstatement or suppression', years: 5, basis: 'Relevant date', noticeDays: 90, orderDays: 365 },
  { key: 'S74A_AMENDED_FRAMEWORK', provision: 'Section 74A', label: 'Determination of tax for relevant periods under the amended framework', years: 5, basis: 'Relevant date', noticeDays: 90, orderDays: 365 },
  { key: 'S107_APPEAL_AA', provision: 'Section 107', label: 'Appeal to Appellate Authority', years: 0, basis: 'Date of communication of the decision or order', noticeDays: 90, orderDays: 0, months: 3, extensionMonths: 1 },
  { key: 'S112_APPEAL_TRIBUNAL', provision: 'Section 112', label: 'Appeal to Appellate Tribunal', years: 0, basis: 'Date of communication of the appellate order', noticeDays: 90, orderDays: 0, months: 3, extensionMonths: 1 },
  { key: 'S117_APPEAL_HIGH_COURT', provision: 'Section 117', label: 'Appeal to High Court', years: 0, basis: 'Date of communication of the Tribunal order', noticeDays: 0, orderDays: 0, months: 6, extensionMonths: 0 },
  { key: 'S118_APPEAL_SUPREME_COURT', provision: 'Section 118', label: 'Appeal to Supreme Court', years: 0, basis: 'Date of communication of the High Court order', noticeDays: 0, orderDays: 0, months: 6, extensionMonths: 0 },
  { key: 'S54_REFUND_CLAIM', provision: 'Section 54', label: 'Refund application', years: 2, basis: 'Relevant date', noticeDays: 0, orderDays: 0 },
  { key: 'S30_REVOCATION', provision: 'Section 30', label: 'Revocation of cancellation of registration', years: 0, basis: 'Date of service of the cancellation order', noticeDays: 0, orderDays: 0, months: 3, extensionMonths: 1 },
] as const

/** Section 17(5) — the blocked-credit categories the ITC engine tests against. */
export const BLOCKED_CREDIT_CATEGORIES = [
  { key: 'MOTOR_VEHICLES', clause: 'Section 17(5)(a)', label: 'Motor vehicles for transportation of persons, seating capacity not more than thirteen persons', appliesWhen: 'Vehicle is not used for further supply of vehicles, transportation of passengers, or imparting training on driving' },
  { key: 'VESSELS_AIRCRAFT', clause: 'Section 17(5)(a)', label: 'Vessels and aircraft', appliesWhen: 'Not used for further supply of such vessels or aircraft, transportation of passengers, or imparting training' },
  { key: 'FOOD_BEVERAGES', clause: 'Section 17(5)(b)(i)', label: 'Food and beverages, outdoor catering, beauty treatment, health services, cosmetic and plastic surgery', appliesWhen: 'Not used for making an outward taxable supply of the same category or as an element of a taxable composite supply' },
  { key: 'MEMBERSHIP_CLUB', clause: 'Section 17(5)(b)(ii)', label: 'Membership of a club, health and fitness centre', appliesWhen: 'Always blocked unless covered by the statutory exception' },
  { key: 'RENT_A_CAB', clause: 'Section 17(5)(b)(iii)', label: 'Rent-a-cab, life insurance and health insurance', appliesWhen: 'Blocked unless the Government notifies it as obligatory, or it is used for an outward supply of the same category' },
  { key: 'TRAVEL_BENEFIT', clause: 'Section 17(5)(b)(iv)', label: 'Travel benefits extended to employees on vacation, such as leave or home travel concession', appliesWhen: 'Always blocked' },
  { key: 'WORKS_CONTRACT_BUILDING', clause: 'Section 17(5)(c)', label: 'Works contract services for construction of immovable property, other than plant and machinery', appliesWhen: 'Blocked when received from an unregistered person or used for further works contract supply' },
  { key: 'GOODS_FOR_IMMOVABLE', clause: 'Section 17(5)(d)', label: 'Goods or services received for construction of an immovable property on own account, other than plant and machinery', appliesWhen: 'Always blocked when capitalised' },
  { key: 'COMPOSITION', clause: 'Section 17(5)(e)', label: 'Goods or services received by a taxable person registered under the composition scheme', appliesWhen: 'Always blocked' },
  { key: 'PERSONAL_USE', clause: 'Section 17(5)(g)', label: 'Goods or services used for personal consumption', appliesWhen: 'Always blocked' },
  { key: 'LOST_STOLEN_DESTROYED', clause: 'Section 17(5)(h)', label: 'Goods lost, stolen, destroyed, written off or disposed of by way of gift or free samples', appliesWhen: 'Always blocked' },
  { key: 'FRAUD_REVERSAL', clause: 'Section 17(5)(i)', label: 'Tax paid in accordance with Sections 74, 129 and 130', appliesWhen: 'Always blocked' },
] as const

/** Section 16(2) — the conditions every ITC claim must satisfy. */
export const ITC_CONDITIONS = [
  { key: 'POSSESSION_OF_INVOICE', clause: 'Section 16(2)(a)', label: 'The recipient is in possession of a tax invoice or debit note issued by a registered supplier', evidence: 'Tax invoice / debit note' },
  { key: 'GOODS_OR_SERVICES_RECEIVED', clause: 'Section 16(2)(b)', label: 'The recipient has received the goods or services', evidence: 'Goods receipt note, delivery challan, service acceptance' },
  { key: 'TAX_PAID_TO_GOVERNMENT', clause: 'Section 16(2)(c)', label: 'The tax charged has actually been paid to the Government by the supplier', evidence: 'Supplier GSTR-3B payment record, GSTR-2B reflection' },
  { key: 'RETURN_FURNISHED', clause: 'Section 16(2)(d)', label: 'The recipient has furnished the return under Section 39', evidence: 'Filed GSTR-3B with acknowledgement' },
  { key: 'SUPPLIER_DETAILS_IN_2B', clause: 'Section 16(2)(aa)', label: 'The particulars of the invoice appear in the statement of inward supplies communicated to the recipient', evidence: 'GSTR-2B auto-drafted statement' },
  { key: 'NOT_BLOCKED_UNDER_17_5', clause: 'Section 16 read with Section 17(5)', label: 'The credit is not within a blocked-credit category', evidence: 'Blocked-credit assessment' },
  { key: 'TIME_LIMIT_OBSERVED', clause: 'Section 16(4)', label: 'The credit is claimed within the statutory time limit', evidence: 'Invoice date and return period comparison' },
  { key: 'PAYMENT_TO_SUPPLIER', clause: 'Section 16(2) proviso', label: 'Payment of the invoice value with tax has been made to the supplier within the statutory period', evidence: 'Bank statement, payment voucher' },
] as const

// ------------------------------------------------------------------ 100D framework

/** Blueprint §6.2 — 10 groups of 10 analytical dimensions. */
export const DIMENSION_GROUPS = [
  { group: 'Legal', dimensions: ['Act', 'Section', 'Rule', 'Schedule', 'Amendment', 'Notification', 'Circular', 'Order', 'Effective date', 'Interpretation'] },
  { group: 'Historical', dimensions: ['Pre-GST law', 'VAT', 'Sales tax', 'Excise', 'Service tax', 'CST', 'CENVAT', 'Transition', 'Repeal', 'Legacy liability'] },
  { group: 'Transaction', dimensions: ['Supplier', 'Recipient', 'Goods', 'Services', 'Invoice', 'Consideration', 'Time', 'Place', 'Valuation', 'Classification'] },
  { group: 'Tax calculation', dimensions: ['HSN', 'SAC', 'Rate', 'CGST', 'SGST', 'IGST', 'Cess', 'Exemption', 'Reverse charge', 'Interest'] },
  { group: 'ITC', dimensions: ['Eligibility', 'Conditions', 'Documents', 'Receipt', 'Payment', 'Supplier filing', 'GSTR-2B', 'Reversal', 'Blocked credit', 'Reclaim'] },
  { group: 'Compliance', dimensions: ['Registration', 'Invoicing', 'E-invoice', 'E-way bill', 'Returns', 'Payment', 'Reconciliation', 'Annual returns', 'Records', 'Deadlines'] },
  { group: 'Financial', dimensions: ['Tally ledger', 'Trial balance', 'Bank', 'Receivables', 'Payables', 'Cash flow', 'Turnover', 'Margins', 'Tax liability', 'Provisions'] },
  { group: 'Litigation', dimensions: ['Notice', 'Allegation', 'Evidence', 'Adjudication', 'Limitation', 'Hearing', 'Appeal', 'Pre-deposit', 'Precedent', 'Remedy'] },
  { group: 'State', dimensions: ['State Act', 'SGST notification', 'State rules', 'Jurisdiction', 'State circular', 'State court', 'Local procedure', 'Incentives', 'State rates', 'Historical VAT'] },
  { group: 'Intelligence', dimensions: ['Risk', 'Anomaly', 'Prediction', 'Scenario', 'Counterargument', 'Confidence', 'Impact', 'Benchmarking', 'Recommendations', 'Audit validation'] },
] as const

export const DIMENSION_STATUSES = ['No issue', 'Observation', 'Insufficient evidence', 'Data mismatch', 'Potential defect', 'Confirmed defect', 'Requires professional review', 'Not evaluated'] as const

/** Blueprint §6.1 — the intelligence maturity ladder. */
export const MATURITY_LEVELS = [
  { level: '1D', label: 'Basic legal lookup', description: 'Find a GST section and return its text.' },
  { level: '10D', label: 'Multi-factor legal analysis', description: 'Section, rule, notification, date, transaction, rate, exemption, jurisdiction, evidence and case law.' },
  { level: '25D', label: 'Cross-domain intelligence', description: 'GST, accounting, bank statements, income tax, company records and financial statements.' },
  { level: '50D', label: 'Predictive and comparative intelligence', description: 'Risk, anomalies, scenarios, historical changes, disputes and financial impact.' },
  { level: '75D', label: 'Multi-agent independent reasoning', description: 'Legal, tax, accounting, auditor, litigation and compliance agents independently examine the same issue.' },
  { level: '100D', label: 'Unified GST intelligence', description: '100 analytical dimensions, dependency graphs, counterfactual analysis, evidence-backed conclusions and human-approved actions.' },
] as const

// ------------------------------------------------------------------------ agents

/** Blueprint §6.3 — the 12 specialised reasoning agents. */
export const GST_AGENTS = [
  { key: 'legal_research', name: 'GST Legal Research Agent', focus: 'Act, section, rule and notification retrieval with authority hierarchy', dimensions: ['Act', 'Section', 'Rule', 'Notification', 'Circular', 'Order', 'Effective date', 'Interpretation'] },
  { key: 'historical_law', name: 'GST Historical Law Agent', focus: 'Pre-GST regimes, transition credit and legacy proceedings', dimensions: ['Pre-GST law', 'VAT', 'Sales tax', 'Excise', 'Service tax', 'CST', 'CENVAT', 'Transition', 'Repeal', 'Legacy liability'] },
  { key: 'rate_classification', name: 'GST Rate Classification Agent', focus: 'HSN/SAC resolution, rate schedules, exemptions and cess', dimensions: ['HSN', 'SAC', 'Rate', 'CGST', 'SGST', 'IGST', 'Cess', 'Exemption', 'Classification'] },
  { key: 'itc', name: 'GST ITC Agent', focus: 'Eligibility, conditions, reversals, blocked credit and reclaim', dimensions: ['Eligibility', 'Conditions', 'Documents', 'Receipt', 'Payment', 'Supplier filing', 'GSTR-2B', 'Reversal', 'Blocked credit', 'Reclaim'] },
  { key: 'return', name: 'GST Return Agent', focus: 'Forms, due dates, filing evidence and return validation', dimensions: ['Returns', 'Payment', 'Annual returns', 'Records', 'Deadlines', 'Registration'] },
  { key: 'accounting_reconciliation', name: 'GST Accounting Reconciliation Agent', focus: 'Books, purchase and sales registers, GSTR-1, 2B and 3B comparison', dimensions: ['Tally ledger', 'Trial balance', 'Bank', 'Receivables', 'Payables', 'Cash flow', 'Turnover', 'Margins', 'Tax liability', 'Provisions'] },
  { key: 'notice_litigation', name: 'GST Notice and Litigation Agent', focus: 'Notice classification, allegations, limitation and forum strategy', dimensions: ['Notice', 'Allegation', 'Evidence', 'Adjudication', 'Limitation', 'Hearing', 'Appeal', 'Pre-deposit', 'Remedy'] },
  { key: 'state_law', name: 'GST State Law Agent', focus: 'State Acts, SGST notifications, state rules and local procedure', dimensions: ['State Act', 'SGST notification', 'State rules', 'Jurisdiction', 'State circular', 'State court', 'Local procedure', 'Incentives', 'State rates', 'Historical VAT'] },
  { key: 'case_law', name: 'GST Case Law Research Agent', focus: 'Supreme Court, High Court, GSTAT and predecessor tribunal decisions', dimensions: ['Precedent', 'Interpretation', 'Counterargument'] },
  { key: 'risk_fraud', name: 'GST Risk and Fraud Detection Agent', focus: 'Anomalies, fake ITC patterns, exposure and scenario modelling', dimensions: ['Risk', 'Anomaly', 'Prediction', 'Scenario', 'Impact', 'Benchmarking'] },
  { key: 'auditor_validation', name: 'GST Auditor Validation Agent', focus: 'Missing evidence, test suites and professional review gating', dimensions: ['Audit validation', 'Recommendations', 'Confidence'] },
  { key: 'orchestrator', name: 'Chief GST Intelligence Orchestrator', focus: 'Consolidates agent conclusions and surfaces disagreement rather than averaging it', dimensions: ['Confidence', 'Counterargument', 'Recommendations'] },
] as const

// -------------------------------------------------------------------- MCP tools

/** Spec §11.2 — the MCP tool catalogue with its declared side effects. */
export const MCP_TOOLS = [
  { name: 'gst.search_law', purpose: 'Search Acts, rules and provisions', sideEffect: 'Read', guarded: false },
  { name: 'gst.get_provision', purpose: 'Retrieve provision and legal version', sideEffect: 'Read', guarded: false },
  { name: 'gst.get_law_as_of', purpose: 'Retrieve wording applicable on a date', sideEffect: 'Read', guarded: false },
  { name: 'gst.search_notifications', purpose: 'Search notifications', sideEffect: 'Read', guarded: false },
  { name: 'gst.search_circulars', purpose: 'Search circulars', sideEffect: 'Read', guarded: false },
  { name: 'gst.search_judgments', purpose: 'Search court and tribunal decisions', sideEffect: 'Read', guarded: false },
  { name: 'gst.get_jurisdiction_coverage', purpose: 'State and UT source coverage', sideEffect: 'Read', guarded: false },
  { name: 'gst.resolve_rate', purpose: 'Resolve classification and rate by date', sideEffect: 'Read/calculation', guarded: false },
  { name: 'gst.calculate_tax', purpose: 'Deterministic tax calculation', sideEffect: 'Calculation', guarded: false },
  { name: 'gst.analyse_itc', purpose: 'ITC eligibility and evidence analysis', sideEffect: 'Draft analysis', guarded: false },
  { name: 'gst.reconcile_gstr2b', purpose: 'Reconcile authorised company data', sideEffect: 'Analysis', guarded: false },
  { name: 'gst.analyse_notice', purpose: 'Extract and analyse a notice', sideEffect: 'Draft', guarded: false },
  { name: 'gst.research_remedy', purpose: 'Research procedural and legal remedies', sideEffect: 'Draft', guarded: false },
  { name: 'gst.compare_legal_versions', purpose: 'Compare historical and current law', sideEffect: 'Read', guarded: false },
  { name: 'gst.search_rag', purpose: 'Hybrid evidence retrieval', sideEffect: 'Read', guarded: false },
  { name: 'gst.get_graph_context', purpose: 'Retrieve related legal entities', sideEffect: 'Read', guarded: false },
  { name: 'gst.check_updates', purpose: 'Return update queue status', sideEffect: 'Read', guarded: false },
  { name: 'gst.create_research_draft', purpose: 'Create a research draft', sideEffect: 'Write draft', guarded: false },
  { name: 'gst.submit_for_review', purpose: 'Submit a draft for professional review', sideEffect: 'Workflow write', guarded: false },
  { name: 'gst.get_review_status', purpose: 'Review state and comments', sideEffect: 'Read', guarded: false },
  { name: 'gst.run_audit_checks', purpose: 'Run configured audit rules', sideEffect: 'Analysis', guarded: false },
  { name: 'gst.get_audit_findings', purpose: 'Retrieve authorised findings', sideEffect: 'Read', guarded: false },
  // Spec §11.2: these must never be exposed as unrestricted model tools.
  { name: 'gst.publish_legal_content', purpose: 'Publish an approved legal version to authoritative RAG', sideEffect: 'Publication write', guarded: true },
  { name: 'gst.file_return', purpose: 'File a GST return on the portal', sideEffect: 'Statutory filing', guarded: true },
  { name: 'gst.pay_tax', purpose: 'Pay tax through the portal', sideEffect: 'Payment', guarded: true },
  { name: 'gst.post_voucher', purpose: 'Post an accounting voucher', sideEffect: 'Ledger write', guarded: true },
] as const

// ------------------------------------------------------------------ vocabularies

export const DOCUMENT_KINDS = [
  'CONSTITUTION', 'ACT', 'AMENDMENT_ACT', 'RULES', 'RULE_AMENDMENT', 'NOTIFICATION',
  'CIRCULAR', 'ORDER', 'INSTRUCTION', 'GAZETTE', 'COUNCIL_RECOMMENDATION', 'PRESS_RELEASE',
  'JUDGMENT', 'TRIBUNAL_DECISION', 'ADVANCE_RULING', 'PORTAL_ADVISORY', 'FAQ', 'FORM',
  'COMMENTARY', 'COMPANY_DOCUMENT',
] as const

export const VERIFICATION_STATUSES = ['UNVERIFIED', 'SOURCE_VERIFIED', 'LEGAL_REVIEWED', 'REJECTED', 'SUPERSEDED'] as const
export const PUBLICATION_STATUSES = ['DRAFT', 'REVIEW', 'APPROVED', 'PUBLISHED', 'WITHDRAWN'] as const
export const LEGAL_EFFECTS = ['BINDING', 'BINDING_SUBJECT_TO_HIERARCHY', 'PERSUASIVE_ADMINISTRATIVE', 'NOT_OPERATIVE_UNTIL_IMPLEMENTED', 'TECHNICAL_GUIDANCE', 'PERSUASIVE_ONLY', 'REPEALED', 'SUPERSEDED'] as const

export const AMENDMENT_TYPES = ['INSERTION', 'SUBSTITUTION', 'OMISSION', 'REPEAL', 'COMMENCEMENT', 'RATE_CHANGE', 'EXEMPTION_CHANGE', 'CORRECTION_ERRATUM', 'RETROSPECTIVE'] as const
export const RELATIONSHIP_TYPES = ['IMPLEMENTS', 'AMENDS', 'SUPERSEDES', 'INTERPRETS', 'DEPENDS_ON', 'CROSS_REFERENCES', 'CONFLICTS_WITH', 'RULE_UNDER_ACT', 'NOTIFICATION_UNDER_RULE', 'JUDGMENT_ON_PROVISION', 'COUNCIL_RECOMMENDATION_FOR'] as const

export const PROVISION_TYPES = ['SECTION', 'SUB_SECTION', 'CLAUSE', 'PROVISO', 'EXPLANATION', 'RULE', 'SUB_RULE', 'SCHEDULE_ENTRY', 'NOTIFICATION_PARA', 'ARTICLE'] as const

/** Spec §10.4 — the update state machine. */
export const UPDATE_STATES = [
  'DISCOVERED', 'QUARANTINED', 'SOURCE_VERIFIED', 'PARSED', 'CLASSIFIED', 'DIFF_READY',
  'IMPACT_ANALYSIS', 'REVIEW_PENDING', 'APPROVED', 'PUBLISHED',
  'DUPLICATE', 'REJECTED', 'PARSER_FAILED', 'SOURCE_UNAVAILABLE', 'WITHDRAWN',
] as const

export const UPDATE_EVENT_TYPES = ['DISCOVERED', 'CHANGED', 'WITHDRAWN', 'REPLACED', 'COMMENCEMENT', 'ERRATUM'] as const
export const UPDATE_PRIORITIES = ['CRITICAL', 'HIGH', 'MEDIUM', 'INFORMATIONAL'] as const

export const REVIEW_TYPES = ['LEGAL_VERSION', 'RATE_CHANGE', 'AMENDMENT', 'RESEARCH_DRAFT', 'NOTICE_REPLY', 'AUDIT_FINDING', 'REMEDY_ADVICE'] as const
export const REVIEW_STATUSES = ['PENDING', 'ASSIGNED', 'IN_REVIEW', 'APPROVED', 'RETURNED', 'REJECTED', 'ESCALATED'] as const
export const REVIEW_DECISIONS = ['APPROVE', 'APPROVE_WITH_COMMENTS', 'RETURN_FOR_REVISION', 'REJECT', 'ESCALATE'] as const
export const RISK_LEVELS = ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'] as const

export const EXPERT_CATEGORIES = ['CHARTERED_ACCOUNTANT', 'TAX_ADVOCATE', 'COMPANY_SECRETARY', 'COST_ACCOUNTANT', 'FORMER_REVENUE_OFFICER', 'ACADEMIC'] as const
export const EXPERT_VERIFICATION = ['PENDING', 'VERIFIED', 'REJECTED', 'SUSPENDED'] as const

export const RAG_DOCUMENT_CLASSES = ['NATIONAL_LEGAL', 'STATE_LEGAL', 'JUDICIAL', 'TENANT_PRIVATE'] as const

export const KNOWLEDGE_ENTITY_TYPES = ['ACT', 'SECTION', 'RULE', 'NOTIFICATION', 'CIRCULAR', 'JUDGMENT', 'HSN', 'SAC', 'RATE', 'JURISDICTION', 'AUTHORITY', 'FORM', 'CONCEPT', 'REMEDY'] as const
export const KNOWLEDGE_RELATION_TYPES = ['HAS_SECTION', 'HAS_RULE', 'AMENDED_BY', 'INTERPRETED_BY', 'APPLIES_IN', 'CLASSIFIED_UNDER', 'TAXED_AT', 'REMEDY_FOR', 'CITED_BY', 'SUPERSEDES'] as const

export const RESEARCH_STATUSES = ['QUEUED', 'RETRIEVING', 'ANALYSING', 'COMPLETED', 'FAILED', 'REVIEW_PENDING'] as const

export const REGISTRATION_STATUSES = ['ACTIVE', 'SUSPENDED', 'CANCELLED', 'REVOKED', 'PENDING', 'MIGRATED'] as const

export const AUDIT_PROFILES = ['ITC_ELIGIBILITY', 'RATE_CLASSIFICATION', 'RETURN_CONSISTENCY', 'E_INVOICE_COMPLIANCE', 'E_WAY_BILL', 'TIME_OF_SUPPLY', 'VALUE_OF_SUPPLY', 'REVERSE_CHARGE', 'REFUND_ELIGIBILITY', 'TRANSITIONAL_CREDIT', 'FULL_SCOPE'] as const
export const FINDING_SEVERITIES = ['INFO', 'LOW', 'MEDIUM', 'HIGH', 'CRITICAL'] as const
export const FINDING_STATUSES = ['OPEN', 'ACKNOWLEDGED', 'IN_REMEDIATION', 'RESOLVED', 'DISPUTED', 'CLOSED'] as const

export const TASK_TYPES = ['GSTR-1', 'GSTR-3B', 'GSTR-9', 'GSTR-9C', 'GSTR-2B_RECONCILIATION', 'ITC_REVERSAL', 'REFUND_APPLICATION', 'NOTICE_REPLY', 'APPEAL_FILING', 'PRE_DEPOSIT', 'E_WAY_BILL_RENEWAL', 'REGISTRATION_AMENDMENT', 'AUDIT_RESPONSE'] as const
export const TASK_STATUSES = ['OPEN', 'IN_PROGRESS', 'BLOCKED', 'COMPLETED', 'OVERDUE', 'WAIVED'] as const

export const RECONCILIATION_STATUSES = ['MATCHED', 'MISMATCH_AMOUNT', 'MISMATCH_RATE', 'MISMATCH_HSN', 'MISSING_IN_2B', 'MISSING_IN_BOOKS', 'DUPLICATE', 'PENDING_SUPPLIER', 'RESOLVED'] as const

export const NOTICE_TYPES = ['SCRUTINY_S61', 'DEMAND_S73', 'DEMAND_S74', 'DEMAND_S74A', 'SHOW_CAUSE', 'SUMMONS_S70', 'INSPECTION_S67', 'SEIZURE_S129', 'PROVISIONAL_ATTACHMENT_S83', 'AUDIT_S65', 'SPECIAL_AUDIT_S66', 'ASSESSMENT_S62', 'ASSESSMENT_S63', 'REFUND_DEFICIENCY', 'CANCELLATION_S29', 'E_WAY_BILL_S129'] as const
export const NOTICE_STATUSES = ['RECEIVED', 'UNDER_ANALYSIS', 'DRAFT_REPLY', 'REVIEW_PENDING', 'REPLIED', 'ADJUDICATED', 'APPEALED', 'CLOSED'] as const

export const APPEAL_FORUMS = ['ADJUDICATING_AUTHORITY', 'APPELLATE_AUTHORITY_S107', 'APPELLATE_TRIBUNAL_S112', 'HIGH_COURT_S117', 'SUPREME_COURT_S118', 'REVISION_S108', 'WRIT_JURISDICTION'] as const
export const APPEAL_STATUSES = ['DRAFT', 'FILED', 'ADMITTED', 'HEARING_SCHEDULED', 'ARGUED', 'ALLOWED', 'DISMISSED', 'REMITTED', 'WITHDRAWN'] as const

export const COURT_TIERS = ['SUPREME_COURT', 'HIGH_COURT', 'GST_APPELLATE_TRIBUNAL', 'CESTAT_PREDECESSOR', 'ITAT_PREDECESSOR', 'AUTHORITY_FOR_ADVANCE_RULING', 'APPELLATE_AUTHORITY_FOR_ADVANCE_RULING'] as const

export const REMEDY_CATEGORIES = ['RECTIFICATION', 'REPLY_TO_NOTICE', 'REVERSAL_AND_PAYMENT', 'SUPPLIER_RECONCILIATION', 'REVOCATION', 'APPEAL', 'REVISION', 'WRIT', 'REFUND_CLAIM', 'CLASSIFICATION_CORRECTION', 'COMPOUNDING', 'PRE_DEPOSIT'] as const

/** Blueprint §7.1 — the problem → intelligence response remedy catalogue. */
export const REMEDY_CATALOGUE = [
  { problem: 'Wrong GST rate', response: 'Classification review and correction options', category: 'CLASSIFICATION_CORRECTION', provisions: ['Section 15', 'Section 73', 'Section 74'], forum: 'ADJUDICATING_AUTHORITY' },
  { problem: 'Excess ITC claimed', response: 'Reversal, payment and interest analysis', category: 'REVERSAL_AND_PAYMENT', provisions: ['Section 16', 'Section 17(5)', 'Section 50'], forum: 'ADJUDICATING_AUTHORITY' },
  { problem: 'ITC mismatch', response: 'Supplier reconciliation and evidence checklist', category: 'SUPPLIER_RECONCILIATION', provisions: ['Section 16(2)(aa)', 'Section 41'], forum: 'ADJUDICATING_AUTHORITY' },
  { problem: 'Delayed GST return', response: 'Applicable late fee and interest analysis', category: 'RECTIFICATION', provisions: ['Section 47', 'Section 50'], forum: 'ADJUDICATING_AUTHORITY' },
  { problem: 'Wrong tax head', response: 'Determine whether a statutory adjustment or refund route applies', category: 'REFUND_CLAIM', provisions: ['Section 54', 'Section 76', 'Section 77'], forum: 'ADJUDICATING_AUTHORITY' },
  { problem: 'GST registration cancellation', response: 'Analyse revocation eligibility and appeal remedies', category: 'REVOCATION', provisions: ['Section 29', 'Section 30', 'Section 107'], forum: 'APPELLATE_AUTHORITY_S107' },
  { problem: 'GST demand notice', response: 'Analyse grounds, time limits and response options', category: 'REPLY_TO_NOTICE', provisions: ['Section 73', 'Section 74', 'Section 74A', 'Section 75'], forum: 'ADJUDICATING_AUTHORITY' },
  { problem: 'E-way bill penalty', response: 'Examine statutory provisions, evidence and applicable judicial decisions', category: 'REPLY_TO_NOTICE', provisions: ['Section 129', 'Section 130', 'Section 68'], forum: 'ADJUDICATING_AUTHORITY' },
  { problem: 'Refund rejection', response: 'Analyse deficiency memo, rejection order and available remedies', category: 'APPEAL', provisions: ['Section 54', 'Section 107'], forum: 'APPELLATE_AUTHORITY_S107' },
  { problem: 'Wrong HSN/SAC', response: 'Classification research and prospective correction strategy', category: 'CLASSIFICATION_CORRECTION', provisions: ['Section 31', 'Section 15'], forum: 'ADJUDICATING_AUTHORITY' },
  { problem: 'GST audit discrepancy', response: 'Prepare reconciliation and supporting documentation', category: 'RECTIFICATION', provisions: ['Section 65', 'Section 66', 'Section 35'], forum: 'ADJUDICATING_AUTHORITY' },
  { problem: 'GST assessment order', response: 'Examine appeal, limitation, pre-deposit and other remedies', category: 'APPEAL', provisions: ['Section 107', 'Section 112', 'Section 75'], forum: 'APPELLATE_AUTHORITY_S107' },
] as const

/** Blueprint §7.2 — the twelve-step notice intelligence workflow. */
export const NOTICE_WORKFLOW = [
  'Upload GST notice PDF or scanned document',
  'OCR extraction and document classification',
  'Identify GSTIN, tax period, section, issuing authority and reference number',
  'Extract allegations and disputed tax amounts',
  'Retrieve the applicable historical law',
  'Search relevant notifications and judicial precedents',
  'Match the notice with company books, GST returns and available evidence',
  'Identify possible legal grounds, defences and remedies',
  'Calculate statutory deadlines and financial exposure',
  'Generate a draft reply for professional review',
  'Auditor or tax advocate approval',
  'Final filing through an authorised person',
] as const

/** Blueprint §7.3 — every remedy recommendation must carry these parts. */
export const REMEDY_OUTPUT_PARTS = [
  'Problem identification', 'Applicable legal provision', 'Relevant rule', 'Notification and circular references',
  'Relevant judgments', 'Facts established', 'Missing evidence', 'Available remedy', 'Eligibility conditions',
  'Limitation period', 'Estimated financial exposure', 'Risks and counterarguments', 'Required documents',
  'Draft response', 'Professional review status',
] as const

/** Blueprint §11.3 — the ten parts of an AI GST research answer. */
export const RESEARCH_ANSWER_PARTS = [
  'Facts and assumptions', 'Applicable law on the transaction date', 'Legal analysis', 'Reconciliation findings',
  'Available remedies', 'Required supporting documents', 'Risks and counterarguments', 'Relevant judgments',
  'Expert review status', 'Official citations',
] as const

/** Blueprint §11.2 — the GST Command Center KPI set. */
export const COMMAND_CENTRE_KPIS = [
  'Total indexed legal documents', 'Verified legal provisions', 'Pending amendments', 'Pending expert approvals',
  'State coverage', 'Latest notification', 'Upcoming compliance deadlines', 'GST audit exceptions',
  'Open GST notices', 'ITC reconciliation differences', 'Legal research activity', 'MCP integration health',
] as const

// ------------------------------------------------------------------- GSTIN rules

/** GSTIN structure: 2-digit state code, 10-char PAN, 1 entity code, 1 letter, 1 check digit. */
const GSTIN_PATTERN = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/

export function parseGstin(gstin: string): { valid: boolean; stateCode: string | null; pan: string | null; reason: string | null } {
  const normalised = gstin.trim().toUpperCase()
  if (normalised.length !== 15) return { valid: false, stateCode: null, pan: null, reason: 'A GSTIN is exactly 15 characters' }
  if (!GSTIN_PATTERN.test(normalised)) return { valid: false, stateCode: null, pan: null, reason: 'The GSTIN does not match the statutory structure' }
  const stateCode = normalised.slice(0, 2)
  const known = JURISDICTIONS.some((jurisdiction) => jurisdiction.gstStateCode === stateCode)
  if (!known) return { valid: false, stateCode, pan: null, reason: `State code ${stateCode} is not a statutory GST state code` }
  return { valid: true, stateCode, pan: normalised.slice(2, 12), reason: null }
}

export function jurisdictionForStateCode(stateCode: string): JurisdictionSeed | undefined {
  return JURISDICTIONS.find((jurisdiction) => jurisdiction.gstStateCode === stateCode)
}

// ------------------------------------------------------------------ engine config

export const ENGINE_CONFIG_DEFAULTS = {
  engineVersion: '1.0.0',
  defaultJurisdictionCode: 'IN-CENTRAL',
  roundingPolicy: 'ROUND_HALF_UP_TO_RUPEE' as (typeof ROUNDING_POLICIES)[number],
  rateDecimalPlaces: 4,
  amountDecimalPlaces: 2,
  interestRatePercent: INTEREST_RATES.delayedPaymentPercent,
  undueRefundInterestPercent: INTEREST_RATES.undueRefundPercent,
  itcTimeLimitMonths: 24,
  requireExpertApprovalBeforeAdvice: true,
  surfaceAgentDisagreement: true,
  publishOnlyApprovedVersions: true,
  ragTopK: 12,
  ragMinRelevance: 0.35,
  embeddingDimension: 1024,
  mcpGuardedToolsRequireDualControl: true,
  historicalLawShownAsCurrent: false,
} as const

export type EngineConfig = typeof ENGINE_CONFIG_DEFAULTS

// ------------------------------------------------------------------ return calendar

/** Statutory return forms the compliance calendar is built from. */
export const RETURN_FORMS = [
  { form: 'GSTR-1', provision: 'Section 37', frequency: 'MONTHLY_OR_QUARTERLY', description: 'Details of outward supplies', normalDueDay: 11, quarterlyDueDay: 13 },
  { form: 'GSTR-1A', provision: 'Section 37', frequency: 'MONTHLY_OR_QUARTERLY', description: 'Amendment or addition to outward supplies before filing GSTR-3B', normalDueDay: 11, quarterlyDueDay: 13 },
  { form: 'GSTR-2B', provision: 'Section 41', frequency: 'AUTO_DRAFTED', description: 'Auto-drafted statement of inward supplies and available ITC', normalDueDay: 14, quarterlyDueDay: 14 },
  { form: 'GSTR-3B', provision: 'Section 39', frequency: 'MONTHLY_OR_QUARTERLY', description: 'Summary return with self-assessed tax payment', normalDueDay: 20, quarterlyDueDay: 22 },
  { form: 'GSTR-4', provision: 'Section 39', frequency: 'QUARTERLY', description: 'Return for composition taxable persons', normalDueDay: 30, quarterlyDueDay: 30 },
  { form: 'CMP-08', provision: 'Section 10', frequency: 'QUARTERLY', description: 'Statement of self-assessed tax by a composition taxable person', normalDueDay: 18, quarterlyDueDay: 18 },
  { form: 'GSTR-5', provision: 'Section 39', frequency: 'MONTHLY', description: 'Return for non-resident foreign taxable persons', normalDueDay: 20, quarterlyDueDay: 20 },
  { form: 'GSTR-6', provision: 'Section 39', frequency: 'MONTHLY', description: 'Return for Input Service Distributors', normalDueDay: 13, quarterlyDueDay: 13 },
  { form: 'GSTR-7', provision: 'Section 51', frequency: 'MONTHLY', description: 'Return for persons deducting tax at source', normalDueDay: 10, quarterlyDueDay: 10 },
  { form: 'GSTR-8', provision: 'Section 52', frequency: 'MONTHLY', description: 'Return for e-commerce operators collecting tax at source', normalDueDay: 10, quarterlyDueDay: 10 },
  { form: 'GSTR-9', provision: 'Section 44', frequency: 'ANNUAL', description: 'Annual return', normalDueDay: 31, quarterlyDueDay: 31 },
  { form: 'GSTR-9C', provision: 'Section 44', frequency: 'ANNUAL', description: 'Reconciliation statement with audited accounts', normalDueDay: 31, quarterlyDueDay: 31 },
  { form: 'GSTR-10', provision: 'Section 45', frequency: 'FINAL', description: 'Final return on cancellation of registration', normalDueDay: 90, quarterlyDueDay: 90 },
  { form: 'GST RFD-01', provision: 'Section 54', frequency: 'AS_APPLICABLE', description: 'Refund application', normalDueDay: 0, quarterlyDueDay: 0 },
  { form: 'GST TRAN-1', provision: 'Section 140', frequency: 'TRANSITIONAL', description: 'Declaration of transitional input tax credit', normalDueDay: 0, quarterlyDueDay: 0 },
] as const

export const RECONCILIATION_SOURCES = ['BOOKS_PURCHASE_REGISTER', 'BOOKS_SALES_REGISTER', 'GSTR-1', 'GSTR-2B', 'GSTR-3B', 'PAYMENT_RECORDS', 'BANK_STATEMENT', 'TALLY_LEDGER'] as const
