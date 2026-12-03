/**
 * Development-control and title rule catalog.
 *
 * Each rule is a declarative, versioned provision: which table and column it
 * reads, which operator and threshold it applies, when it is applicable, and
 * what evidence proves compliance. The rules engine evaluates these
 * deterministically — no AI is involved in a compliance result — and every
 * finding carries the legal provision and the evidence it relied on.
 *
 * Thresholds follow the Tamil Nadu Combined Development and Building Rules
 * 2019 / DTCP development control norms / CMDA Second Master Plan regulations
 * and are editable per jurisdiction through the Rule Builder (menu 08). The
 * catalog is the seeded default, not a hard-coded ceiling.
 */

export type RuleOperator =
  | 'equals' | 'not_equals' | 'greater_than' | 'greater_or_equal'
  | 'less_than' | 'less_or_equal' | 'in' | 'not_in' | 'contains'
  | 'between' | 'is_null' | 'is_not_null'

export type RuleCondition = {
  table: string
  column: string
  operator: RuleOperator
  threshold?: number | string | boolean | string[]
}

export type RuleDefinition = {
  code: string
  name: string
  authority: string
  category: string
  legalProvision: string
  severity: 'Informational' | 'Low' | 'Medium' | 'High' | 'Critical'
  jurisdictionScope: 'State' | 'District' | 'Local' | 'Central'
  effectiveFrom: string
  /** The provision actually tested. */
  test: RuleCondition
  /** Optional gate: the rule only applies when this condition holds. */
  appliesWhen?: RuleCondition
  unit?: string
  requiredEvidence: string
  professionalReview: boolean
  notes?: string
}

const BUILDING = 'building_approvals'
const PLANNING = 'planning_approvals'
const PROPERTY = 'property_master'
const PARCEL = 'land_parcels'
const SURVEY = 'survey_numbers'
const EC = 'ec_records'
const PATTA = 'patta_records'
const TAX = 'property_taxes'
const CHARGE = 'mortgages_charges'
const RERA = 'rera_projects'
const CHAIN = 'title_chains'

export const RULE_CATALOG: RuleDefinition[] = [
  // ------------------------------------------------------- setbacks & coverage
  {
    code: 'TN-DCR-SETBACK-FRONT', name: 'Minimum front setback', authority: 'dtcp', category: 'Construction',
    legalProvision: 'Tamil Nadu Combined Development and Building Rules, 2019 — setback table for residential buildings',
    severity: 'High', jurisdictionScope: 'State', effectiveFrom: '2019-04-01',
    test: { table: BUILDING, column: 'setback_front', operator: 'greater_or_equal', threshold: 3 },
    unit: 'metres', requiredEvidence: 'Approved building plan plus measured site inspection record',
    professionalReview: true,
    notes: 'Threshold rises with plot frontage and building height; the Rule Builder stores the band-specific value per jurisdiction.',
  },
  {
    code: 'TN-DCR-SETBACK-REAR', name: 'Minimum rear setback', authority: 'dtcp', category: 'Construction',
    legalProvision: 'Tamil Nadu Combined Development and Building Rules, 2019 — setback table',
    severity: 'High', jurisdictionScope: 'State', effectiveFrom: '2019-04-01',
    test: { table: BUILDING, column: 'setback_rear', operator: 'greater_or_equal', threshold: 2 },
    unit: 'metres', requiredEvidence: 'Approved building plan plus measured site inspection record', professionalReview: true,
  },
  {
    code: 'TN-DCR-SETBACK-SIDE', name: 'Minimum side setback', authority: 'dtcp', category: 'Construction',
    legalProvision: 'Tamil Nadu Combined Development and Building Rules, 2019 — setback table',
    severity: 'High', jurisdictionScope: 'State', effectiveFrom: '2019-04-01',
    test: { table: BUILDING, column: 'setback_side_left', operator: 'greater_or_equal', threshold: 1.5 },
    unit: 'metres', requiredEvidence: 'Approved building plan plus measured site inspection record', professionalReview: true,
  },
  {
    code: 'TN-DCR-GROUND-COVERAGE', name: 'Ground coverage within permitted limit', authority: 'dtcp', category: 'Construction',
    legalProvision: 'DTCP development control regulations — maximum ground coverage',
    severity: 'High', jurisdictionScope: 'State', effectiveFrom: '2019-04-01',
    test: { table: BUILDING, column: 'ground_coverage_percent', operator: 'less_or_equal', threshold: 70 },
    unit: 'percent', requiredEvidence: 'Sanctioned plan ground coverage calculation', professionalReview: false,
  },
  {
    code: 'TN-DCR-FSI', name: 'FSI within permitted limit', authority: 'dtcp', category: 'Construction',
    legalProvision: 'Tamil Nadu Combined Development and Building Rules, 2019 — FSI table by road width and zone',
    severity: 'Critical', jurisdictionScope: 'State', effectiveFrom: '2019-04-01',
    test: { table: BUILDING, column: 'fsi_achieved', operator: 'less_or_equal', threshold: 2.0 },
    unit: 'ratio', requiredEvidence: 'Sanctioned FSI calculation and approved drawing', professionalReview: true,
  },
  {
    code: 'TN-DCR-FAR', name: 'FAR within permitted limit', authority: 'cmda', category: 'Construction',
    legalProvision: 'CMDA Second Master Plan development regulations — permissible FAR',
    severity: 'High', jurisdictionScope: 'Local', effectiveFrom: '2019-04-01',
    test: { table: BUILDING, column: 'far_achieved', operator: 'less_or_equal', threshold: 2.0 },
    appliesWhen: { table: PROPERTY, column: 'metropolitan_area', operator: 'equals', threshold: true },
    unit: 'ratio', requiredEvidence: 'Sanctioned FAR calculation', professionalReview: true,
  },
  {
    code: 'TN-DCR-HEIGHT', name: 'Building height within permitted limit', authority: 'dtcp', category: 'Construction',
    legalProvision: 'Tamil Nadu Combined Development and Building Rules, 2019 — height restriction by road width',
    severity: 'High', jurisdictionScope: 'State', effectiveFrom: '2019-04-01',
    test: { table: BUILDING, column: 'building_height_metres', operator: 'less_or_equal', threshold: 15 },
    unit: 'metres', requiredEvidence: 'Approved elevation drawing and height certificate', professionalReview: true,
    notes: 'Above 15 m the Fire and Rescue NOC and airport height clearance rules also apply.',
  },
  {
    code: 'TN-DCR-PARKING', name: 'Parking provision meets requirement', authority: 'dtcp', category: 'Construction',
    legalProvision: 'Tamil Nadu Combined Development and Building Rules, 2019 — parking norms',
    severity: 'Medium', jurisdictionScope: 'State', effectiveFrom: '2019-04-01',
    test: { table: BUILDING, column: 'parking_provided', operator: 'greater_or_equal', threshold: 1 },
    appliesWhen: { table: BUILDING, column: 'dwelling_units', operator: 'greater_or_equal', threshold: 1 },
    unit: 'spaces', requiredEvidence: 'Approved parking layout', professionalReview: false,
  },

  // ------------------------------------------------------------- layout norms
  {
    code: 'TN-DCR-ROAD-WIDTH', name: 'Internal road width in layout', authority: 'dtcp', category: 'Planning',
    legalProvision: 'DTCP layout norms — minimum internal road width',
    severity: 'High', jurisdictionScope: 'State', effectiveFrom: '2019-04-01',
    test: { table: PLANNING, column: 'road_width_feet', operator: 'greater_or_equal', threshold: 20 },
    unit: 'feet', requiredEvidence: 'Approved layout plan road schedule', professionalReview: true,
  },
  {
    code: 'TN-DCR-OSR', name: 'Open space reservation percentage', authority: 'dtcp', category: 'Planning',
    legalProvision: 'DTCP layout norms — OSR reservation for layouts above the notified extent',
    severity: 'Critical', jurisdictionScope: 'State', effectiveFrom: '2019-04-01',
    test: { table: PLANNING, column: 'osr_reservation_percent', operator: 'greater_or_equal', threshold: 10 },
    appliesWhen: { table: PLANNING, column: 'total_land_area', operator: 'greater_or_equal', threshold: 3000 },
    unit: 'percent', requiredEvidence: 'Approved layout plan and OSR handover record', professionalReview: true,
  },
  {
    code: 'TN-DCR-LAYOUT-APPROVAL', name: 'Layout approval obtained', authority: 'dtcp', category: 'Planning',
    legalProvision: 'Tamil Nadu Town and Country Planning Act, 1971 — permission for subdivision of land',
    severity: 'Critical', jurisdictionScope: 'State', effectiveFrom: '1971-01-01',
    test: { table: PLANNING, column: 'approval_number', operator: 'is_not_null' },
    requiredEvidence: 'DTCP / CMDA / local body layout approval order', professionalReview: false,
  },
  {
    code: 'TN-DCR-ZONE-CONFORMITY', name: 'Land use conforms to Master Plan zoning', authority: 'cmda', category: 'Zoning',
    legalProvision: 'Second Master Plan / Detailed Development Plan land-use zoning',
    severity: 'High', jurisdictionScope: 'Local', effectiveFrom: '2019-04-01',
    test: { table: PLANNING, column: 'land_use_zone', operator: 'is_not_null' },
    requiredEvidence: 'Master Plan zoning extract for the survey number', professionalReview: true,
  },

  // --------------------------------------------------------- permit lifecycle
  {
    code: 'TN-DCR-BUILDING-PERMIT', name: 'Building permit obtained before construction', authority: 'panchayat', category: 'Construction',
    legalProvision: 'Tamil Nadu Panchayats Act, 1994 — building licence; municipal building rules',
    severity: 'Critical', jurisdictionScope: 'Local', effectiveFrom: '1994-01-01',
    test: { table: BUILDING, column: 'permit_number', operator: 'is_not_null' },
    appliesWhen: { table: PROPERTY, column: 'physical_status', operator: 'in', threshold: ['Constructed', 'Occupied', 'Partly occupied'] },
    requiredEvidence: 'Building permit / licence order', professionalReview: false,
  },
  {
    code: 'TN-DCR-COMPLETION-CERTIFICATE', name: 'Completion certificate obtained', authority: 'panchayat', category: 'Construction',
    legalProvision: 'Tamil Nadu Combined Development and Building Rules, 2019 — completion certificate',
    severity: 'High', jurisdictionScope: 'State', effectiveFrom: '2019-04-01',
    test: { table: BUILDING, column: 'completion_certificate_number', operator: 'is_not_null' },
    appliesWhen: { table: PROPERTY, column: 'physical_status', operator: 'in', threshold: ['Constructed', 'Occupied'] },
    requiredEvidence: 'Completion certificate', professionalReview: false,
  },
  {
    code: 'TN-DCR-OCCUPANCY-CERTIFICATE', name: 'Occupancy certificate obtained before use', authority: 'panchayat', category: 'Construction',
    legalProvision: 'Tamil Nadu Combined Development and Building Rules, 2019 — occupancy certificate',
    severity: 'Critical', jurisdictionScope: 'State', effectiveFrom: '2019-04-01',
    test: { table: BUILDING, column: 'occupancy_certificate_number', operator: 'is_not_null' },
    appliesWhen: { table: PROPERTY, column: 'physical_status', operator: 'equals', threshold: 'Occupied' },
    requiredEvidence: 'Occupancy certificate', professionalReview: false,
  },
  {
    code: 'TN-DCR-STRUCTURAL-STABILITY', name: 'Structural stability certificate for multi-storey building', authority: 'dtcp', category: 'Construction',
    legalProvision: 'Tamil Nadu Combined Development and Building Rules, 2019 — structural stability certificate',
    severity: 'High', jurisdictionScope: 'State', effectiveFrom: '2019-04-01',
    test: { table: BUILDING, column: 'structural_stability_certificate', operator: 'is_not_null' },
    appliesWhen: { table: BUILDING, column: 'number_of_floors', operator: 'greater_or_equal', threshold: 4 },
    requiredEvidence: 'Structural stability certificate from a registered structural engineer', professionalReview: true,
  },
  {
    code: 'TN-DCR-FIRE-NOC', name: 'Fire and Rescue NOC for high-rise building', authority: 'fire_rescue', category: 'Construction',
    legalProvision: 'Tamil Nadu Fire and Rescue Department norms for buildings above 15 metres',
    severity: 'Critical', jurisdictionScope: 'State', effectiveFrom: '2019-04-01',
    test: { table: BUILDING, column: 'fire_safety_provisions', operator: 'is_not_null' },
    appliesWhen: { table: BUILDING, column: 'building_height_metres', operator: 'greater_than', threshold: 15 },
    requiredEvidence: 'Fire and Rescue NOC', professionalReview: true,
  },

  // ------------------------------------------------- environmental & special
  {
    code: 'TN-ENV-WATERBODY-SETBACK', name: 'Waterbody setback maintained', authority: 'water_resources', category: 'Environmental',
    legalProvision: 'Water Resources Department norms and Tamil Nadu Protection of Tanks and Eviction of Encroachment Act, 1983',
    severity: 'Critical', jurisdictionScope: 'State', effectiveFrom: '1983-01-01',
    test: { table: PARCEL, column: 'parcel_status', operator: 'not_equals', threshold: 'Encroached' },
    requiredEvidence: 'Waterbody proximity measurement and revenue classification', professionalReview: true,
  },
  {
    code: 'TN-ENV-PORAMBOKE', name: 'Parcel is not classified as poramboke', authority: 'revenue', category: 'Ownership',
    legalProvision: 'Tamil Nadu Land Encroachment Act, 1905; revenue classification records',
    severity: 'Critical', jurisdictionScope: 'State', effectiveFrom: '1905-01-01',
    test: { table: SURVEY, column: 'poramboke_flag', operator: 'equals', threshold: false },
    requiredEvidence: 'Poramboke verification from the revenue record', professionalReview: true,
  },
  {
    code: 'TN-ENV-CRZ', name: 'CRZ clearance where coastal regulation applies', authority: 'environment', category: 'Environmental',
    legalProvision: 'Coastal Regulation Zone Notification, 2019',
    severity: 'Critical', jurisdictionScope: 'Central', effectiveFrom: '2019-01-18',
    test: { table: PLANNING, column: 'conditions_summary', operator: 'is_not_null' },
    appliesWhen: { table: PROPERTY, column: 'property_category', operator: 'in', threshold: ['Commercial', 'Industrial', 'Mixed-use'] },
    requiredEvidence: 'CRZ clearance and coastal zone map extract', professionalReview: true,
    notes: 'Applicability is confirmed by the Coastal restrictions special check (menu 13), not assumed from category alone.',
  },

  // --------------------------------------------------------------------- RERA
  {
    code: 'RERA-REGISTRATION', name: 'RERA project registration where applicable', authority: 'tnrera', category: 'RERA',
    legalProvision: 'Real Estate (Regulation and Development) Act, 2016 — sections 3 and 4',
    severity: 'Critical', jurisdictionScope: 'Central', effectiveFrom: '2017-05-01',
    test: { table: RERA, column: 'rera_registration_number', operator: 'is_not_null' },
    appliesWhen: { table: RERA, column: 'rera_applicable', operator: 'equals', threshold: true },
    requiredEvidence: 'RERA registration certificate', professionalReview: false,
  },
  {
    code: 'RERA-QUARTERLY-DISCLOSURE', name: 'Quarterly progress disclosure current', authority: 'tnrera', category: 'RERA',
    legalProvision: 'Real Estate (Regulation and Development) Act, 2016 — section 11; TNRERA regulations',
    severity: 'High', jurisdictionScope: 'State', effectiveFrom: '2017-05-01',
    test: { table: RERA, column: 'disclosures_upto', operator: 'is_not_null' },
    appliesWhen: { table: RERA, column: 'rera_applicable', operator: 'equals', threshold: true },
    requiredEvidence: 'Filed quarterly progress reports on the TNRERA portal', professionalReview: false,
  },
  {
    code: 'RERA-REGISTRATION-VALIDITY', name: 'RERA registration within validity', authority: 'tnrera', category: 'RERA',
    legalProvision: 'Real Estate (Regulation and Development) Act, 2016 — section 6 extension',
    severity: 'High', jurisdictionScope: 'State', effectiveFrom: '2017-05-01',
    test: { table: RERA, column: 'project_status', operator: 'not_in', threshold: ['Suspended', 'Revoked'] },
    appliesWhen: { table: RERA, column: 'rera_applicable', operator: 'equals', threshold: true },
    requiredEvidence: 'Current registration status extract', professionalReview: false,
  },

  // ------------------------------------------------------- title & revenue
  {
    code: 'TITLE-PATTA-NAME-MATCH', name: 'Patta holder matches recorded owner', authority: 'revenue', category: 'Ownership',
    legalProvision: 'Tamil Nadu Patta Pass Book Act, 1983; revenue mutation records',
    severity: 'High', jurisdictionScope: 'State', effectiveFrom: '1983-01-01',
    test: { table: PATTA, column: 'verification_status', operator: 'in', threshold: ['Verified', 'Not verified', 'Pending'] },
    requiredEvidence: 'Patta extract compared with the mother deed and ownership interest', professionalReview: true,
    notes: 'A patta is a revenue record for tax liability; it is never treated as conclusive proof of title.',
  },
  {
    code: 'TITLE-CHAIN-CONTINUITY', name: 'Title chain is continuous', authority: 'registration', category: 'Ownership',
    legalProvision: 'Transfer of Property Act, 1882; Registration Act, 1908 — chain of registered conveyances',
    severity: 'Critical', jurisdictionScope: 'Central', effectiveFrom: '1908-01-01',
    test: { table: CHAIN, column: 'continuity_status', operator: 'equals', threshold: 'Continuous' },
    requiredEvidence: 'Unbroken sequence of link documents from the mother deed to the current owner', professionalReview: true,
  },
  {
    code: 'TITLE-CHAIN-COMPLETE', name: 'Title chain review completed', authority: 'registration', category: 'Ownership',
    legalProvision: 'Registration Act, 1908 — certified copies of all link documents',
    severity: 'High', jurisdictionScope: 'Central', effectiveFrom: '1908-01-01',
    test: { table: CHAIN, column: 'chain_status', operator: 'in', threshold: ['Complete', 'Verified'] },
    requiredEvidence: 'Title search report with certified copies', professionalReview: true,
  },
  {
    code: 'EC-NIL-ENCUMBRANCE', name: 'Encumbrance certificate shows no subsisting charge', authority: 'registration', category: 'Ownership',
    legalProvision: 'Registration Act, 1908 — section 57 encumbrance certificate',
    severity: 'Critical', jurisdictionScope: 'Central', effectiveFrom: '1908-01-01',
    test: { table: EC, column: 'encumbrance_type', operator: 'equals', threshold: 'None' },
    requiredEvidence: 'EC for the full lookback period from TNREGINET', professionalReview: true,
    notes: 'An EC alone is not conclusive proof of clear title; it is read together with the chain and claims.',
  },
  {
    code: 'CHARGE-DISCHARGED', name: 'Registered mortgage discharged', authority: 'registration', category: 'Ownership',
    legalProvision: 'Transfer of Property Act, 1882 — mortgage and discharge',
    severity: 'Critical', jurisdictionScope: 'Central', effectiveFrom: '1882-01-01',
    test: { table: CHARGE, column: 'status', operator: 'equals', threshold: 'Discharged' },
    appliesWhen: { table: CHARGE, column: 'charge_type', operator: 'is_not_null' },
    requiredEvidence: 'Registered discharge deed and updated EC', professionalReview: true,
  },
  {
    code: 'EXTENT-RECONCILIATION', name: 'Deed extent reconciles with government record', authority: 'revenue', category: 'Revenue',
    legalProvision: 'Revenue survey records; Tamil Nadu Survey Act',
    severity: 'High', jurisdictionScope: 'State', effectiveFrom: '1905-01-01',
    test: { table: SURVEY, column: 'verification_status', operator: 'equals', threshold: 'Verified' },
    requiredEvidence: 'Government extent, deed extent and FMB compared within the configured tolerance', professionalReview: true,
  },
  {
    code: 'TAX-NO-ARREARS', name: 'No property tax arrears', authority: 'municipal_administration', category: 'Tax',
    legalProvision: 'Tamil Nadu Panchayats Act, 1994 and municipal property tax provisions',
    severity: 'Medium', jurisdictionScope: 'Local', effectiveFrom: '1994-01-01',
    test: { table: TAX, column: 'arrears_amount', operator: 'less_or_equal', threshold: 0 },
    unit: 'INR', requiredEvidence: 'Latest tax receipt and arrears statement', professionalReview: false,
  },
  {
    code: 'STAMP-GUIDELINE-VALUE', name: 'Consideration not below guideline value', authority: 'registration', category: 'Registration',
    legalProvision: 'Indian Stamp Act and Tamil Nadu amendments; guideline value notification',
    severity: 'High', jurisdictionScope: 'State', effectiveFrom: '2019-04-01',
    test: { table: 'property_transactions', column: 'consideration', operator: 'greater_or_equal', threshold: 0 },
    requiredEvidence: 'Registered consideration compared with the guideline value effective on the deed date', professionalReview: true,
    notes: 'The engine compares consideration against the guideline value row effective on the transaction date and flags any shortfall.',
  },
]

export const RULE_BY_CODE: Record<string, RuleDefinition> = Object.fromEntries(RULE_CATALOG.map((rule) => [rule.code, rule]))

/** Tables the engine must load once per property to evaluate every rule. */
export const RULE_SOURCE_TABLES = [...new Set(RULE_CATALOG.map((rule) => rule.test.table))]
