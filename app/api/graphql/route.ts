import { and, desc, eq } from 'drizzle-orm'
import { buildSchema, graphql } from 'graphql'
import { NextResponse } from 'next/server'
import { db } from '@/lib/db/index'
import { organizationMasterAuditLogs, organizationMasterCompanies, organizationMasterSectionTables } from '@/lib/db/schema'
import { requireApiUser, apiAuthError } from '@/lib/require-api-user'
import { withTenant } from '@/lib/db/tenant-context'

export const dynamic = 'force-dynamic'

const schema = buildSchema(`
  type Organization {
    id: ID!
    legalName: String!
    tradeName: String
    companyCode: String!
    entityType: String!
    companyStatus: String!
    recordStatus: String!
    pan: String
    tan: String
    gstin: String
    cin: String
    email: String!
    phone: String!
    website: String
    industry: String
    registeredAddress: String!
    createdAt: String!
    updatedAt: String!
  }
  type Record {
    id: ID!
    title: String!
    status: String!
    data: String!
    createdAt: String!
    updatedAt: String!
  }
  type Section {
    key: String!
    records: [Record!]!
  }
  type AuditEvent {
    action: String!
    actorEmail: String!
    sectionKey: String!
    recordId: String
    summary: String!
    createdAt: String!
  }
  type OrganizationReport {
    company: Organization!
    sections: [Section!]!
    events: [AuditEvent!]!
    viewedAt: String!
  }
  type Query {
    organizationReport(organizationId: ID!): OrganizationReport
  }
`)

const hiddenRecordKeys = new Set(['filePath'])

/** Recursively strips hidden keys so nested attachment objects cannot leak file paths. */
function redactRecordData(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(redactRecordData)
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        .filter(([key]) => !hiddenRecordKeys.has(key))
        .map(([key, entry]) => [key, redactRecordData(entry)]),
    )
  }
  return value
}

function serializeRecordData(data: Record<string, unknown>) {
  return JSON.stringify(redactRecordData(data))
}

async function handlePOST(request: Request) {
  const user = await requireApiUser(request)
  if (!user) return apiAuthError(request)

  const contentLength = Number(request.headers.get('content-length') ?? 0)
  if (contentLength > 64_000) return NextResponse.json({ errors: [{ message: 'GraphQL request is too large.' }] }, { status: 413, headers: { 'Cache-Control': 'no-store' } })

  // The header check is only a fast path; the buffered body is the real limit,
  // so a chunked request without Content-Length cannot smuggle a large payload.
  const rawBody = await request.text().catch(() => '')
  if (rawBody.length > 64_000) return NextResponse.json({ errors: [{ message: 'GraphQL request is too large.' }] }, { status: 413, headers: { 'Cache-Control': 'no-store' } })

  type GraphqlRequestBody = { query?: unknown; variables?: unknown; operationName?: unknown }
  let body: GraphqlRequestBody | null = null
  try {
    body = JSON.parse(rawBody || 'null') as GraphqlRequestBody | null
  } catch {
    body = null
  }
  if (!body || typeof body !== 'object' || typeof body.query !== 'string' || body.query.length > 16_000) {
    return NextResponse.json({ errors: [{ message: 'Provide a valid GraphQL query of at most 16,000 characters.' }] }, { status: 400, headers: { 'Cache-Control': 'no-store' } })
  }

  // Cheap complexity guard: this schema is shallow, so deep nesting or a large
  // number of selection sets indicates abuse rather than a legitimate query.
  let depth = 0
  let maxDepth = 0
  let selectionSets = 0
  for (const char of body.query) {
    if (char === '{') {
      depth++
      selectionSets++
      if (depth > maxDepth) maxDepth = depth
    } else if (char === '}') depth--
  }
  if (depth !== 0 || maxDepth > 6 || selectionSets > 30) {
    return NextResponse.json({ errors: [{ message: 'GraphQL query is too complex.' }] }, { status: 400, headers: { 'Cache-Control': 'no-store' } })
  }

  const result = await graphql({
    schema,
    source: body.query,
    rootValue: {
      async organizationReport({ organizationId }: { organizationId: string }) {
        const [company] = await db.select().from(organizationMasterCompanies).where(and(
          eq(organizationMasterCompanies.id, organizationId),
          eq(organizationMasterCompanies.ownerUserId, user.id),
        )).limit(1)
        if (!company) return null

        const viewedAt = new Date()
        const sectionEntries = await Promise.all(Object.entries(organizationMasterSectionTables).map(async ([key, table]) => {
          const records = await db.select().from(table).where(and(
            eq(table.ownerUserId, user.id),
            eq(table.organizationId, organizationId),
          )).orderBy(desc(table.updatedAt)).limit(300)
          return { key, records: records.map((record) => ({
            id: record.id,
            title: record.title,
            status: record.status,
            data: serializeRecordData(record.data),
            createdAt: record.createdAt.toISOString(),
            updatedAt: record.updatedAt.toISOString(),
          })) }
        }))

        await db.insert(organizationMasterAuditLogs).values({
          ownerUserId: user.id,
          organizationId,
          sectionKey: 'report',
          recordId: organizationId,
          action: 'viewed',
          summary: 'Viewed consolidated organisation report through GraphQL.',
          actorEmail: user.email,
          createdAt: viewedAt,
        })
        const events = await db.select({
          action: organizationMasterAuditLogs.action,
          actorEmail: organizationMasterAuditLogs.actorEmail,
          sectionKey: organizationMasterAuditLogs.sectionKey,
          recordId: organizationMasterAuditLogs.recordId,
          summary: organizationMasterAuditLogs.summary,
          createdAt: organizationMasterAuditLogs.createdAt,
        }).from(organizationMasterAuditLogs).where(and(
          eq(organizationMasterAuditLogs.ownerUserId, user.id),
          eq(organizationMasterAuditLogs.organizationId, organizationId),
        )).orderBy(desc(organizationMasterAuditLogs.createdAt)).limit(200)

        return {
          company: {
            id: company.id,
            legalName: company.legalName,
            tradeName: company.tradeName,
            companyCode: company.companyCode,
            entityType: company.entityType,
            companyStatus: company.status,
            recordStatus: company.recordStatus,
            pan: company.pan,
            tan: company.tan,
            gstin: company.gstin,
            cin: company.cin,
            email: company.email,
            phone: company.phone,
            website: company.website,
            industry: company.industry,
            registeredAddress: [company.registeredAddressLine1, company.registeredAddressLine2, company.city, company.state, company.postalCode, company.country].filter(Boolean).join(', '),
            createdAt: company.createdAt.toISOString(),
            updatedAt: company.updatedAt.toISOString(),
          },
          sections: sectionEntries,
          events: events.map((event) => ({ ...event, createdAt: event.createdAt.toISOString() })),
          viewedAt: viewedAt.toISOString(),
        }
      },
    },
    variableValues: body.variables && typeof body.variables === 'object' ? body.variables as Record<string, unknown> : undefined,
    operationName: typeof body.operationName === 'string' ? body.operationName : undefined,
  })

  return NextResponse.json(result, { headers: { 'Cache-Control': 'no-store' } })
}

// Each request runs in its own organisation context (see lib/db/tenant-context.ts).
export const POST = withTenant(handlePOST)
