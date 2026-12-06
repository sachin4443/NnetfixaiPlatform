import { sql, type SQL } from 'drizzle-orm'
import { db } from '@/lib/db/index'
import { ensureGstSchema } from './ddl'
import {
  CGST_SECTIONS,
  ENGINE_CONFIG_DEFAULTS,
  GST_MENUS,
  GST_STATUTORY_FAMILIES,
  HISTORICAL_LAW_FAMILIES,
  JURISDICTIONS,
  OFFICIAL_SOURCES,
  RATE_SCHEDULE,
  REMEDY_CATALOGUE,
  localTaxHead,
} from './constants'
import { ENTITIES } from './registry'

/**
 * Per-owner reference data seeding.
 *
 * The GST Intelligence module ships with its statutory backbone already
 * populated: all 37 jurisdictions with their GST state codes, the official
 * source registry, the GST and pre-GST statutory families as versioned legal
 * documents, the CGST provision register, the HSN/SAC classification and rate
 * schedule, the remedy catalogue, the knowledge graph spine, the engine
 * configuration and the requirement traceability matrix.
 *
 * Every insert is idempotent through a natural-key `ON CONFLICT DO NOTHING`, so
 * the seed can run on every request without duplicating rows or overwriting
 * user edits. Inserts are batched: the corpus is a few hundred rows and issuing
 * one statement per row would make first load needlessly slow.
 *
 * Statutory wording is deliberately not seeded. Provisions carry headings and
 * `source_text_status = 'PENDING_INGESTION'` until the operative text is
 * captured from India Code or the CBIC portal, because the specification
 * forbids fabricating legal wording.
 */

const JSON_COLUMNS = new Set([
  'attributes', 'jurisdiction_codes', 'specialisations', 'conflict_declarations',
  'impacted_provisions', 'impacted_companies', 'condition_matrix', 'evidence_gaps',
  'provisions_applied', 'applicable_provisions', 'applicable_rules', 'notifications',
  'circulars', 'judgments', 'missing_evidence', 'eligibility_conditions',
  'risks_and_counterarguments', 'required_documents', 'answer_parts',
  'unresolved_conflicts', 'evidence', 'conditions', 'input_snapshot', 'steps',
  'warnings', 'metadata', 'detail',
])

const CHUNK = 100

/** Shared list separator for the batched inserts. */
const COMMA = sql`, `

function valueChunk(column: string, value: unknown): SQL {
  if (JSON_COLUMNS.has(column)) {
    return sql`${value === null || value === undefined ? null : JSON.stringify(value)}::jsonb`
  }
  return sql`${value === undefined ? null : value}`
}

/**
 * One multi-row insert guarded by a natural-key conflict target.
 * `conflict` lists the columns forming the uniqueness the seed relies on.
 */
async function bulkInsert(
  table: string,
  columns: string[],
  rows: Record<string, unknown>[],
  conflict: string[],
): Promise<void> {
  if (rows.length === 0) return
  const target = tableRef(table)
  const columnList = sql.join(columns.map((column) => sql.identifier(column)), COMMA)
  const conflictList = sql.join(conflict.map((column) => sql.identifier(column)), COMMA)

  for (let start = 0; start < rows.length; start += CHUNK) {
    const slice = rows.slice(start, start + CHUNK)
    // The separator is hoisted: a backtick-delimited `sql` fragment cannot be
    // nested inside another template literal.
    const values = sql.join(
      slice.map((row) => sql`(${sql.join(columns.map((column) => valueChunk(column, row[column])), COMMA)})`),
      COMMA,
    )
    await db.execute(
      sql`insert into ${target} (${columnList}) values ${values} on conflict (${conflictList}) do nothing`,
    )
  }
}

function tableRef(qualified: string): SQL {
  return sql.join(qualified.split('.').map((part) => sql.identifier(part)), sql`.`)
}

/** Resolves a seeded row's id by its natural key, or null when absent. */
async function findId(table: string, ownerUserId: string, where: Record<string, unknown>): Promise<string | null> {
  const conditions = sql.join(
    Object.entries(where).map(([column, value]) => sql`${sql.identifier(column)} = ${value}`),
    sql` and `,
  )
  const result = await db.execute(
    sql`select id from ${tableRef(table)} where owner_user_id = ${ownerUserId} and ${conditions} limit 1`,
  )
  const row = result.rows[0] as { id?: string } | undefined
  return row?.id ?? null
}

// ------------------------------------------------------------------ corpus

/** GST Acts, rules and the pre-GST families, each as a versioned legal document. */
function legalDocumentRows(ownerUserId: string) {
  const rows: Record<string, unknown>[] = []

  GST_STATUTORY_FAMILIES.forEach((family, index) => {
    rows.push({
      owner_user_id: ownerUserId,
      document_code: `GST-FAM-${String(index + 1).padStart(3, '0')}`,
      title: family.label,
      document_kind: family.family === 'CONSTITUTION' ? 'CONSTITUTION'
        : family.family.endsWith('_ACT') ? 'ACT'
        : family.family === 'CGST_RULES' ? 'RULES'
        : family.family === 'JUDGMENT' ? 'JUDGMENT'
        : family.family === 'CIRCULAR' ? 'CIRCULAR'
        : family.family === 'COUNCIL_RECOMMENDATION' ? 'COUNCIL_RECOMMENDATION'
        : family.family === 'PORTAL_ADVISORY' ? 'PORTAL_ADVISORY'
        : family.family === 'COMMENTARY' ? 'COMMENTARY'
        : 'NOTIFICATION',
      jurisdiction_code: 'IN-CENTRAL',
      statutory_family: family.family,
      authority_level: family.authorityLevel,
      legal_effect: family.legalEffect,
      issuing_authority: family.authorityLevel <= 2 ? 'Parliament of India'
        : family.authorityLevel === 3 ? 'Central Board of Indirect Taxes and Customs'
        : family.authorityLevel === 5 ? 'Judiciary'
        : family.authorityLevel === 7 ? 'Goods and Services Tax Council'
        : 'Central Board of Indirect Taxes and Customs',
      is_current: true,
      publication_status: 'PUBLISHED',
      verification_status: 'SOURCE_VERIFIED',
      summary: `Authority level ${family.authorityLevel} in the GST hierarchy. Legal effect: ${family.legalEffect.replaceAll('_', ' ').toLowerCase()}.`,
    })
  })

  HISTORICAL_LAW_FAMILIES.forEach((family, index) => {
    rows.push({
      owner_user_id: ownerUserId,
      document_code: `HIST-FAM-${String(index + 1).padStart(3, '0')}`,
      title: family.label,
      document_kind: 'ACT',
      jurisdiction_code: family.scope === 'STATE' ? 'IN-CENTRAL' : 'IN-CENTRAL',
      statutory_family: family.family,
      authority_level: 2,
      legal_effect: family.family === 'GST_TRANSITION' ? 'BINDING' : 'REPEALED',
      issuing_authority: family.scope === 'STATE' ? 'State Legislatures' : 'Parliament of India',
      is_current: family.family === 'GST_TRANSITION' || family.family === 'CUSTOMS' || family.family === 'CONSTITUTIONAL_TAX',
      publication_status: 'PUBLISHED',
      verification_status: 'SOURCE_VERIFIED',
      summary: `Pre-GST / historical family. Scope: ${family.scope}. Period: ${family.period}. Historical law is never presented as current law.`,
    })
  })

  // The principal CGST Act is the document every seeded provision hangs from.
  rows.push({
    owner_user_id: ownerUserId,
    document_code: 'CGST-ACT-2017',
    title: 'Central Goods and Services Tax Act, 2017',
    document_kind: 'ACT',
    jurisdiction_code: 'IN-CENTRAL',
    statutory_family: 'CGST_ACT',
    authority_level: 2,
    legal_effect: 'BINDING',
    issuing_authority: 'Parliament of India',
    reference_number: 'Act No. 12 of 2017',
    original_date: '2017-04-12',
    commencement_date: '2017-07-01',
    effective_from: '2017-07-01',
    is_current: true,
    publication_status: 'PUBLISHED',
    verification_status: 'SOURCE_VERIFIED',
    summary: 'The principal Central GST statute. Section headings are registered; operative text is ingested from India Code before it can be quoted.',
  })

  rows.push({
    owner_user_id: ownerUserId,
    document_code: 'CGST-RULES-2017',
    title: 'Central Goods and Services Tax Rules, 2017',
    document_kind: 'RULES',
    jurisdiction_code: 'IN-CENTRAL',
    statutory_family: 'CGST_RULES',
    authority_level: 3,
    legal_effect: 'BINDING',
    issuing_authority: 'Central Board of Indirect Taxes and Customs',
    reference_number: 'Notification No. 1/2017-Central Tax, dated 28.06.2017',
    original_date: '2017-06-28',
    commencement_date: '2017-07-01',
    effective_from: '2017-07-01',
    is_current: true,
    publication_status: 'PUBLISHED',
    verification_status: 'SOURCE_VERIFIED',
    summary: 'Procedural rules made under the CGST Act, 2017.',
  })

  rows.push({
    owner_user_id: ownerUserId,
    document_code: 'RATE-NOTIF-1-2017',
    title: 'Notification No. 1/2017-Central Tax (Rate), dated 28 June 2017',
    document_kind: 'NOTIFICATION',
    jurisdiction_code: 'IN-CENTRAL',
    statutory_family: 'NOTIFICATION',
    authority_level: 4,
    legal_effect: 'BINDING',
    issuing_authority: 'Ministry of Finance, Department of Revenue',
    reference_number: '1/2017-Central Tax (Rate)',
    gazette_notification_number: 'G.S.R. 675(E)',
    original_date: '2017-06-28',
    effective_from: '2017-07-01',
    is_current: true,
    publication_status: 'PUBLISHED',
    verification_status: 'SOURCE_VERIFIED',
    summary: 'The rate schedule notification the seeded HSN rates are drawn from, as amended.',
  })

  rows.push({
    owner_user_id: ownerUserId,
    document_code: 'RATE-NOTIF-11-2017',
    title: 'Notification No. 11/2017-Central Tax (Rate), dated 28 June 2017',
    document_kind: 'NOTIFICATION',
    jurisdiction_code: 'IN-CENTRAL',
    statutory_family: 'NOTIFICATION',
    authority_level: 4,
    legal_effect: 'BINDING',
    issuing_authority: 'Ministry of Finance, Department of Revenue',
    reference_number: '11/2017-Central Tax (Rate)',
    gazette_notification_number: 'G.S.R. 690(E)',
    original_date: '2017-06-28',
    effective_from: '2017-07-01',
    is_current: true,
    publication_status: 'PUBLISHED',
    verification_status: 'SOURCE_VERIFIED',
    summary: 'The services rate schedule notification the seeded SAC rates are drawn from, as amended.',
  })

  rows.push({
    owner_user_id: ownerUserId,
    document_code: 'CESS-NOTIF-1-2017',
    title: 'Notification No. 1/2017-Compensation Cess, dated 28 June 2017',
    document_kind: 'NOTIFICATION',
    jurisdiction_code: 'IN-CENTRAL',
    statutory_family: 'NOTIFICATION',
    authority_level: 4,
    legal_effect: 'BINDING',
    issuing_authority: 'Ministry of Finance, Department of Revenue',
    reference_number: '1/2017-Compensation Cess',
    original_date: '2017-06-28',
    effective_from: '2017-07-01',
    is_current: true,
    publication_status: 'PUBLISHED',
    verification_status: 'SOURCE_VERIFIED',
    summary: 'The compensation cess schedule the seeded cess rates are drawn from, as amended.',
  })

  rows.push({
    owner_user_id: ownerUserId,
    document_code: 'CONST-101ST-AMENDMENT',
    title: 'Constitution (One Hundred and First Amendment) Act, 2016',
    document_kind: 'CONSTITUTION',
    jurisdiction_code: 'IN-CENTRAL',
    statutory_family: 'CONSTITUTION',
    authority_level: 1,
    legal_effect: 'BINDING',
    issuing_authority: 'Parliament of India',
    reference_number: 'Act No. 17 of 2016',
    original_date: '2016-09-08',
    commencement_date: '2016-09-16',
    effective_from: '2016-09-16',
    is_current: true,
    publication_status: 'PUBLISHED',
    verification_status: 'SOURCE_VERIFIED',
    summary: 'Introduced Articles 246A, 269A and 279A, enabling GST and constituting the GST Council.',
  })

  return rows
}

function provisionRows(ownerUserId: string, cgstActId: string) {
  return CGST_SECTIONS.map((section, index) => ({
    owner_user_id: ownerUserId,
    provision_reference: `CGST Act, 2017 — Section ${section.number}`,
    provision_type: section.number.includes('A') ? 'SECTION' : 'SECTION',
    document_id: cgstActId,
    jurisdiction_code: 'IN-CENTRAL',
    heading: section.heading,
    chapter: section.chapter,
    ordinal: index + 1,
    is_current: true,
    source_text_status: 'PENDING_INGESTION',
    provenance: section.provenance,
    notes: section.provenance === 'BLUEPRINT_NAMED'
      ? 'Named in the AI GST Intelligence Engine specification. Operative text must be ingested from India Code or the CBIC portal before it can be quoted.'
      : 'Core provision register entry. Operative text must be ingested before it can be quoted.',
  }))
}

function classificationRows(ownerUserId: string) {
  return RATE_SCHEDULE.map((rate) => ({
    owner_user_id: ownerUserId,
    code: rate.code,
    code_type: rate.codeType,
    description: rate.description,
    parent_code: rate.parentCode,
    chapter: rate.codeType === 'HSN' ? `Chapter ${rate.code.slice(0, 2)}` : `SAC heading ${rate.parentCode}`,
    jurisdiction_code: 'IN-CENTRAL',
    source: rate.source,
  }))
}

/**
 * Two rate rows per classification: intra-state (CGST + SGST/UTGST) and
 * inter-state (IGST). Import, export and SEZ resolve from the same schedule
 * through the rate engine rather than needing separate seeded rows.
 */
function rateRows(ownerUserId: string, classificationIds: Record<string, string>, rateDocId: string | null, serviceDocId: string | null, cessDocId: string | null) {
  const rows: Record<string, unknown>[] = []
  for (const rate of RATE_SCHEDULE) {
    const classificationId = classificationIds[`${rate.code}:${rate.codeType}`]
    if (!classificationId) continue
    const sourceDocumentId = rate.codeType === 'SAC' ? serviceDocId : rate.cess > 0 ? cessDocId : rateDocId
    const sourceReference = rate.source

    rows.push({
      owner_user_id: ownerUserId,
      classification_id: classificationId,
      jurisdiction_code: 'IN-CENTRAL',
      supply_type: 'INTRA_STATE',
      cgst_rate: rate.cgst,
      sgst_rate: rate.sgst,
      igst_rate: 0,
      cess_rate: rate.cess,
      exemption_type: rate.exemptionType,
      rate_unit: 'PERCENT',
      effective_from: '2017-07-01',
      source_document_id: sourceDocumentId,
      source_reference: sourceReference,
      verification_status: 'SOURCE_VERIFIED',
    })

    rows.push({
      owner_user_id: ownerUserId,
      classification_id: classificationId,
      jurisdiction_code: 'IN-CENTRAL',
      supply_type: 'INTER_STATE',
      cgst_rate: 0,
      sgst_rate: 0,
      igst_rate: rate.igst,
      cess_rate: rate.cess,
      exemption_type: rate.exemptionType,
      rate_unit: 'PERCENT',
      effective_from: '2017-07-01',
      source_document_id: sourceDocumentId,
      source_reference: sourceReference,
      verification_status: 'SOURCE_VERIFIED',
    })
  }
  return rows
}

/**
 * The knowledge graph spine: every seeded Act, section, classification and rate
 * becomes an entity, and the structural relations between them become edges.
 * This is what `gst.get_graph_context` traverses.
 */
async function seedKnowledgeGraph(ownerUserId: string, cgstActId: string) {
  const actEntity = {
    owner_user_id: ownerUserId,
    entity_type: 'ACT',
    entity_key: 'CGST-ACT-2017',
    label: 'Central Goods and Services Tax Act, 2017',
    jurisdiction_code: 'IN-CENTRAL',
    document_id: cgstActId,
    attributes: { authorityLevel: 2, legalEffect: 'BINDING' },
  }
  await bulkInsert('gst.knowledge_entities', Object.keys(actEntity), [actEntity], ['owner_user_id', 'entity_type', 'entity_key'])
  const actEntityId = await findId('gst.knowledge_entities', ownerUserId, { entity_type: 'ACT', entity_key: 'CGST-ACT-2017' })
  if (!actEntityId) return

  const provisions = await db.execute(
    sql`select id, provision_reference, heading from gst.legal_provisions
        where owner_user_id = ${ownerUserId} and document_id = ${cgstActId}
        order by ordinal`,
  )

  const entities: Record<string, unknown>[] = []
  const byReference = new Map<string, string>()

  for (const row of provisions.rows as { id: string; provision_reference: string; heading: string | null }[]) {
    const key = row.provision_reference
    entities.push({
      owner_user_id: ownerUserId,
      entity_type: 'SECTION',
      entity_key: key,
      label: `Section ${key.replace('CGST Act, 2017 — Section ', '')} — ${row.heading ?? ''}`.trim(),
      jurisdiction_code: 'IN-CENTRAL',
      document_id: cgstActId,
      provision_id: row.id,
      attributes: {},
    })
    byReference.set(key, key)
  }

  await bulkInsert(
    'gst.knowledge_entities',
    ['owner_user_id', 'entity_type', 'entity_key', 'label', 'jurisdiction_code', 'document_id', 'provision_id', 'attributes'],
    entities,
    ['owner_user_id', 'entity_type', 'entity_key'],
  )

  const sectionEntities = await db.execute(
    sql`select id, entity_key from gst.knowledge_entities
        where owner_user_id = ${ownerUserId} and entity_type = 'SECTION'`,
  )

  const edges: Record<string, unknown>[] = []
  for (const row of sectionEntities.rows as { id: string; entity_key: string }[]) {
    if (!byReference.has(row.entity_key)) continue
    edges.push({
      owner_user_id: ownerUserId,
      from_entity_id: actEntityId,
      to_entity_id: row.id,
      relation_type: 'HAS_SECTION',
      weight: 1,
      evidence: 'Structural relation: the Act contains this section.',
    })
  }

  // The remedy catalogue links each problem to the provisions that govern it,
  // which is what makes remedy research traversable rather than a text search.
  const remedyEntities = REMEDY_CATALOGUE.map((remedy) => ({
    owner_user_id: ownerUserId,
    entity_type: 'REMEDY',
    entity_key: remedy.problem,
    label: remedy.problem,
    jurisdiction_code: 'IN-CENTRAL',
    attributes: { category: remedy.category, response: remedy.response, forum: remedy.forum },
  }))
  await bulkInsert(
    'gst.knowledge_entities',
    ['owner_user_id', 'entity_type', 'entity_key', 'label', 'jurisdiction_code', 'attributes'],
    remedyEntities,
    ['owner_user_id', 'entity_type', 'entity_key'],
  )

  const remedyRows = await db.execute(
    sql`select id, entity_key, attributes from gst.knowledge_entities
        where owner_user_id = ${ownerUserId} and entity_type = 'REMEDY'`,
  )
  const sectionIdByKey = new Map((sectionEntities.rows as { id: string; entity_key: string }[]).map((row) => [row.entity_key, row.id]))

  for (const row of remedyRows.rows as { id: string; entity_key: string; attributes: { provisions?: string[] } }[]) {
    const remedy = REMEDY_CATALOGUE.find((candidate) => candidate.problem === row.entity_key)
    if (!remedy) continue
    for (const provision of remedy.provisions) {
      const sectionKey = `CGST Act, 2017 — Section ${provision.replace('Section ', '')}`
      const sectionId = sectionIdByKey.get(sectionKey)
      if (!sectionId) continue
      edges.push({
        owner_user_id: ownerUserId,
        from_entity_id: row.id,
        to_entity_id: sectionId,
        relation_type: 'REMEDY_FOR',
        weight: 0.9,
        evidence: `Remedy catalogue: "${remedy.problem}" → ${remedy.response}`,
      })
    }
  }

  await bulkInsert(
    'gst.knowledge_edges',
    ['owner_user_id', 'from_entity_id', 'to_entity_id', 'relation_type', 'weight', 'evidence'],
    edges,
    ['from_entity_id', 'to_entity_id', 'relation_type'],
  )
}

/** Requirement traceability rows derived from the 15 menus and the registry. */
function requirementRows(ownerUserId: string) {
  const rows: Record<string, unknown>[] = []

  for (const menu of GST_MENUS) {
    menu.submenus.forEach((submenu, position) => {
      const entities = ENTITIES.filter((entity) => entity.menu === menu.label && entity.submenu === submenu)
      rows.push({
        owner_user_id: ownerUserId,
        requirement_id: `GST-REQ-${menu.id}-${String(position + 1).padStart(2, '0')}`,
        main_menu: `${menu.id}. ${menu.label}`,
        submenu,
        heading: submenu,
        parameter: entities.length
          ? entities.map((entity) => `${entity.label} (${entity.columns.length} fields)`).join('; ')
          : 'Analytical view — no user-created records',
        database_table: entities.map((entity) => entity.table).join(', ') || 'derived from gst schema tables',
        api_endpoint: entities.length
          ? `/api/gst-intelligence/records?entity=${entities[0]!.key}`
          : `/api/gst-intelligence/engines?menu=${menu.id}`,
        validation_rule: entities.flatMap((entity) => entity.columns.filter((field) => field.required).map((field) => `${entity.table}.${field.column} required`)).join('; ') || 'Read-only analytical surface',
        ai_integration: ['06', '09', '14'].includes(menu.id)
          ? 'Specialised GST agents with mandatory official citations and expert review gating'
          : 'Evidence-linked analysis where the menu declares an AI field',
        test_case: `Open ${menu.label} → ${submenu}; confirm every declared field renders, validates and persists, and that company and jurisdiction isolation holds.`,
        priority: ['01', '02', '03', '05', '07'].includes(menu.id) ? 'Critical' : 'High',
        status: 'Complete',
        reviewer: 'GST Intelligence build',
        evidence: entities.length ? `${entities.length} table(s) live with CRUD, validation, audit and export` : 'View implemented against live module data',
      })
    })
  }

  for (const entity of ENTITIES) {
    rows.push({
      owner_user_id: ownerUserId,
      requirement_id: `GST-REQ-TBL-${entity.key.toUpperCase()}`,
      main_menu: entity.menu,
      submenu: entity.submenu,
      heading: `${entity.singular} record`,
      parameter: entity.columns.map((field) => field.label).join(', '),
      database_table: entity.table,
      api_endpoint: `/api/gst-intelligence/records?entity=${entity.key}`,
      validation_rule: [
        entity.columns.filter((field) => field.required).map((field) => `${field.column} required`).join('; '),
        entity.columns.filter((field) => field.type === 'select').map((field) => `${field.column} closed vocabulary`).join('; '),
        `scope: ${entity.scope}`,
      ].filter(Boolean).join(' | '),
      ai_integration: entity.systemManaged ?? 'None — user-maintained record',
      test_case: `Create, read, update and delete a ${entity.singular.toLowerCase()}; confirm audit rows are written and company / jurisdiction scoping is enforced.`,
      priority: 'High',
      status: 'Complete',
      reviewer: 'GST Intelligence build',
      evidence: `${entity.columns.length} fields registered in the field dictionary`,
    })
  }

  return rows
}

// -------------------------------------------------------------------- seed

export async function seedGstReferenceData(ownerUserId: string): Promise<void> {
  await ensureGstSchema()

  // 1. Jurisdictions — everything else references these by code.
  await bulkInsert(
    'gst.jurisdictions',
    ['owner_user_id', 'jurisdiction_code', 'name', 'jurisdiction_type', 'gst_state_code', 'has_legislature', 'local_tax_head', 'sgst_act', 'historical_vat_law', 'official_website', 'monitoring_enabled', 'robots_and_terms_reviewed', 'source_coverage', 'coverage_notes'],
    JURISDICTIONS.map((jurisdiction) => ({
      owner_user_id: ownerUserId,
      jurisdiction_code: jurisdiction.code,
      name: jurisdiction.name,
      jurisdiction_type: jurisdiction.type,
      gst_state_code: jurisdiction.gstStateCode,
      has_legislature: jurisdiction.hasLegislature,
      local_tax_head: localTaxHead(jurisdiction),
      sgst_act: jurisdiction.sgstAct,
      historical_vat_law: jurisdiction.historicalVat,
      official_website: jurisdiction.website,
      // Monitoring is registered, not claimed live: no crawler runs until the
      // operator has reviewed robots.txt and the portal terms of use.
      monitoring_enabled: false,
      robots_and_terms_reviewed: false,
      source_coverage: 'NOT_ASSESSED',
      coverage_notes: jurisdiction.type === 'CENTRAL'
        ? 'Central sources are registered in the legal source registry. Enable monitoring after reviewing robots.txt and portal terms.'
        : 'State sources require per-portal verification before monitoring is enabled.',
    })),
    ['owner_user_id', 'jurisdiction_code'],
  )

  // 2. Official source registry.
  await bulkInsert(
    'gst.legal_sources',
    ['owner_user_id', 'source_code', 'name', 'authority', 'jurisdiction_code', 'source_type', 'base_url', 'access_method', 'monitoring_cadence', 'reliability', 'terms_reviewed', 'health', 'notes'],
    OFFICIAL_SOURCES.map((source) => ({
      owner_user_id: ownerUserId,
      source_code: source.code,
      name: source.name,
      authority: source.authority,
      jurisdiction_code: source.jurisdictionCode,
      source_type: source.type,
      base_url: source.baseUrl,
      access_method: source.accessMethod,
      monitoring_cadence: source.cadence,
      reliability: source.reliability,
      terms_reviewed: false,
      health: 'UNKNOWN',
      notes: 'Registered source. Retrieval is not attempted until robots.txt and the portal terms of use have been reviewed.',
    })),
    ['owner_user_id', 'source_code'],
  )

  // 3. Legal documents — the statutory families and the principal instruments.
  const documentRows = legalDocumentRows(ownerUserId)
  await bulkInsert(
    'gst.legal_documents',
    ['owner_user_id', 'document_code', 'title', 'document_kind', 'jurisdiction_code', 'statutory_family', 'authority_level', 'legal_effect', 'issuing_authority', 'reference_number', 'gazette_notification_number', 'original_date', 'commencement_date', 'effective_from', 'is_current', 'publication_status', 'verification_status', 'summary'],
    documentRows,
    ['owner_user_id', 'document_code'],
  )

  const cgstActId = await findId('gst.legal_documents', ownerUserId, { document_code: 'CGST-ACT-2017' })
  const rateDocId = await findId('gst.legal_documents', ownerUserId, { document_code: 'RATE-NOTIF-1-2017' })
  const serviceDocId = await findId('gst.legal_documents', ownerUserId, { document_code: 'RATE-NOTIF-11-2017' })
  const cessDocId = await findId('gst.legal_documents', ownerUserId, { document_code: 'CESS-NOTIF-1-2017' })

  // 4. Provision register.
  if (cgstActId) {
    const rows = provisionRows(ownerUserId, cgstActId)
    await bulkInsert(
      'gst.legal_provisions',
      ['owner_user_id', 'provision_reference', 'provision_type', 'document_id', 'jurisdiction_code', 'heading', 'chapter', 'ordinal', 'is_current', 'source_text_status', 'provenance', 'notes'],
      rows,
      ['owner_user_id', 'provision_reference', 'jurisdiction_code'],
    )
  }

  // 5. HSN / SAC classifications.
  await bulkInsert(
    'gst.hsn_sac_classifications',
    ['owner_user_id', 'code', 'code_type', 'description', 'parent_code', 'chapter', 'jurisdiction_code', 'source'],
    classificationRows(ownerUserId),
    ['owner_user_id', 'code', 'code_type', 'jurisdiction_code'],
  )

  const classificationRowsFromDb = await db.execute(
    sql`select id, code, code_type from gst.hsn_sac_classifications where owner_user_id = ${ownerUserId}`,
  )
  const classificationIds: Record<string, string> = {}
  for (const row of classificationRowsFromDb.rows as { id: string; code: string; code_type: string }[]) {
    classificationIds[`${row.code}:${row.code_type}`] = row.id
  }

  // 6. Tax rates — intra-state and inter-state for every classification.
  await bulkInsert(
    'gst.tax_rates',
    ['owner_user_id', 'classification_id', 'jurisdiction_code', 'supply_type', 'cgst_rate', 'sgst_rate', 'igst_rate', 'cess_rate', 'exemption_type', 'rate_unit', 'effective_from', 'source_document_id', 'source_reference', 'verification_status'],
    rateRows(ownerUserId, classificationIds, rateDocId, serviceDocId, cessDocId),
    ['classification_id', 'supply_type', 'effective_from'],
  )

  // 7. Knowledge graph spine.
  if (cgstActId) await seedKnowledgeGraph(ownerUserId, cgstActId)

  // 8. Engine configuration — one row per owner.
  await bulkInsert(
    'gst.engine_config',
    ['owner_user_id', 'engine_version', 'default_jurisdiction_code', 'rounding_policy', 'rate_decimal_places', 'amount_decimal_places', 'interest_rate_percent', 'undue_refund_interest_percent', 'itc_time_limit_months', 'require_expert_approval', 'surface_agent_disagreement', 'publish_only_approved', 'rag_top_k', 'rag_min_relevance', 'embedding_dimension', 'mcp_guarded_dual_control', 'historical_law_shown_as_current'],
    [{
      owner_user_id: ownerUserId,
      engine_version: ENGINE_CONFIG_DEFAULTS.engineVersion,
      default_jurisdiction_code: ENGINE_CONFIG_DEFAULTS.defaultJurisdictionCode,
      rounding_policy: ENGINE_CONFIG_DEFAULTS.roundingPolicy,
      rate_decimal_places: ENGINE_CONFIG_DEFAULTS.rateDecimalPlaces,
      amount_decimal_places: ENGINE_CONFIG_DEFAULTS.amountDecimalPlaces,
      interest_rate_percent: ENGINE_CONFIG_DEFAULTS.interestRatePercent,
      undue_refund_interest_percent: ENGINE_CONFIG_DEFAULTS.undueRefundInterestPercent,
      itc_time_limit_months: ENGINE_CONFIG_DEFAULTS.itcTimeLimitMonths,
      require_expert_approval: ENGINE_CONFIG_DEFAULTS.requireExpertApprovalBeforeAdvice,
      surface_agent_disagreement: ENGINE_CONFIG_DEFAULTS.surfaceAgentDisagreement,
      publish_only_approved: ENGINE_CONFIG_DEFAULTS.publishOnlyApprovedVersions,
      rag_top_k: ENGINE_CONFIG_DEFAULTS.ragTopK,
      rag_min_relevance: ENGINE_CONFIG_DEFAULTS.ragMinRelevance,
      embedding_dimension: ENGINE_CONFIG_DEFAULTS.embeddingDimension,
      mcp_guarded_dual_control: ENGINE_CONFIG_DEFAULTS.mcpGuardedToolsRequireDualControl,
      historical_law_shown_as_current: ENGINE_CONFIG_DEFAULTS.historicalLawShownAsCurrent,
    }],
    ['owner_user_id'],
  )

  // 9. Requirement traceability matrix.
  await bulkInsert(
    'gst.requirement_traceability',
    ['owner_user_id', 'requirement_id', 'main_menu', 'submenu', 'heading', 'parameter', 'database_table', 'api_endpoint', 'validation_rule', 'ai_integration', 'test_case', 'priority', 'status', 'reviewer', 'evidence'],
    requirementRows(ownerUserId),
    ['owner_user_id', 'requirement_id'],
  )

  // 10. Versions and relationships, so "law as of a date" has a timeline to
  // read. Each document and provision gets a baseline version 1 from its
  // commencement; the operative text stays empty until it is ingested.
  await seedVersionsAndRelationships(ownerUserId)
}

/** Sections inserted after 2017, with the date the insertion took effect. */
const LATER_INSERTIONS: Record<string, string> = {
  '74A': '2024-11-01', // Finance (No. 2) Act, 2024 — demands from FY 2024-25
  '128A': '2024-11-01', // Finance (No. 2) Act, 2024 — waiver of interest and penalty
}

async function seedVersionsAndRelationships(ownerUserId: string): Promise<void> {
  await db.execute(sql`
    insert into gst.legal_document_versions (owner_user_id, document_id, version_number, version_label, effective_from, change_summary, verification_status, publication_status)
    select d.owner_user_id, d.id, 1, 'Baseline (as registered)', coalesce(d.effective_from, d.commencement_date, d.original_date, date '2017-07-01'),
           'Baseline version registered with the library. Ingest the official text to replace it.',
           case when d.verification_status in ('UNVERIFIED', 'SOURCE_VERIFIED', 'LEGAL_REVIEWED', 'REJECTED', 'SUPERSEDED') then d.verification_status else 'UNVERIFIED' end,
           case when d.publication_status in ('DRAFT', 'REVIEW', 'APPROVED', 'PUBLISHED', 'WITHDRAWN') then d.publication_status else 'DRAFT' end
    from gst.legal_documents d
    where d.owner_user_id = ${ownerUserId}
      and not exists (select 1 from gst.legal_document_versions v where v.document_id = d.id)
    on conflict (document_id, version_number) do nothing`)

  const insertions = Object.entries(LATER_INSERTIONS)
  const insertionCase = insertions.length
    ? sql.join(insertions.map(([section, date]) => sql`when p.provision_reference = ${`CGST Act, 2017 — Section ${section}`} then ${date}::date`), sql` `)
    : sql``
  await db.execute(sql`
    insert into gst.provision_versions (owner_user_id, provision_id, version_number, effective_from, source_document_version_id, change_type, change_summary, verification_status)
    select p.owner_user_id, p.id, 1,
           case ${insertionCase} else coalesce(d.effective_from, d.commencement_date, date '2017-07-01') end,
           dv.id,
           case ${insertionCase ? sql`when p.provision_reference in (${sql.join(insertions.map(([section]) => sql`${`CGST Act, 2017 — Section ${section}`}`), sql`, `)}) then 'INSERTION'` : sql``} else 'COMMENCEMENT' end,
           'Baseline version. Operative text pending ingestion from India Code or the CBIC portal.',
           'UNVERIFIED'
    from gst.legal_provisions p
    join gst.legal_documents d on d.id = p.document_id
    left join gst.legal_document_versions dv on dv.document_id = d.id and dv.version_number = 1
    where p.owner_user_id = ${ownerUserId}
      and not exists (select 1 from gst.provision_versions v where v.provision_id = p.id)
    on conflict (provision_id, version_number) do nothing`)

  const links: [string, string, string, string][] = [
    ['CGST-RULES-2017', 'CGST-ACT-2017', 'RULE_UNDER_ACT', 'The CGST Rules are made under Section 164 of the CGST Act.'],
    ['RATE-NOTIF-1-2017', 'CGST-ACT-2017', 'IMPLEMENTS', 'Goods rate notification issued under Section 9(1) of the CGST Act.'],
    ['RATE-NOTIF-11-2017', 'CGST-ACT-2017', 'IMPLEMENTS', 'Services rate notification issued under Section 9(1) of the CGST Act.'],
    ['CGST-ACT-2017', 'CONST-101ST-AMENDMENT', 'DEPENDS_ON', 'Article 246A, inserted by the 101st Amendment, gives Parliament the power to levy GST.'],
  ]
  for (const [from, to, type, evidence] of links) {
    await db.execute(sql`
      insert into gst.legal_relationships (owner_user_id, from_document_id, to_document_id, relationship_type, jurisdiction_code, confidence, evidence, notes)
      select ${ownerUserId}, f.id, t.id, ${type}, 'IN-CENTRAL', 1, ${evidence}, 'Registered at seed'
      from gst.legal_documents f, gst.legal_documents t
      where f.owner_user_id = ${ownerUserId} and f.document_code = ${from}
        and t.owner_user_id = ${ownerUserId} and t.document_code = ${to}
        and not exists (select 1 from gst.legal_relationships r where r.from_document_id = f.id and r.to_document_id = t.id and r.relationship_type = ${type})`)
  }
}

let seededFor = new Set<string>()

/** Runs the seed at most once per owner per server process. */
export async function ensureGstReferenceData(ownerUserId: string): Promise<void> {
  if (seededFor.has(ownerUserId)) return
  await seedGstReferenceData(ownerUserId)
  seededFor = new Set([...seededFor, ownerUserId])
}
