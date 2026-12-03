/**
 * Closed vocabularies for the Property Intelligence Engine.
 *
 * Every menu, submenu, document category, authority, verification type,
 * analytical dimension, report section and audit action named in the approved
 * master architecture lives here exactly once. Routes validate against these
 * lists and the UI renders from them, so a value can never drift between the
 * sidebar, the database and the API.
 */

/** The 22 primary menus of the Property Intelligence master module. */
export const PROPERTY_MENUS = [
  {
    id: '01',
    label: 'Property Dashboard',
    view: 'Property Dashboard',
    submenus: ['Portfolio KPIs', 'Land bank dashboard', 'District-wise holdings', 'Alerts & attention queue', 'Group-wide consolidation'],
  },
  {
    id: '02',
    label: 'Company Selection & Property Master',
    view: 'Company Selection & Property Master',
    submenus: ['Company selection', 'Property master', 'Property creation wizard', 'Property status history', 'Project master'],
  },
  {
    id: '03',
    label: 'Land Bank & Parcel Management',
    view: 'Land Bank & Parcel Management',
    submenus: ['Land parcels', 'Survey numbers', 'Survey subdivisions', 'Parcel boundaries', 'Extent reconciliation', 'Land bank analytics'],
  },
  {
    id: '04',
    label: 'Title Deed & Ownership Records',
    view: 'Title Deed & Ownership Records',
    submenus: ['Mother deed & title chain', 'Title chain links', 'Deed parties', 'Deed schedules', 'Owners', 'Ownership interests', 'Ownership events'],
  },
  {
    id: '05',
    label: 'Document Intelligence & RAG',
    view: 'Document Intelligence & RAG',
    submenus: ['Document vault', 'Upload & classification', 'OCR pipeline', 'Extractions & validation', 'Document versions', 'Knowledge graph', 'Semantic search'],
  },
  {
    id: '06',
    label: 'Government Land Records',
    view: 'Government Land Records',
    submenus: ['Patta', 'Chitta', 'Adangal', 'A-Register', 'FMB', 'Encumbrance certificate', 'Verification checklist', 'Government sources', 'Poramboke & ILR'],
  },
  {
    id: '07',
    label: 'Planning & Drawing Approvals',
    view: 'Planning & Drawing Approvals',
    submenus: ['Jurisdiction identification', 'Layout plan', 'Building plan', 'Approval lifecycle', 'Approved drawings', 'Approval conditions', 'Drawing comparison'],
  },
  {
    id: '08',
    label: 'DTCP / CMDA / Panchayat Regulations',
    view: 'DTCP / CMDA / Panchayat Regulations',
    submenus: ['Regulatory authorities', 'Development control rules', 'Zoning & master plan', 'Rule builder', 'Compliance evaluation', 'Professional review'],
  },
  {
    id: '09',
    label: 'RERA & Real Estate Projects',
    view: 'RERA & Real Estate Projects',
    submenus: ['RERA projects', 'Project registration', 'Promoter registration', 'Disclosures & quarterly progress', 'Complaints & orders', 'Allotment and buyer agreements'],
  },
  {
    id: '10',
    label: 'Legal & Regulatory Intelligence',
    view: 'Legal & Regulatory Intelligence',
    submenus: ['Legal acts', 'Legal rules', 'Government Orders', 'Gazette notifications', 'Amendments', 'Rule versions', 'Effective-date validation'],
  },
  {
    id: '11',
    label: 'Guideline & Market Valuation',
    view: 'Guideline & Market Valuation',
    submenus: ['Guideline values', 'Market valuations', 'Comparable sales', 'Property transactions', 'Valuation analytics', 'Certified valuations'],
  },
  {
    id: '12',
    label: 'Ownership Chain & Title Search',
    view: 'Ownership Chain & Title Search',
    submenus: ['Title search', 'Chain continuity', 'Link document gaps', 'Extent reconciliation', 'Ownership graph', 'Contradiction matrix'],
  },
  {
    id: '13',
    label: 'Legal Risk & Due Diligence',
    view: 'Legal Risk & Due Diligence',
    submenus: ['Risk assessment', '100-dimensional analysis', 'Combinatorial analysis', 'Missing evidence', 'Due diligence findings', 'Corrective actions'],
  },
  {
    id: '14',
    label: 'GIS & Survey Mapping',
    view: 'GIS & Survey Mapping',
    submenus: ['Parcel polygons', 'Boundary coordinates', 'FMB comparison', 'Zoning overlay', 'Waterbody & road proximity', 'Area and distance measurement'],
  },
  {
    id: '15',
    label: 'Historical Property Timeline',
    view: 'Historical Property Timeline',
    submenus: ['Bitemporal history', 'Ownership timeline', 'Document timeline', 'Approval timeline', 'Status history', 'Litigation timeline'],
  },
  {
    id: '16',
    label: 'Compliance & Renewal Tracker',
    view: 'Compliance & Renewal Tracker',
    submenus: ['Compliance checks', 'Compliance findings', 'Renewal tasks', 'Statutory deadlines', 'Pending NOCs', 'Regulatory monitoring'],
  },
  {
    id: '17',
    label: 'Property Litigation & Disputes',
    view: 'Property Litigation & Disputes',
    submenus: ['Property cases', 'Court orders', 'Property claims', 'Attachments & injunctions', 'Tenancy disputes', 'Hearing schedule'],
  },
  {
    id: '18',
    label: 'Lease, Rental & Agreement Management',
    view: 'Lease, Rental & Agreement Management',
    submenus: ['Lease agreements', 'Rent receipts', 'Tenants & occupancy', 'Renewals and escalations', 'Agreements for sale', 'Joint development agreements'],
  },
  {
    id: '19',
    label: 'Property Financial Intelligence',
    view: 'Property Financial Intelligence',
    submenus: ['Acquisition cost', 'Construction cost', 'Mortgages & charges', 'Property tax & arrears', 'Insurance & claims', 'Rental yield and returns'],
  },
  {
    id: '20',
    label: 'AI Property Legal Assistant',
    view: 'AI Property Legal Assistant',
    submenus: ['Ask the property engine', 'Specialised agents', 'Evidence citations', 'Contradiction detection', 'Analysis history'],
  },
  {
    id: '21',
    label: 'Reports, Audit & Professional Approval',
    view: 'Reports, Audit & Professional Approval',
    submenus: ['Due diligence reports', 'Report sections', 'Professional reviews', 'Approval workflow', 'Audit log', 'Verification events', 'Exports'],
  },
  {
    id: '22',
    label: 'Property Engine Configuration',
    view: 'Property Engine Configuration',
    submenus: ['Engine settings', 'Jurisdiction hierarchy', 'Document taxonomy', 'Requirement traceability matrix', 'Access & roles', 'Data sources'],
  },
] as const

export type PropertyMenuLabel = (typeof PROPERTY_MENUS)[number]['view']

export const PROPERTY_MENU_VIEWS = PROPERTY_MENUS.map((menu) => menu.view) as unknown as PropertyMenuLabel[]

export function isPropertyIntelligenceView(label: string): label is PropertyMenuLabel {
  return (PROPERTY_MENU_VIEWS as string[]).includes(label)
}

// --------------------------------------------------------------------- property

export const PROPERTY_CATEGORIES = ['Agricultural', 'Residential', 'Commercial', 'Industrial', 'Institutional', 'Mixed-use'] as const
export const PROPERTY_TYPES = ['Vacant land', 'Plot', 'Apartment', 'Building', 'Estate', 'Layout', 'Warehouse', 'Factory', 'Office unit', 'Land with structure'] as const
export const OWNERSHIP_TYPES = ['Individual', 'Joint', 'Company', 'Inherited', 'Leasehold', 'Trust', 'Government assigned'] as const
export const OWNERSHIP_CAPACITIES = ['Owner', 'Co-owner', 'Lessee', 'Developer', 'Trustee', 'Mortgagor', 'Licensee'] as const
export const ACQUISITION_METHODS = ['Sale', 'Gift', 'Settlement', 'Partition', 'Inheritance', 'Auction', 'Assignment', 'Exchange', 'Conveyance', 'Joint development'] as const
export const PROPERTY_CURRENT_STATUS = ['Active', 'Under development', 'Leased', 'Sold', 'Disputed', 'Acquired', 'Mortgaged', 'Available for sale'] as const
export const PROPERTY_LEGAL_STATUS = ['Verified', 'Pending', 'Adverse', 'Under review', 'Clear', 'Defective'] as const
export const PROPERTY_PHYSICAL_STATUS = ['Vacant', 'Occupied', 'Constructed', 'Encroached', 'Under construction', 'Partly occupied'] as const
export const VERIFICATION_STATUSES = ['Not verified', 'Pending', 'Verified', 'Mismatch', 'Adverse', 'Requires professional review'] as const
export const APPROVAL_STATUSES = ['Draft', 'Submitted', 'Approved', 'Pending', 'Rejected', 'Expired', 'Renewed', 'Conditional'] as const
export const RECORD_SOURCES = ['Sample', 'User entered', 'Official record', 'Certified copy', 'AI extracted', 'Imported'] as const

/** Extent units the engine converts between for reconciliation. */
export const EXTENT_UNITS = ['acre', 'hectare', 'cent', 'ground', 'square_feet', 'square_metre'] as const
export type ExtentUnit = (typeof EXTENT_UNITS)[number]

/** 1 acre = 43,560 sq ft; 1 cent = 435.6 sq ft; 1 ground = 2400 sq ft; 1 hectare = 107,639.104 sq ft. */
export const UNIT_TO_SQFT: Record<ExtentUnit, number> = {
  acre: 43560,
  hectare: 107639.104,
  cent: 435.6,
  ground: 2400,
  square_feet: 1,
  square_metre: 10.7639104,
}

export function toSquareFeet(value: number, unit: ExtentUnit): number {
  return value * (UNIT_TO_SQFT[unit] ?? 1)
}

// ------------------------------------------------------------------ land records

export const LAND_CLASSIFICATIONS = ['Wet (nanjai)', 'Dry (punjai)', 'Natham', 'Poramboke', 'Assigned', 'Inam', 'Waqf', 'Forest', 'Water body', 'Industrial', 'Residential', 'Commercial', 'Agricultural'] as const
export const LAND_USES = ['Agriculture', 'Residential', 'Commercial', 'Industrial', 'Institutional', 'Public / semi-public', 'Recreational', 'Transportation', 'Utility', 'Vacant', 'Mixed'] as const
export const PARCEL_STATUSES = ['Existing', 'Subdivided', 'Merged', 'Transferred', 'Acquired', 'Encroached', 'Disputed'] as const
export const GOVERNMENT_RECORD_TYPES = ['Patta', 'Chitta', 'Adangal', 'A-Register', 'FMB sketch', 'TSLR extract', 'Town Survey record', 'Village map', 'Revenue map', 'Subdivision proceedings', 'Patta transfer order', 'Patta transfer history', 'Integrated Land Record (ILR)', 'Poramboke verification', 'Government land classification', 'Land assignment record', 'Land tax receipt', 'Water tax record', 'Land conversion order', 'Revenue appeal proceedings'] as const

/** Tamil Nadu government record sources with their official starting points. */
export const GOVERNMENT_SOURCES = [
  { key: 'tn_eservices', name: 'Tamil Nadu e-Services Land Records', url: 'https://eservices.tn.gov.in/', records: 'Patta, Chitta, FMB, A-Register, TSLR' },
  { key: 'tamil_nilam', name: 'Tamil Nilam', url: 'https://tamilnilam.tn.gov.in/citizen', records: 'Patta transfer history, integrated land records' },
  { key: 'tnreginet', name: 'TNREGINET', url: 'https://tnreginet.gov.in/', records: 'EC, registration details, certified copies, guideline values' },
  { key: 'cmda', name: 'CMDA', url: 'https://www.cmdachennai.gov.in/', records: 'Chennai planning permissions and development regulations' },
  { key: 'dtcp', name: 'DTCP Tamil Nadu', url: 'https://www.tn.gov.in/', records: 'Regional planning, layout and development permissions' },
  { key: 'tnrera', name: 'TNRERA', url: 'https://rera.tn.gov.in/', records: 'Project and promoter registrations, complaints and orders' },
  { key: 'revenue', name: 'Revenue Department', url: 'https://www.tn.gov.in/', records: 'Revenue proceedings, land classification and transfer' },
  { key: 'local_bodies', name: 'Local bodies', url: 'https://tnurbanepay.tn.gov.in/', records: 'Building licence, local approval, tax and property assessment' },
] as const

/** The §5.2 verification checklist — one row per required verification. */
export const VERIFICATION_TYPES = [
  { key: 'patta', label: 'Patta verification', outcome: 'Name and survey match' },
  { key: 'chitta', label: 'Chitta', outcome: 'Classification and ownership record' },
  { key: 'adangal', label: 'Adangal', outcome: 'Cultivation and usage information' },
  { key: 'a_register', label: 'A-Register', outcome: 'Revenue classification' },
  { key: 'fmb', label: 'FMB', outcome: 'Survey boundary comparison' },
  { key: 'ec', label: 'EC', outcome: 'Registered transaction history' },
  { key: 'parent_deed', label: 'Parent deed', outcome: 'Historical ownership linkage' },
  { key: 'patta_transfer_history', label: 'Patta transfer history', outcome: 'Previous mutations' },
  { key: 'poramboke', label: 'Poramboke verification', outcome: 'Government land classification' },
  { key: 'survey_subdivision', label: 'Survey subdivision', outcome: 'Old and new survey mapping' },
  { key: 'tax_receipts', label: 'Tax receipts', outcome: 'Relevant revenue / local tax records' },
] as const

export const VERIFICATION_RESULTS = ['Match', 'Mismatch', 'Not available', 'Partially matched', 'Adverse', 'Pending'] as const

// ------------------------------------------------------------- document taxonomy

/**
 * The complete §4.1 document classification menu. Categories A–F with every
 * listed document type, used as the closed vocabulary for the document vault.
 */
export const DOCUMENT_TAXONOMY = [
  {
    category: 'A',
    label: 'Title and ownership documents',
    types: [
      'Parent document / Mother deed', 'Original sale deed', 'Previous sale deed', 'Link document', 'Gift deed', 'Settlement deed',
      'Partition deed', 'Release deed', 'Exchange deed', 'Rectification deed', 'Cancellation deed', 'Conveyance deed',
      'Court auction sale certificate', 'Government assignment order', 'Inheritance / succession document', 'Legal heir certificate',
      'Probate / letters of administration', 'Will and codicils', 'Family arrangement', 'Power of Attorney',
      'Joint Development Agreement', 'Development Agreement', 'Agreement for Sale', 'Mortgage deed',
      'Mortgage release / discharge deed', 'Lease deed', 'Easement and right-of-way document',
    ],
  },
  {
    category: 'B',
    label: 'Revenue and land records',
    types: [
      'Patta', 'Chitta', 'Adangal', 'A-Register', 'FMB sketch', 'TSLR extract', 'Town Survey record', 'Village map', 'Revenue map',
      'Subdivision proceedings', 'Patta transfer order', 'Patta transfer history', 'Integrated Land Record (ILR)',
      'Poramboke verification', 'Government land classification', 'Land assignment record', 'Land tax receipt', 'Water tax record',
      'Land conversion order', 'Revenue appeal proceedings',
    ],
  },
  {
    category: 'C',
    label: 'Registration and encumbrance documents',
    types: [
      'Encumbrance Certificate (EC)', 'Historical EC', 'Certified copy of registered document', 'Registration receipt',
      'Document number / book reference', 'Mortgage and charge record', 'Court attachment / registered claim',
      'Cancellation and rectification registration', 'Search report',
    ],
  },
  {
    category: 'D',
    label: 'Planning and approval documents',
    types: [
      'Layout approval', 'DTCP approval', 'CMDA planning permission', 'Panchayat building permission',
      'Municipality / Corporation building permission', 'Building plan approval', 'Approved architectural drawing',
      'Structural stability certificate', 'Building permit', 'Completion certificate', 'Occupancy certificate',
      'Land-use reclassification', 'Subdivision approval', 'Plot regularisation order', 'Road formation / OSR handover record',
      'NOC and departmental clearance',
    ],
  },
  {
    category: 'E',
    label: 'RERA and development documents',
    types: [
      'RERA registration certificate', 'Project registration number', 'Promoter registration', 'Project disclosure',
      'Approved project layout', 'Sanctioned plan', 'Commencement certificate', 'Quarterly progress report', 'Extension order',
      'Revised plan and approval', 'Completion status', 'RERA complaint and order', 'Allotment agreement', 'Buyer agreement',
      'Conveyance document',
    ],
  },
  {
    category: 'F',
    label: 'Additional statutory and special documents',
    types: [
      'Environmental clearance', 'CRZ clearance', 'Fire and rescue NOC', 'Airport height clearance', 'Highways access permission',
      'Water resources / PWD NOC', 'Pollution Control Board consent', 'Electricity utility approval', 'Heritage restriction',
      'Forest and wildlife clearance', 'Mining and quarrying permission', 'Industrial approval', 'Acquisition and compensation record',
      'Government Order / Gazette notification',
    ],
  },
] as const

export const DOCUMENT_CATEGORIES = DOCUMENT_TAXONOMY.map((group) => `${group.category}. ${group.label}`) as string[]
export const DOCUMENT_TYPES = DOCUMENT_TAXONOMY.flatMap((group) => group.types) as string[]

export const OCR_STATUSES = ['Not processed', 'Queued', 'Processing', 'Extracted', 'Validated', 'Failed', 'Manual entry only'] as const
export const DOCUMENT_VERIFICATION_STATUSES = ['Unverified', 'Pending review', 'Verified against original', 'Verified against official source', 'Mismatch found', 'Rejected'] as const
export const DOCUMENT_APPROVAL_STATUSES = ['Draft', 'Pending approval', 'Approved', 'Requires correction', 'Rejected'] as const

// ------------------------------------------------------------------- regulations

/** The §7.1 regulatory authority master. */
export const REGULATORY_AUTHORITIES = [
  { key: 'dtcp', name: 'DTCP', coverage: 'Regional planning and development control' },
  { key: 'cmda', name: 'CMDA', coverage: 'Chennai metropolitan development regulations' },
  { key: 'panchayat', name: 'Panchayat', coverage: 'Village local-body governance and building permissions' },
  { key: 'municipal_administration', name: 'Municipal Administration', coverage: 'Municipal and corporation building regulations' },
  { key: 'tnrera', name: 'TNRERA', coverage: 'Real estate project and promoter compliance' },
  { key: 'revenue', name: 'Revenue Department', coverage: 'Land records, classification and revenue proceedings' },
  { key: 'registration', name: 'Registration Department', coverage: 'Registration and stamp duty' },
  { key: 'housing_urban_development', name: 'Housing & Urban Development', coverage: 'Planning policy and Government Orders' },
  { key: 'environment', name: 'Environment Department', coverage: 'Environmental clearances' },
  { key: 'tnpcb', name: 'TNPCB', coverage: 'Pollution control' },
  { key: 'fire_rescue', name: 'Fire & Rescue', coverage: 'Fire safety clearance' },
  { key: 'highways', name: 'Highways Department', coverage: 'Access and road restrictions' },
  { key: 'water_resources', name: 'Water Resources Department', coverage: 'Water bodies, waterways and related restrictions' },
  { key: 'forest', name: 'Forest Department', coverage: 'Forest and protected-land restrictions' },
  { key: 'archaeology', name: 'Archaeology Department', coverage: 'Heritage and protected monuments' },
] as const

export const AUTHORITY_CATEGORIES = [
  'CMDA – Chennai Metropolitan Area', 'DTCP – other planning areas', 'Local planning authority', 'Village Panchayat',
  'Town Panchayat', 'Municipality', 'Municipal Corporation', 'Special planning authority / statutory body',
] as const

export const JURISDICTION_LEVELS = ['India', 'State', 'District', 'Planning authority', 'Local body', 'Property'] as const
export const JURISDICTION_SCOPES = ['Central', 'State', 'District', 'Local'] as const
export const REGULATION_CATEGORIES = ['Planning', 'Zoning', 'Construction', 'Ownership', 'RERA', 'Revenue', 'Registration', 'Environmental', 'Heritage', 'Acquisition', 'Tenancy', 'Tax'] as const
export const LEGAL_STATUSES = ['Draft', 'Active', 'Amended', 'Repealed', 'Superseded', 'Under verification'] as const
export const REGULATION_TYPES = ['Act', 'Rule', 'Regulation', 'Government Order', 'Circular', 'Notification', 'Amendment', 'Judgment', 'Scheme'] as const

/** Core legislation the repository must carry (§7.3). */
export const CORE_LEGISLATION = [
  { name: 'Tamil Nadu Town and Country Planning Act, 1971', group: 'Tamil Nadu planning and development', authority: 'dtcp' },
  { name: 'Tamil Nadu Combined Development and Building Rules, 2019', group: 'Tamil Nadu planning and development', authority: 'dtcp' },
  { name: 'CMDA Second Master Plan and Development Regulations', group: 'Tamil Nadu planning and development', authority: 'cmda' },
  { name: 'DTCP development control regulations', group: 'Tamil Nadu planning and development', authority: 'dtcp' },
  { name: 'Tamil Nadu Panchayats Act, 1994', group: 'Panchayat and local government', authority: 'panchayat' },
  { name: 'Village panchayat building licence provisions', group: 'Panchayat and local government', authority: 'panchayat' },
  { name: 'Real Estate (Regulation and Development) Act, 2016', group: 'RERA', authority: 'tnrera' },
  { name: 'Tamil Nadu Real Estate (Regulation and Development) Rules, 2017', group: 'RERA', authority: 'tnrera' },
  { name: 'TNRERA regulations', group: 'RERA', authority: 'tnrera' },
  { name: 'Transfer of Property Act, 1882', group: 'Additional property legislation', authority: 'registration' },
  { name: 'Registration Act, 1908', group: 'Additional property legislation', authority: 'registration' },
  { name: 'Indian Stamp Act and Tamil Nadu amendments', group: 'Additional property legislation', authority: 'registration' },
  { name: 'Specific Relief Act, 1963', group: 'Additional property legislation', authority: 'registration' },
  { name: 'Limitation Act, 1963', group: 'Additional property legislation', authority: 'registration' },
  { name: 'Easements Act, 1882', group: 'Additional property legislation', authority: 'highways' },
  { name: 'Indian Succession Act, 1925', group: 'Additional property legislation', authority: 'revenue' },
  { name: 'Hindu Succession Act, 1956', group: 'Additional property legislation', authority: 'revenue' },
  { name: 'Tamil Nadu Land Reforms legislation', group: 'Additional property legislation', authority: 'revenue' },
  { name: 'Tamil Nadu Land Encroachment Act, 1905', group: 'Additional property legislation', authority: 'revenue' },
  { name: 'Tamil Nadu Patta Pass Book Act, 1983', group: 'Additional property legislation', authority: 'revenue' },
] as const

export const RULE_SEVERITIES = ['Informational', 'Low', 'Medium', 'High', 'Critical'] as const
export const RULE_OPERATORS = ['equals', 'not_equals', 'greater_than', 'greater_or_equal', 'less_than', 'less_or_equal', 'in', 'not_in', 'contains', 'between', 'is_null', 'is_not_null'] as const
export const COMPLIANCE_RESULTS = ['Compliant', 'Non-compliant', 'Partially compliant', 'Insufficient data', 'Requires professional review', 'Not applicable'] as const

/** The §6.2C approval lifecycle, in order. */
export const APPROVAL_LIFECYCLE = [
  'Initial application', 'Application acknowledgement', 'Scrutiny', 'Objection / deficiency', 'Revised drawing',
  'Planning permission', 'Building permit', 'Commencement', 'Inspection', 'Revised approval', 'Completion certificate',
  'Occupancy certificate',
] as const

export const DRAWING_TYPES = ['Layout plan', 'Building plan', 'Architectural drawing', 'Structural drawing', 'As-built drawing', 'Revised drawing', 'Site plan', 'Floor plan', 'Elevation', 'Section', 'CAD export', 'Geospatial drawing'] as const
export const DEVIATION_KINDS = ['Footprint deviation', 'Setback deviation', 'Height deviation', 'FSI deviation', 'Boundary deviation', 'Road width deviation', 'Open space deviation', 'Parking deviation', 'Use deviation', 'No deviation detected'] as const

// -------------------------------------------------------------------------- RERA

export const RERA_PROJECT_STATUSES = ['Proposed', 'Registered', 'Ongoing', 'Completed', 'Suspended', 'Revoked', 'Extended'] as const
export const RERA_REGISTRATION_TYPES = ['Project registration', 'Promoter registration', 'Agent registration', 'Renewal', 'Extension'] as const
export const RERA_DISCLOSURE_TYPES = ['Quarterly progress report', 'Project disclosure', 'Approved layout', 'Sanctioned plans', 'Commencement certificate', 'Completion status', 'Revised plan', 'Extension order', 'Financial disclosure'] as const
export const RERA_COMPLAINT_TYPES = ['Delay in possession', 'Refund claim', 'Deficiency in service', 'Advertisement misrepresentation', 'Title defect', 'Compensation claim', 'Other'] as const

// --------------------------------------------------------------------- valuation

export const VALUATION_METHODS = ['Guideline value', 'Registered consideration', 'Independent valuer estimate', 'Comparable sale', 'Location market rate', 'Asking price', 'Negotiated price', 'Construction value', 'Rental yield capitalisation', 'Residual land value', 'Development potential', 'Depreciated replacement cost'] as const
export const VALUATION_BASIS = ['Government guideline value', 'Transaction consideration', 'Market estimate', 'Professionally certified valuation'] as const
export const TRANSACTION_TYPES = ['Purchase', 'Sale', 'Lease', 'Mortgage', 'Discharge', 'Gift', 'Settlement', 'Partition', 'Inheritance', 'Auction', 'Acquisition by government'] as const

// ------------------------------------------------------------------ litigation

export const CASE_TYPES = ['Civil suit', 'Title suit', 'Injunction', 'Partition suit', 'Specific performance', 'Criminal complaint', 'Writ petition', 'Revenue appeal', 'RERA complaint', 'Consumer complaint', 'Execution petition', 'Arbitration'] as const
export const CASE_STATUSES = ['Filed', 'Pending', 'Stayed', 'Under hearing', 'Judgment delivered', 'Closed', 'Withdrawn', 'Appealed', 'Compromised'] as const
export const CLAIM_TYPES = ['Ownership claim', 'Possession claim', 'Easement claim', 'Charge / mortgage claim', 'Government acquisition claim', 'Court attachment', 'Tenancy claim', 'Inheritance claim', 'Encroachment claim', 'Waqf / endowment claim'] as const

// -------------------------------------------------------------------- compliance

export const COMPLIANCE_CHECK_TYPES = ['Statutory renewal', 'Approval validity', 'Tax payment', 'Return filing', 'Inspection', 'NOC validity', 'Registration renewal', 'Insurance renewal', 'Lease renewal', 'Environmental compliance'] as const
export const TASK_STATUSES = ['Not started', 'In progress', 'Blocked', 'Completed', 'Overdue', 'Waived'] as const
export const TASK_PRIORITIES = ['P0', 'P1', 'P2', 'P3'] as const

// ------------------------------------------------------------------------ lease

export const LEASE_TYPES = ['Lease deed', 'Rental agreement', 'Leave and licence', 'Tenancy', 'Ground lease', 'Commercial lease', 'Agricultural lease', 'Agreement for sale', 'Joint development agreement', 'Development agreement'] as const
export const LEASE_STATUSES = ['Draft', 'Active', 'Expired', 'Terminated', 'Renewed', 'Under dispute', 'Eviction proceedings'] as const

// --------------------------------------------------------------------- finance

export const CHARGE_TYPES = ['Mortgage deed', 'Hypothecation', 'Pledge', 'Equitable mortgage', 'Registered charge', 'Bank guarantee', 'Lien'] as const
export const CHARGE_STATUSES = ['Active', 'Discharged', 'Partly discharged', 'Under negotiation', 'Enforced', 'Written off'] as const
export const TAX_TYPES = ['Property tax', 'Land tax', 'Water tax', 'Stamp duty', 'Registration fee', 'Capital gains', 'GST on construction', 'Vacancy tax', 'Betterment levy'] as const
export const INSURANCE_TYPES = ['Fire and special perils', 'Property all risk', 'Structural insurance', 'Title insurance', 'Public liability', 'Contractor all risk'] as const

// --------------------------------------------------------------- 100 dimensions

/**
 * The §10 100-Dimensional Property Analysis Framework. Each dimension is
 * evaluated independently before findings are combined, so the engine never
 * collapses a property into a single title-document view.
 */
export const DIMENSION_GROUPS = [
  { code: 'D01-D10', label: 'Ownership & Title Intelligence', focus: 'Who owned it, how ownership transferred, whether the chain is supported and whether interests overlap.' },
  { code: 'D11-D20', label: 'Land Records Intelligence', focus: 'Compare revenue records, survey records and registration records.' },
  { code: 'D21-D30', label: 'Geospatial & Boundary Intelligence', focus: 'Analyze physical land, location, extent and spatial relationships.' },
  { code: 'D31-D40', label: 'Regulatory & Government Order Intelligence', focus: 'Identify every relevant legislation, amendment, GO and authority.' },
  { code: 'D41-D50', label: 'Approval & Development Intelligence', focus: 'Verify the permission lifecycle and technical development parameters.' },
  { code: 'D51-D60', label: 'RERA & Project Intelligence', focus: 'Check promoter, project and buyer compliance.' },
  { code: 'D61-D70', label: 'Valuation & Financial Intelligence', focus: 'Understand historical acquisition, valuation and development economics.' },
  { code: 'D71-D80', label: 'Encumbrance & Litigation Intelligence', focus: 'Identify claims, restrictions, disputes and liabilities.' },
  { code: 'D81-D90', label: 'Physical & Environmental Intelligence', focus: 'Examine actual condition and external restrictions.' },
  { code: 'D91-D100', label: 'AI Predictive & Decision Intelligence', focus: 'Combine all other dimensions to produce traceable legal and commercial decisions.' },
] as const

const DIMENSION_LABELS = [
  'Original ownership', 'Mother deed', 'Title chain', 'Sale history', 'Partition', 'Settlement', 'Inheritance', 'Joint ownership', 'Power of attorney', 'Title defects',
  'Patta', 'Chitta', 'Adangal', 'A-Register', 'FMB', 'TSLR', 'ILR', 'Survey subdivisions', 'Poramboke', 'Mutation history',
  'GPS location', 'Parcel polygon', 'Boundary coordinates', 'North boundary', 'South boundary', 'East boundary', 'West boundary', 'Road access', 'Water bodies', 'Neighbouring parcels',
  'Planning Act', 'Building rules', 'DTCP regulations', 'CMDA regulations', 'Panchayat rules', 'Master Plan', 'Zoning', 'Government Orders', 'Gazette amendments', 'Effective-date validation',
  'Layout approval', 'Building permission', 'Approved drawing', 'Plot dimensions', 'FSI/FAR', 'Setbacks', 'Building height', 'Road width', 'OSR', 'Completion and occupancy',
  'RERA applicability', 'Project registration', 'Promoter registration', 'Disclosure', 'Approved plans', 'Quarterly progress', 'Extension', 'Allotment', 'Complaints', 'Completion',
  'Guideline value', 'Market value', 'Sale consideration', 'Historical price', 'Comparable sales', 'Acquisition cost', 'Construction cost', 'Rental yield', 'Capital appreciation', 'Development potential',
  'EC analysis', 'Mortgage', 'Bank charge', 'Court attachment', 'Civil litigation', 'Acquisition notices', 'Government claims', 'Tenancy', 'Easements', 'Possession disputes',
  'Site inspection', 'Actual possession', 'Encroachment', 'Flood risk', 'Waterbody restrictions', 'CRZ', 'Environmental clearance', 'Forest restrictions', 'Fire safety', 'Infrastructure availability',
  'Cross-document verification', 'Contradiction detection', 'Missing-document detection', 'Ownership graph', 'Regulatory simulation', 'Risk prediction', 'Scenario analysis', 'Alternative interpretations', 'Professional validation', 'Final decision report',
] as const

export type Dimension = {
  code: string
  index: number
  label: string
  group: string
  groupCode: string
  focus: string
}

export const DIMENSIONS: Dimension[] = DIMENSION_LABELS.map((label, position) => {
  const index = position + 1
  const group = DIMENSION_GROUPS[Math.floor(position / 10)]!
  return {
    code: `D${String(index).padStart(3, '0')}`,
    index,
    label,
    group: group.label,
    groupCode: group.code,
    focus: group.focus,
  }
})

export const DIMENSION_STATUSES = ['Not evaluated', 'Insufficient evidence', 'No issue', 'Observation', 'Potential defect', 'Confirmed defect', 'Data mismatch', 'Missing evidence', 'Requires professional review'] as const

/** §10.2 combinatorial (NCR) analysis pairs — intelligence invisible in isolation. */
export const COMBINATORIAL_ANALYSES = [
  { key: 'title_ec_mortgage', dimensions: ['D003', 'D071', 'D072'], intelligence: 'Ownership and registered charge assessment' },
  { key: 'parent_patta_fmb', dimensions: ['D002', 'D011', 'D015'], intelligence: 'Extent and boundary reconciliation' },
  { key: 'survey_gps_maps', dimensions: ['D018', 'D021', 'D022'], intelligence: 'Spatial discrepancy assessment' },
  { key: 'masterplan_go_approval', dimensions: ['D036', 'D038', 'D040'], intelligence: 'Historical regulatory applicability' },
  { key: 'layout_osr_road', dimensions: ['D041', 'D049', 'D048'], intelligence: 'Layout compliance and handover assessment' },
  { key: 'rera_project_approvals', dimensions: ['D052', 'D055', 'D042'], intelligence: 'Development compliance' },
  { key: 'value_deed_guideline', dimensions: ['D062', 'D063', 'D061'], intelligence: 'Transaction valuation anomalies' },
  { key: 'case_ec_chain', dimensions: ['D075', 'D071', 'D003'], intelligence: 'Litigation and title risk assessment' },
  { key: 'waterbody_survey_masterplan', dimensions: ['D029', 'D018', 'D036'], intelligence: 'Environmental and planning constraints' },
  { key: 'all_dimensions', dimensions: ['*'], intelligence: 'Consolidated due diligence' },
] as const

/** §10.3 quantum-inspired reasoning methods (computational analogies, not legal proof). */
export const REASONING_METHODS = [
  { key: 'superposition', label: 'Superposition-inspired hypothesis management', detail: 'Maintain multiple possible interpretations until evidence resolves them.' },
  { key: 'entanglement', label: 'Entanglement-inspired relationship detection', detail: 'Identify dependencies between ownership, survey, approval and regulation records.' },
  { key: 'annealing', label: 'Quantum annealing-inspired optimisation', detail: 'Prioritise the most consequential unresolved property risks.' },
  { key: 'interference', label: 'Interference-inspired contradiction analysis', detail: 'Identify evidence that supports or weakens competing hypotheses.' },
  { key: 'vector', label: 'N-dimensional vector analysis', detail: 'Represent each property risk and compliance profile as a vector.' },
  { key: 'combinatorial', label: 'Combinatorial optimisation', detail: 'Identify missing document combinations and verification priorities.' },
  { key: 'bayesian', label: 'Bayesian evidence updating', detail: 'Revise confidence when new independently verified evidence arrives.' },
] as const

// -------------------------------------------------------------------------- risk

/** §12 risk categories, each scored out of 100 independently. */
export const RISK_CATEGORIES = [
  { key: 'ownership_title', label: 'Ownership and title', dimensions: ['D001', 'D002', 'D003', 'D004', 'D005', 'D006', 'D007', 'D008', 'D009', 'D010'] },
  { key: 'revenue_records', label: 'Revenue records', dimensions: ['D011', 'D012', 'D013', 'D014', 'D015', 'D016', 'D017', 'D018', 'D019', 'D020'] },
  { key: 'survey_boundary', label: 'Survey and boundary', dimensions: ['D021', 'D022', 'D023', 'D024', 'D025', 'D026', 'D027', 'D028', 'D029', 'D030'] },
  { key: 'planning_approvals', label: 'Planning and approvals', dimensions: ['D031', 'D032', 'D033', 'D034', 'D035', 'D036', 'D037', 'D038', 'D039', 'D040', 'D041', 'D042', 'D043', 'D044', 'D045', 'D046', 'D047', 'D048', 'D049', 'D050'] },
  { key: 'encumbrance_litigation', label: 'Encumbrances and litigation', dimensions: ['D071', 'D072', 'D073', 'D074', 'D075', 'D076', 'D077', 'D078', 'D079', 'D080'] },
  { key: 'environmental', label: 'Environmental restrictions', dimensions: ['D084', 'D085', 'D086', 'D087', 'D088', 'D089'] },
] as const

/** §12 finding kinds — a missing document is never automatically a title defect. */
export const FINDING_KINDS = [
  'Confirmed legal defect', 'Potential legal defect', 'Missing evidence', 'Data mismatch', 'Unverified information',
  'Regulatory restriction', 'Commercial risk', 'Professional opinion required',
] as const

export const RISK_LEVELS = ['Low', 'Medium', 'High', 'Critical'] as const

// ------------------------------------------------------------------------ reports

/** §15 due diligence report sections, in order. */
export const REPORT_SECTIONS = [
  'Company and property identification', 'Executive summary', 'Property description and boundaries', 'Survey number and subdivision details',
  'Historical ownership chain', 'Parent deed and link-document analysis', 'Registration and EC analysis', 'Patta, Chitta and Adangal verification',
  'A-Register and FMB analysis', 'Land classification', 'Survey and extent reconciliation', 'DTCP / CMDA / Panchayat jurisdiction',
  'Planning and building approval', 'Applicable Government Orders', 'RERA applicability and compliance', 'Guideline and market valuation',
  'Mortgage and encumbrance analysis', 'Litigation and dispute search', 'Environmental and statutory restrictions', 'Missing documents',
  'Legal risk assessment', 'Development feasibility', 'Recommended corrective actions', 'Advocate verification and opinion',
  'Final due diligence conclusion',
] as const

/** §15 professional approval workflow, in order. */
export const APPROVAL_WORKFLOW = [
  { step: 1, role: 'AI Preliminary Assessment', detail: 'Document extraction, ownership chain and regulatory checks.' },
  { step: 2, role: 'Document Verification Officer', detail: 'Validate documents against originals and official sources.' },
  { step: 3, role: 'Property Legal Analyst', detail: 'Review title, discrepancies and legal provisions.' },
  { step: 4, role: 'Advocate / Legal Professional', detail: 'Professional legal opinion and identified limitations.' },
  { step: 5, role: 'Final Approval', detail: 'Authorised reviewer signs off on the final report.' },
] as const

export const REVIEW_DECISIONS = ['Pending', 'Approved', 'Approved with observations', 'Returned for correction', 'Rejected'] as const
export const REPORT_STATUSES = ['Draft', 'AI preliminary', 'Under verification', 'Under legal review', 'Pending professional opinion', 'Approved', 'Issued', 'Superseded'] as const
export const REPORT_FORMATS = ['html', 'csv', 'json'] as const

// ------------------------------------------------------------------- AI agents

/** §11 specialised property AI agents. */
export const AI_AGENTS = [
  { key: 'property_master', name: 'Property Master Agent', responsibility: 'Property creation and master records' },
  { key: 'document_ocr', name: 'Document OCR Agent', responsibility: 'Scanned document processing' },
  { key: 'tamil_document', name: 'Tamil Document Agent', responsibility: 'Tamil legal document understanding' },
  { key: 'title_verification', name: 'Title Verification Agent', responsibility: 'Ownership chain analysis' },
  { key: 'ec_intelligence', name: 'EC Intelligence Agent', responsibility: 'Registered encumbrance extraction' },
  { key: 'land_record', name: 'Land Record Agent', responsibility: 'Patta, Chitta, FMB comparison' },
  { key: 'survey_intelligence', name: 'Survey Intelligence Agent', responsibility: 'Survey and subdivision analysis' },
  { key: 'gis_intelligence', name: 'GIS Intelligence Agent', responsibility: 'Geographic and boundary analysis' },
  { key: 'dtcp_regulatory', name: 'DTCP Regulatory Agent', responsibility: 'DTCP rules' },
  { key: 'cmda_regulatory', name: 'CMDA Regulatory Agent', responsibility: 'Chennai planning regulations' },
  { key: 'panchayat', name: 'Panchayat Agent', responsibility: 'Local-body rules' },
  { key: 'rera_intelligence', name: 'RERA Intelligence Agent', responsibility: 'RERA compliance' },
  { key: 'go_research', name: 'GO Research Agent', responsibility: 'Government Orders and notifications' },
  { key: 'valuation', name: 'Valuation Agent', responsibility: 'Historical and market value analysis' },
  { key: 'drawing_analysis', name: 'Drawing Analysis Agent', responsibility: 'Building and layout drawing review' },
  { key: 'litigation', name: 'Litigation Agent', responsibility: 'Property dispute intelligence' },
  { key: 'risk_assessment', name: 'Risk Assessment Agent', responsibility: 'Cross-dimensional risk assessment' },
  { key: 'due_diligence', name: 'Due Diligence Agent', responsibility: 'Consolidated legal report' },
  { key: 'audit', name: 'Audit Agent', responsibility: 'Evidence and validation audit' },
  { key: 'ceo_property', name: 'CEO Property Intelligence Agent', responsibility: 'Group-level property intelligence' },
] as const

// ------------------------------------------------------------- special checks

/** §16 additional intelligence features, enabled per property applicability. */
export const SPECIAL_CHECKS = [
  { key: 'family_ownership', label: 'Family ownership intelligence', detail: 'Family tree, inheritance and partition analysis' },
  { key: 'corporate_ownership', label: 'Corporate ownership', detail: 'Subsidiary, JV, director and authorised signatory relationships' },
  { key: 'property_acquisition', label: 'Property acquisition', detail: 'Acquisition due diligence and investment checklist' },
  { key: 'land_acquisition', label: 'Land acquisition', detail: 'Government acquisition notices and proceedings' },
  { key: 'ceiling_land_reforms', label: 'Ceiling and land reforms', detail: 'Applicable land ceiling and exemption records' },
  { key: 'religious_charitable', label: 'Religious and charitable property', detail: 'Trust, temple and endowment property restrictions' },
  { key: 'waqf', label: 'Waqf property', detail: 'Applicable Waqf records and legal restrictions' },
  { key: 'assigned_land', label: 'Assigned land', detail: 'Government assignment conditions and transfer restrictions' },
  { key: 'inam_grants', label: 'Inam and historical grants', detail: 'Historical land tenure and relevant records' },
  { key: 'waterbody', label: 'Waterbody restrictions', detail: 'Lake, tank, channel and watercourse mapping' },
  { key: 'coastal_crz', label: 'Coastal restrictions', detail: 'CRZ applicability and clearance' },
  { key: 'heritage', label: 'Heritage restrictions', detail: 'Protected monument and heritage controls' },
  { key: 'forest', label: 'Forest restrictions', detail: 'Forest classification and permissions' },
  { key: 'mining', label: 'Mining restrictions', detail: 'Quarry, mineral and prohibited activity checks' },
  { key: 'road_widening', label: 'Road widening', detail: 'Proposed acquisition and road alignment' },
  { key: 'utility_easements', label: 'Utility easements', detail: 'Electricity, pipelines and access rights' },
  { key: 'tenancy', label: 'Tenancy intelligence', detail: 'Occupancy, rent, lease and eviction disputes' },
  { key: 'mortgage', label: 'Mortgage intelligence', detail: 'Bank loans, charges and release verification' },
  { key: 'property_tax', label: 'Property tax', detail: 'Assessment, arrears and payment history' },
  { key: 'construction_deviation', label: 'Construction intelligence', detail: 'Actual vs sanctioned building comparison' },
  { key: 'insurance', label: 'Property insurance', detail: 'Insurance and claim records' },
  { key: 'sale_disposal', label: 'Sale and disposal', detail: 'Buyer verification and transfer checklist' },
  { key: 'litigation_monitoring', label: 'Litigation monitoring', detail: 'Court case and order updates' },
  { key: 'regulatory_monitoring', label: 'Regulatory monitoring', detail: 'New GO, amendment and rule alerts' },
  { key: 'inheritance_succession', label: 'Property inheritance', detail: 'Succession and legal heir tracking' },
  { key: 'asset_consolidation', label: 'Asset consolidation', detail: 'Group-company-wide land bank reporting' },
  { key: 'physical_inspection', label: 'Physical inspection and encroachment', detail: 'Site condition, possession and encroachment evidence' },
] as const

export const SPECIAL_CHECK_STATUSES = ['Not applicable', 'Not started', 'In progress', 'Clear', 'Restriction identified', 'Requires professional review'] as const

// ------------------------------------------------------------------------ audit

/** Append-only audit vocabulary. `writePropertyAudit` rejects anything else. */
export const AUDIT_ACTIONS = [
  'property.created', 'property.updated', 'property.deleted', 'property.status_changed',
  'parcel.created', 'parcel.updated', 'parcel.deleted',
  'survey.created', 'survey.updated', 'survey.deleted',
  'document.uploaded', 'document.classified', 'document.extracted', 'document.validated',
  'document.approved', 'document.rejected', 'document.downloaded', 'document.viewed', 'document.deleted',
  'deed.created', 'deed.updated', 'deed.deleted', 'deed.linked',
  'owner.created', 'owner.updated', 'interest.created', 'interest.updated', 'interest.deleted',
  'government_record.created', 'government_record.updated', 'government_record.deleted',
  'verification.created', 'verification.updated', 'verification.completed',
  'approval.created', 'approval.updated', 'approval.lifecycle', 'drawing.uploaded', 'drawing.compared',
  'regulation.created', 'regulation.updated', 'regulation.deleted', 'go.created', 'go.updated',
  'rule.created', 'rule.updated', 'rule.evaluated',
  'rera.created', 'rera.updated', 'disclosure.created', 'complaint.created',
  'valuation.created', 'valuation.updated', 'transaction.created',
  'case.created', 'case.updated', 'order.created', 'claim.created',
  'compliance.created', 'compliance.updated', 'task.created', 'task.updated',
  'lease.created', 'lease.updated', 'receipt.created',
  'charge.created', 'charge.updated', 'tax.created', 'insurance.created', 'inspection.created',
  'analysis.created', 'risk.assessed', 'dimension.evaluated', 'contradiction.detected',
  'report.generated', 'report.reviewed', 'report.approved', 'report.issued', 'report.downloaded',
  'ai.asked', 'config.updated', 'requirement.updated', 'special_check.updated',
] as const

export type AuditAction = (typeof AUDIT_ACTIONS)[number]

export const AUDIT_ENTITY_TYPES = [
  'property', 'parcel', 'survey', 'document', 'deed', 'owner', 'interest', 'government_record', 'verification',
  'approval', 'drawing', 'regulation', 'rule', 'rera', 'valuation', 'transaction', 'case', 'order', 'claim',
  'compliance', 'task', 'lease', 'charge', 'tax', 'insurance', 'inspection', 'analysis', 'risk', 'report',
  'config', 'requirement', 'special_check',
] as const

// ----------------------------------------------------------------- traceability

/** §6 of the scope lock: requirement traceability matrix statuses. */
export const REQUIREMENT_STATUSES = ['Pending', 'Development', 'Testing', 'Complete', 'Blocked', 'Not Applicable'] as const
export const REQUIREMENT_PRIORITIES = ['Critical', 'High', 'Medium'] as const

// ------------------------------------------------------------------ engine config

export const ENGINE_CONFIG_DEFAULTS = {
  defaultState: 'Tamil Nadu',
  defaultJurisdictionScope: 'State',
  extentTolerancePercent: 2,
  titleChainLookbackYears: 60,
  ecLookbackYears: 30,
  guidelineValueLookbackYears: 25,
  autoRunRulesEngine: true,
  autoRunDimensionAnalysis: true,
  requireProfessionalApprovalForReports: true,
  treatOcrAsVerifiedEvidence: false,
  treatPattaAsConclusiveOwnership: false,
  treatEcAsClearTitle: false,
  treatSatelliteImageryAsCadastralBoundary: false,
  companyLevelAccessIsolation: true,
  immutableAudit: true,
  bitemporalOwnership: true,
} as const

export type EngineConfig = typeof ENGINE_CONFIG_DEFAULTS

/** Non-negotiable architecture rules surfaced in the configuration view. */
export const ARCHITECTURE_RULES = [
  'All records reference the central Company Master through the canonical company_id.',
  'One company supports unlimited properties.',
  'One property supports multiple parcels and survey numbers.',
  'Every document links to the correct property, parcel, ownership event and legal subject.',
  'No historical document or ownership record is ever overwritten.',
  'All regulatory rules are versioned by effective date and jurisdiction.',
  'RAG retrieves only from verified document collections and preserves source references.',
  'All AI conclusions show supporting evidence.',
  'No automated AI output is represented as a certified legal opinion.',
  'Private infrastructure and strict company-level access isolation are mandatory.',
] as const
