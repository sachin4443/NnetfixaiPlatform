import { NextResponse } from 'next/server'
import { and, desc, eq, sql } from 'drizzle-orm'
import { db } from '@/lib/db/index'
import { organizationMasterAuditLogs, organizationMasterCompanies, organizationMasterSectionTables } from '@/lib/db/schema'
import { requireApiUser, apiAuthError } from '@/lib/require-api-user'
import { withTenant } from '@/lib/db/tenant-context'
import { activeGroupId } from '@/lib/groups/business-groups'

async function handleGET(request: Request) {
  const user = await requireApiUser(request)
  if (!user) return apiAuthError(request)

  try {
    const groupId = await activeGroupId(request, user.id)
    const companies = await db
      .select({
        id: organizationMasterCompanies.id,
        legalName: organizationMasterCompanies.legalName,
        tradeName: organizationMasterCompanies.tradeName,
        companyCode: organizationMasterCompanies.companyCode,
        status: organizationMasterCompanies.status,
        recordStatus: organizationMasterCompanies.recordStatus,
        pan: organizationMasterCompanies.pan,
        tan: organizationMasterCompanies.tan,
        gstin: organizationMasterCompanies.gstin,
        cin: organizationMasterCompanies.cin,
        updatedAt: organizationMasterCompanies.updatedAt,
      })
      .from(organizationMasterCompanies)
      .where(groupId ? and(eq(organizationMasterCompanies.ownerUserId, user.id), eq(organizationMasterCompanies.businessGroupId, groupId)) : eq(organizationMasterCompanies.ownerUserId, user.id))
      .orderBy(organizationMasterCompanies.legalName)
      .limit(5000)

    const [sectionCounts, recentActivity] = await Promise.all([
      Promise.all(Object.entries(organizationMasterSectionTables).map(async ([section, table]) => {
        const [result] = await db
          .select({ count: sql<number>`count(*)::int` })
          .from(table)
          .where(eq(table.ownerUserId, user.id))
        return [section, result?.count ?? 0] as const
      })),
      db
        .select({ id: organizationMasterAuditLogs.id, action: organizationMasterAuditLogs.action, section: organizationMasterAuditLogs.sectionKey, summary: organizationMasterAuditLogs.summary, createdAt: organizationMasterAuditLogs.createdAt })
        .from(organizationMasterAuditLogs)
        .where(eq(organizationMasterAuditLogs.ownerUserId, user.id))
        .orderBy(desc(organizationMasterAuditLogs.createdAt))
        .limit(6),
    ])

    const counts = Object.fromEntries(sectionCounts) as Record<string, number>
    const totalRecords = Object.values(counts).reduce((sum, count) => sum + count, 0)
    const reviewCount = companies.filter((company) => company.recordStatus === 'Needs review' || company.recordStatus === 'Draft').length

    return NextResponse.json({
      metrics: {
        organizations: companies.length,
        activeOrganizations: companies.filter((company) => company.status === 'Active').length,
        records: totalRecords,
        documents: counts.documents + counts['additional-documents'],
        reviews: reviewCount,
      },
      companies: companies.map((company) => ({
        ...company,
        statutoryIds: [company.cin, company.pan, company.tan, company.gstin].filter(Boolean).length,
      })),
      sectionCounts: counts,
      recentActivity,
      generatedAt: new Date().toISOString(),
    })
  } catch {
    return NextResponse.json({ error: 'Unable to load dashboard data from the database.' }, { status: 500 })
  }
}

// Each request runs in its own organisation context (see lib/db/tenant-context.ts).
export const GET = withTenant(handleGET)
