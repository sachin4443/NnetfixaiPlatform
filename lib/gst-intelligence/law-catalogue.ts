/**
 * Catalogue of official statute texts the library can load (spec §4, §9,
 * §25). Each entry names the official publisher's URL(s) — tried in order —
 * and, where the text was downloaded and checked when this release was built,
 * a bundled snapshot in data/gst-law/ that is used when the server cannot
 * reach the publisher. No import of other modules: the snapshot builder script
 * reads this file directly.
 *
 * Consolidated ("as amended up to") copies are the publisher's convenience
 * texts: the Acts as published in the Gazette alone have the force of law.
 * Every loaded text is therefore stored with its source URL and SHA-256 and
 * opens a review case for an expert spot-check of the machine-parsed sections.
 */

export type OfficialSource = { url: string; format: 'html' | 'pdf'; publisher: string }

export type OfficialText = {
  key: string
  documentCode: string
  title: string
  /** Prefix of provision references: "CGST Act, 2017" → "CGST Act, 2017 — Section 16". */
  referencePrefix: string
  documentKind: 'ACT' | 'RULES' | 'CONSTITUTION'
  statutoryFamily: string
  jurisdictionCode: string
  authorityLevel: number
  legalEffect: string
  era: 'GST' | 'PRE_GST'
  /** ENACTED: the Act as passed. CONSOLIDATED: as amended up to `effectiveFrom`. */
  role: 'ENACTED' | 'CONSOLIDATED'
  versionLabel: string
  effectiveFrom: string
  sources: OfficialSource[]
  /** File in data/gst-law/ (gzip of the extracted text), when bundled. */
  bundled?: string
  note?: string
}

const CBIC = 'CBIC (Directorate General of GST)'
const CBIC_TAXINFO = 'CBIC Tax Information Portal'

export const OFFICIAL_TEXTS: OfficialText[] = [
  {
    key: 'cgst-act-enacted', documentCode: 'CGST-ACT-2017', title: 'Central Goods and Services Tax Act, 2017', referencePrefix: 'CGST Act, 2017',
    documentKind: 'ACT', statutoryFamily: 'CGST_ACT', jurisdictionCode: 'IN-CENTRAL', authorityLevel: 2, legalEffect: 'BINDING', era: 'GST',
    role: 'ENACTED', versionLabel: 'As enacted (Act 12 of 2017)', effectiveFrom: '2017-07-01',
    sources: [{ url: 'https://cbic-gst.gov.in/hindi/CGST-bill-e.html', format: 'html', publisher: CBIC }],
    bundled: 'cgst-act-enacted.txt.gz',
    note: 'Sections 94 and 152 are not on the CBIC page of the enacted text; the consolidated text supplies them.',
  },
  {
    key: 'cgst-act-2021', documentCode: 'CGST-ACT-2017', title: 'Central Goods and Services Tax Act, 2017', referencePrefix: 'CGST Act, 2017',
    documentKind: 'ACT', statutoryFamily: 'CGST_ACT', jurisdictionCode: 'IN-CENTRAL', authorityLevel: 2, legalEffect: 'BINDING', era: 'GST',
    role: 'CONSOLIDATED', versionLabel: 'As amended up to 31-08-2021 (CBIC consolidated)', effectiveFrom: '2021-08-31',
    sources: [{ url: 'https://cbic-gst.gov.in/pdf/CGST-Act-Updated-31082021.pdf', format: 'pdf', publisher: CBIC }],
    bundled: 'cgst-act-2021.txt.gz',
    note: 'Amendment dates of individual sections are in the footnotes of the text.',
  },
  {
    key: 'cgst-act-2022', documentCode: 'CGST-ACT-2017', title: 'Central Goods and Services Tax Act, 2017', referencePrefix: 'CGST Act, 2017',
    documentKind: 'ACT', statutoryFamily: 'CGST_ACT', jurisdictionCode: 'IN-CENTRAL', authorityLevel: 2, legalEffect: 'BINDING', era: 'GST',
    role: 'CONSOLIDATED', versionLabel: 'As updated 28-09-2022 (CBIC Tax Information Portal)', effectiveFrom: '2022-09-28',
    sources: [{ url: 'https://taxinformation.cbic.gov.in/content/html/tax_repository/gst/acts/2017_CGST_act/documents/Central_Goods_and_Services_Tax_Act__2017_28-September-2022.html', format: 'html', publisher: CBIC_TAXINFO }],
    note: 'Loaded from the publisher when the server can reach it. Later amendments arrive through Automatic Legal Updates.',
  },
  {
    key: 'igst-act-enacted', documentCode: 'IGST-ACT-2017', title: 'Integrated Goods and Services Tax Act, 2017', referencePrefix: 'IGST Act, 2017',
    documentKind: 'ACT', statutoryFamily: 'IGST_ACT', jurisdictionCode: 'IN-CENTRAL', authorityLevel: 2, legalEffect: 'BINDING', era: 'GST',
    role: 'ENACTED', versionLabel: 'As enacted (Act 13 of 2017)', effectiveFrom: '2017-07-01',
    sources: [{ url: 'https://cbic-gst.gov.in/hindi/IGST-bill-e.html', format: 'html', publisher: CBIC }],
    bundled: 'igst-act-enacted.txt.gz',
  },
  {
    key: 'utgst-act-enacted', documentCode: 'UTGST-ACT-2017', title: 'Union Territory Goods and Services Tax Act, 2017', referencePrefix: 'UTGST Act, 2017',
    documentKind: 'ACT', statutoryFamily: 'UTGST_ACT', jurisdictionCode: 'IN-CENTRAL', authorityLevel: 2, legalEffect: 'BINDING', era: 'GST',
    role: 'ENACTED', versionLabel: 'As enacted (Act 14 of 2017)', effectiveFrom: '2017-07-01',
    sources: [{ url: 'https://cbic-gst.gov.in/hindi/UTGST-bill-e.html', format: 'html', publisher: CBIC }],
    bundled: 'utgst-act-enacted.txt.gz',
  },
  {
    key: 'cess-act-enacted', documentCode: 'GST-CESS-ACT-2017', title: 'Goods and Services Tax (Compensation to States) Act, 2017', referencePrefix: 'GST (Compensation to States) Act, 2017',
    documentKind: 'ACT', statutoryFamily: 'COMPENSATION_ACT', jurisdictionCode: 'IN-CENTRAL', authorityLevel: 2, legalEffect: 'BINDING', era: 'GST',
    role: 'ENACTED', versionLabel: 'As enacted (Act 15 of 2017)', effectiveFrom: '2017-07-01',
    sources: [{ url: 'https://cbic-gst.gov.in/hindi/compensation-cess-bill-e.html', format: 'html', publisher: CBIC }],
    bundled: 'cess-act-enacted.txt.gz',
  },
  {
    key: 'constitution-101', documentCode: 'CONST-101ST-AMENDMENT', title: 'Constitution (One Hundred and First Amendment) Act, 2016', referencePrefix: 'Constitution (101st Amendment) Act, 2016',
    documentKind: 'CONSTITUTION', statutoryFamily: 'CONSTITUTION', jurisdictionCode: 'IN-CENTRAL', authorityLevel: 1, legalEffect: 'BINDING', era: 'GST',
    role: 'ENACTED', versionLabel: 'As enacted (8 September 2016)', effectiveFrom: '2016-09-16',
    sources: [
      { url: 'https://cbic-gst.gov.in/hindi/constitution-amendment-act.html', format: 'html', publisher: CBIC },
      { url: 'https://gstcouncil.gov.in/sites/default/files/2024-02/consti-amend-act.pdf', format: 'pdf', publisher: 'GST Council Secretariat' },
    ],
    bundled: 'constitution-101.txt.gz',
  },
  {
    key: 'mgst-act', documentCode: 'MGST-ACT-2017', title: 'Maharashtra Goods and Services Tax Act, 2017', referencePrefix: 'MGST Act, 2017',
    documentKind: 'ACT', statutoryFamily: 'SGST_ACT', jurisdictionCode: 'IN-MH', authorityLevel: 3, legalEffect: 'BINDING', era: 'GST',
    role: 'CONSOLIDATED', versionLabel: 'As amended (Maharashtra GST Department)', effectiveFrom: '2025-04-01',
    sources: [
      { url: 'https://www.mahagst.gov.in/public/uploads/mvatservices/1760438586MGST%20Act,%202017_2_0.pdf', format: 'pdf', publisher: 'Maharashtra Goods and Services Tax Department' },
      { url: 'https://www.indiacode.nic.in/bitstream/123456789/16372/1/maharashtra_goods_and_services.pdf', format: 'pdf', publisher: 'India Code' },
    ],
  },
  {
    key: 'mvat-act', documentCode: 'MVAT-ACT-2002', title: 'Maharashtra Value Added Tax Act, 2002', referencePrefix: 'MVAT Act, 2002',
    documentKind: 'ACT', statutoryFamily: 'STATE_VAT', jurisdictionCode: 'IN-MH', authorityLevel: 3, legalEffect: 'BINDING_FOR_PRE_GST_PERIODS', era: 'PRE_GST',
    role: 'CONSOLIDATED', versionLabel: 'As amended (Maharashtra GST Department)', effectiveFrom: '2005-04-01',
    sources: [{ url: 'https://www.mahagst.gov.in/public/uploads/mvatservices/1760614641Vat%20Acts.pdf', format: 'pdf', publisher: 'Maharashtra Goods and Services Tax Department' }],
  },
  {
    key: 'cst-act-1956', documentCode: 'CST-ACT-1956', title: 'Central Sales Tax Act, 1956', referencePrefix: 'CST Act, 1956',
    documentKind: 'ACT', statutoryFamily: 'CST', jurisdictionCode: 'IN-CENTRAL', authorityLevel: 2, legalEffect: 'BINDING_FOR_PRE_GST_PERIODS', era: 'PRE_GST',
    role: 'CONSOLIDATED', versionLabel: 'As amended (state department copy)', effectiveFrom: '1957-01-05',
    sources: [
      { url: 'https://finance.wb.gov.in/writereaddata/CST_Act.pdf', format: 'pdf', publisher: 'Finance Department, Government of West Bengal' },
      { url: 'https://statetax.goa.gov.in/PDF/VAT_Othr_Acts/CST/Acts/CST_Act.pdf', format: 'pdf', publisher: 'Commercial Taxes Department, Goa' },
    ],
    note: 'Still applies to the six petroleum products and alcohol outside GST.',
  },
  {
    key: 'central-excise-1944', documentCode: 'CENTRAL-EXCISE-ACT-1944', title: 'Central Excise Act, 1944', referencePrefix: 'Central Excise Act, 1944',
    documentKind: 'ACT', statutoryFamily: 'CENTRAL_EXCISE', jurisdictionCode: 'IN-CENTRAL', authorityLevel: 2, legalEffect: 'BINDING_FOR_PRE_GST_PERIODS', era: 'PRE_GST',
    role: 'CONSOLIDATED', versionLabel: 'As updated 01-07-2017 (CBIC Tax Information Portal)', effectiveFrom: '2017-07-01',
    sources: [{ url: 'https://taxinformation.cbic.gov.in/content/html/tax_repository/excise/acts/1944_central_excise_act/documents/Central_Excise_Act,_1944_01-July-2017.html', format: 'html', publisher: CBIC_TAXINFO }],
  },
]

/** Families a person can load by URL or upload (anything not in the catalogue). */
export const CUSTOM_FAMILIES = [
  { family: 'SGST_ACT', label: 'State GST Act', era: 'GST' },
  { family: 'CGST_RULES', label: 'GST Rules', era: 'GST' },
  { family: 'SERVICE_TAX', label: 'Service tax (Finance Act, 1994 Chapter V)', era: 'PRE_GST' },
  { family: 'MODVAT_CENVAT', label: 'MODVAT / CENVAT Credit Rules', era: 'PRE_GST' },
  { family: 'CUSTOMS', label: 'Customs Act / Customs Tariff Act', era: 'PRE_GST' },
  { family: 'STATE_VAT', label: 'State VAT Act', era: 'PRE_GST' },
  { family: 'STATE_SALES_TAX', label: 'State Sales Tax Act', era: 'PRE_GST' },
  { family: 'ENTRY_LUXURY_TAX', label: 'Entry / luxury / entertainment tax Act', era: 'PRE_GST' },
  { family: 'CENTRAL_EXCISE', label: 'Central Excise law', era: 'PRE_GST' },
  { family: 'CST', label: 'Central Sales Tax law', era: 'PRE_GST' },
] as const

/** Only government publishers may be fetched by URL (no arbitrary hosts from the server). */
export function isOfficialHost(hostname: string) {
  const host = hostname.toLowerCase()
  return host.endsWith('.gov.in') || host.endsWith('.nic.in') || host === 'gov.in' || host === 'nic.in'
}
