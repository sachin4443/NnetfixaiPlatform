import { del } from '@/lib/storage'
import { activeGroupId } from '@/lib/groups/business-groups'
import { NextResponse } from 'next/server'
import { and, desc, eq, ilike, ne, or, sql } from 'drizzle-orm'
import { z } from 'zod'
import { db, pool } from '@/lib/db/index'
import { groupCompanyMaster, organizationMasterAuditLogs, organizationMasterCompanies, organizationMasterRecords, organizationMasterSectionTables } from '@/lib/db/schema'
import { ensureGroupCompanyLink } from '@/lib/db/organization-master-ddl'
import { sectionByKey } from '@/lib/organization-master-definitions'
import { isOrganizationFilePath } from '@/lib/organization-master-validation'
import { requireApiUser, apiAuthError } from '@/lib/require-api-user'
import { withTenant } from '@/lib/db/tenant-context'

type DatabaseTransaction = Parameters<Parameters<typeof db.transaction>[0]>[0]

const requiredText = (maximum: number) => z.string().trim().min(1).max(maximum)
const nullableText = (maximum: number) => z.string().trim().max(maximum).optional().transform((value) => value || null)
const validDate = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00.000Z`))
const nullableDate = z.string().trim().refine((value) => !value || validDate(value), 'Enter a valid date.').optional().transform((value) => value || null)
const optionalUrl = (maximum: number) => z.string().trim().max(maximum).refine((value) => !value || /^https?:\/\//i.test(value) && URL.canParse(value), 'Enter a valid http or https URL.').optional().transform((value) => value || null)

const companySchema = z.object({
  companyCode: requiredText(40).regex(/^[A-Za-z0-9][A-Za-z0-9._-]*$/, 'Use letters, numbers, dots, underscores or hyphens.'),
  legalName: requiredText(200),
  tradeName: nullableText(160),
  entityType: z.enum(['Private limited company', 'Public limited company', 'Limited liability partnership', 'Partnership firm', 'Sole proprietorship', 'Trust / Section 8', 'Other']),
  previousNames: nullableText(2000),
  incorporationDate: nullableDate,
  commencementDate: nullableDate,
  cin: z.string().trim().toUpperCase().max(30).refine((value) => !value || /^[A-Z0-9-]{5,30}$/.test(value), 'Enter a valid CIN / LLPIN.').optional().transform((value) => value || null),
  pan: z.string().trim().toUpperCase().max(10).refine((value) => !value || /^[A-Z]{5}[0-9]{4}[A-Z]$/.test(value), 'Enter a valid PAN.').optional().transform((value) => value || null),
  tan: z.string().trim().toUpperCase().max(10).refine((value) => !value || /^[A-Z]{4}[0-9]{5}[A-Z]$/.test(value), 'Enter a valid TAN.').optional().transform((value) => value || null),
  gstin: z.string().trim().toUpperCase().max(15).refine((value) => !value || /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(value), 'Enter a valid GSTIN.').optional().transform((value) => value || null),
  pfNumber: nullableText(30),
  esiNumber: nullableText(30),
  industry: nullableText(120),
  mainBusinessActivity: nullableText(1000),
  nicCodes: nullableText(250),
  fiscalYear: nullableText(30),
  accountingCurrency: requiredText(3).length(3).transform((value) => value.toUpperCase()),
  groupCode: nullableText(40),
  // Parent group company link (group_company_master.id); '' means "no group link".
  groupCompanyId: z.preprocess((value) => value === '' || value === null ? undefined : value, z.string().uuid().optional()).transform((value) => value ?? null),
  relationshipManager: nullableText(120),
  status: z.enum(['Active', 'Inactive', 'Under review', 'Dissolved']),
  recordStatus: z.enum(['Draft', 'Verified', 'Needs review', 'Archived']),
  website: optionalUrl(300),
  email: z.string().trim().email().max(254),
  phone: z.string().trim().min(7).max(30).regex(/^[+()0-9\s.-]+$/, 'Enter a valid phone number.'),
  registeredAddressLine1: requiredText(200),
  registeredAddressLine2: nullableText(200),
  city: requiredText(100),
  state: requiredText(100),
  postalCode: requiredText(12).regex(/^[A-Za-z0-9 -]{4,12}$/, 'Enter a valid postal code.'),
  country: requiredText(100),
})

const companyRequestSchema = z.object({ resource: z.literal('companies'), data: z.unknown(), businessGroupId: z.string().uuid().nullable().optional() })
const recordRequestSchema = z.object({
  resource: z.literal('records'),
  organizationId: z.string().uuid(),
  section: z.string().min(1),
  data: z.record(z.string(), z.unknown()),
})
const companyMutationSchema = z.object({ resource: z.literal('companies'), id: z.string().uuid(), data: z.unknown() })
const recordMutationSchema = recordRequestSchema.extend({ id: z.string().uuid() })
const deleteRequestSchema = z.object({ resource: z.literal('records'), id: z.string().uuid(), organizationId: z.string().uuid(), section: z.string().min(1) })

function jsonError(message: string, status: number, details?: unknown) {
  return NextResponse.json({ error: message, ...(details ? { details } : {}) }, { status })
}

function makeRecordSchema(sectionKey: string) {
  const section = sectionByKey[sectionKey]
  if (!section) return null
  const shape: Record<string, z.ZodType> = {}

  for (const field of section.fields) {
    const maximum = field.maxLength ?? (field.type === 'textarea' ? 5000 : 500)
    if (field.type === 'number' || field.type === 'percent') {
      const number = z.number().finite().min(0).max(field.type === 'percent' ? 100 : 1_000_000_000_000)
      shape[field.key] = z.preprocess(
        (value) => value === '' || value === undefined || value === null ? undefined : Number(value),
        field.required ? number : number.optional(),
      )
      continue
    }

    let text = z.string().trim().max(maximum)
    if (field.type === 'email') text = text.refine((value) => !value || z.email().safeParse(value).success, 'Enter a valid email address.')
    if (field.type === 'url') text = text.refine((value) => !value || /^https?:\/\//i.test(value) && URL.canParse(value), 'Enter a valid http or https URL.')
    if (field.type === 'date') text = text.refine((value) => !value || validDate(value), 'Enter a valid date.')
    if (field.type === 'tel') text = text.regex(/^[+()0-9\s.-]*$/, 'Enter a valid phone number.')
    if (field.type === 'select') text = text.refine((value) => !value || field.options?.includes(value), 'Choose an available option.')
    if (field.key === 'ifscCode') text = text.toUpperCase().refine((value) => !value || /^[A-Z]{4}0[A-Z0-9]{6}$/.test(value), 'Enter a valid IFSC code.')
    if (field.required) text = text.min(1, `${field.label} is required.`)
    shape[field.key] = field.required ? text : text.optional()
  }

  if (sectionKey === 'income-tax') {
    shape.financialYear = z.string().trim().regex(/^\d{4}-\d{2}$/, 'Use financial year format YYYY-YY.').optional()
    shape.documentType = z.enum(['Income tax return', 'Audited balance sheet', 'Tax audit report', 'Tax computation / workings', 'Other supporting document']).optional()
    shape.fileName = z.string().trim().max(255).optional()
    shape.filePath = z.string().trim().max(500).optional()
  }

  if (sectionKey === 'compliance') {
    shape.gstin = z.string().trim().toUpperCase().refine((value) => !value || /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(value), 'Enter a valid 15-character GSTIN.').optional()
    shape.returnForm = z.preprocess((value) => value === '' || value === null ? undefined : value, z.enum(['GSTR-1', 'GSTR-1A', 'GSTR-3B', 'GSTR-4', 'GSTR-5', 'GSTR-5A', 'GSTR-6', 'GSTR-7', 'GSTR-8', 'GSTR-9', 'GSTR-9C', 'GSTR-10', 'CMP-08', 'ITC-04', 'Other']).optional())
    shape.financialYear = z.preprocess((value) => value === '' || value === null ? undefined : value, z.string().trim().regex(/^\d{4}-\d{2}$/).optional())
    shape.filePath = z.string().trim().max(500).optional()
    shape.fileName = z.string().trim().max(255).optional()
  }

  if (sectionKey === 'people') {
    shape.panNumber = z.string().trim().toUpperCase().refine((value) => !value || /^[A-Z]{5}[0-9]{4}[A-Z]$/.test(value), 'Enter a valid PAN.').optional()
    shape.aadhaarLastFour = z.string().trim().refine((value) => !value || /^[0-9]{4}$/.test(value), 'Enter only the last 4 Aadhaar digits.').optional()
    shape.attachments = z.array(z.object({
      title: z.string().trim().min(1).max(180),
      category: z.enum(['Director PAN', 'Aadhaar card', 'CIBIL report', 'Passport photo', 'Full-length photo', 'Passport copy', 'Other KYC document']),
      fileName: z.string().trim().min(1).max(255),
      filePath: z.string().trim().min(1).max(500),
      companyId: z.string().uuid(),
      uploadedAt: z.string().datetime().optional(),
    }).strict()).max(12).optional()
  }

  if (sectionKey === 'banking') {
    shape.attachments = z.array(z.object({
      title: z.string().trim().min(1).max(180),
      category: z.enum(['Bank statement', 'Loan sanction letter', 'Repayment schedule', 'Facility / account letter', 'Security / collateral document', 'Other']),
      fileName: z.string().trim().min(1).max(255),
      filePath: z.string().trim().min(1).max(500),
      companyId: z.string().uuid(),
      financialYear: z.string().regex(/^\d{4}-\d{2}$/).optional(),
      statementDate: z.string().refine((value) => !value || validDate(value), 'Enter a valid statement date.').optional(),
      uploadedAt: z.string().datetime().optional(),
    }).strict().superRefine((attachment, context) => {
      if (attachment.category === 'Bank statement' && !attachment.financialYear) context.addIssue({ code: 'custom', path: ['financialYear'], message: 'Choose the financial year for each bank statement.' })
    })).max(30).optional()
  }

  // Company + group-company transaction context: every organisation-master record carries
  // the child company (code + name) it belongs to, its linked parent group company
  // (auto ID + code + name) and the financial year, so each transaction is stamped with
  // the full group → company relationship resolved from the database.
  shape.groupCompanyId = z.string().uuid().optional()
  shape.groupCompanyCode = z.string().trim().max(40).optional()
  shape.groupCompanyName = z.string().trim().max(200).optional()
  shape.companyCode = z.string().trim().max(40).optional()
  shape.companyName = z.string().trim().max(200).optional()
  if (!('financialYear' in shape)) {
    shape.financialYear = z.string().trim().regex(/^\d{4}-\d{2}$/, 'Use financial year format YYYY-YY.').optional()
  }

  return z.object(shape).strict().superRefine((data, context) => {
    const values = data as Record<string, unknown>
    if (sectionKey === 'addresses' && values.addressType === 'Branch office') {
      if (typeof values.officeName !== 'string' || !values.officeName.trim()) context.addIssue({ code: 'custom', path: ['officeName'], message: 'Branch name is required for a branch office.' })
      if (typeof values.branchCode !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._/-]{1,39}$/.test(values.branchCode)) context.addIssue({ code: 'custom', path: ['branchCode'], message: 'Enter a branch code using 2–40 letters, numbers, dots, underscores, hyphens or slashes.' })
    }
    if (sectionKey === 'registrations') {
      const type = values.registrationType
      const registrationNumber = typeof values.registrationNumber === 'string' ? values.registrationNumber.trim().toUpperCase() : ''
      if (type === 'GST' && !/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(registrationNumber)) context.addIssue({ code: 'custom', path: ['registrationNumber'], message: 'Enter a valid 15-character GSTIN.' })
      if (type === 'PAN' && !/^[A-Z]{5}[0-9]{4}[A-Z]$/.test(registrationNumber)) context.addIssue({ code: 'custom', path: ['registrationNumber'], message: 'Enter a valid PAN.' })
      if (type === 'TAN' && !/^[A-Z]{4}[0-9]{5}[A-Z]$/.test(registrationNumber)) context.addIssue({ code: 'custom', path: ['registrationNumber'], message: 'Enter a valid TAN.' })
    }
  })
}

async function branchCodeExists(ownerUserId: string, organizationId: string, branchCode: string, excludeId?: string) {
  const table = organizationMasterSectionTables.addresses
  const conditions = [eq(table.ownerUserId, ownerUserId), eq(table.organizationId, organizationId), sql`lower(${table.data}->>'branchCode') = lower(${branchCode})`]
  if (excludeId) conditions.push(ne(table.id, excludeId))
  const [match] = await db.select({ id: table.id }).from(table).where(and(...conditions)).limit(1)
  return Boolean(match)
}

async function officeCodeExists(ownerUserId: string, organizationId: string, officeCode: string) {
  const table = organizationMasterSectionTables.addresses
  const [match] = await db.select({ id: table.id }).from(table).where(and(eq(table.ownerUserId, ownerUserId), eq(table.organizationId, organizationId), sql`lower(${table.data}->>'branchCode') = lower(${officeCode})`)).limit(1)
  return Boolean(match)
}

async function officeCodeInUse(ownerUserId: string, organizationId: string, officeCode: string) {
  const table = organizationMasterSectionTables.registrations
  const [match] = await db.select({ id: table.id }).from(table).where(and(eq(table.ownerUserId, ownerUserId), eq(table.organizationId, organizationId), sql`lower(${table.data}->>'officeCode') = lower(${officeCode})`)).limit(1)
  return Boolean(match)
}

function compactData(value: Record<string, unknown>) {
  return Object.fromEntries(Object.entries(value).filter(([, item]) => item !== '' && item !== undefined && item !== null)) as Record<string, unknown>
}

function searchText(data: Record<string, unknown>) {
  return Object.values(data).flatMap((value) => Array.isArray(value) ? value : [value]).filter((value) => value !== null && value !== undefined).map(String).join(' ').slice(0, 8000)
}

function titleFor(sectionKey: string, data: Record<string, unknown>) {
  if (sectionKey === 'income-tax' && typeof data.documentType === 'string' && typeof data.financialYear === 'string') {
    return `FY ${data.financialYear} · ${data.documentType} · AY ${String(data.assessmentYear ?? '')}`.slice(0, 180)
  }
  if (sectionKey === 'addresses' && data.addressType === 'Branch office') {
    return [data.officeName, data.branchCode ? `(${data.branchCode})` : ''].filter((value) => typeof value === 'string' && value).join(' ')
  }
  const titleField = sectionByKey[sectionKey]?.titleField
  const title = titleField ? data[titleField] : undefined
  return typeof title === 'string' || typeof title === 'number' ? String(title).trim() : ''
}

function statusFor(data: Record<string, unknown>) {
  for (const key of ['status', 'verificationStatus', 'approvalStatus', 'reviewStatus']) {
    const value = data[key]
    if (typeof value === 'string' && value.trim()) return value.trim()
  }
  return 'Active'
}

async function ownsOrganization(userId: string, organizationId: string) {
  const [organization] = await db.select({ id: organizationMasterCompanies.id }).from(organizationMasterCompanies).where(and(eq(organizationMasterCompanies.id, organizationId), eq(organizationMasterCompanies.ownerUserId, userId))).limit(1)
  return organization ?? null
}

async function findGroupCompany(userId: string, groupCompanyId: string) {
  const [group] = await db.select({ id: groupCompanyMaster.id, companyId: groupCompanyMaster.companyId, groupCode: groupCompanyMaster.groupCode, companyName: groupCompanyMaster.companyName }).from(groupCompanyMaster).where(and(eq(groupCompanyMaster.id, groupCompanyId), eq(groupCompanyMaster.ownerUserId, userId))).limit(1)
  return group ?? null
}

async function removeUnlinkedPrivateFile(pathname: unknown, ownerUserId: string, organizationId: string) {
  if (!isOrganizationFilePath(pathname, organizationId)) return
  const safePathname = pathname as string
  const documentTable = organizationMasterSectionTables.documents
  const additionalDocumentsTable = organizationMasterSectionTables['additional-documents']
  const bankingTable = organizationMasterSectionTables.banking
  const peopleTable = organizationMasterSectionTables.people
  const complianceTable = organizationMasterSectionTables.compliance
  const attachmentJson = JSON.stringify([{ filePath: safePathname }])
  const [legacyReferences, documentReferences, additionalDocumentReferences, bankingReferences, peopleReferences, complianceReferences] = await Promise.all([
    db.select({ id: organizationMasterRecords.id }).from(organizationMasterRecords).where(and(eq(organizationMasterRecords.ownerUserId, ownerUserId), eq(organizationMasterRecords.organizationId, organizationId), sql`${organizationMasterRecords.data}->>'filePath' = ${safePathname}`)).limit(1),
    db.select({ id: documentTable.id }).from(documentTable).where(and(eq(documentTable.ownerUserId, ownerUserId), eq(documentTable.organizationId, organizationId), sql`${documentTable.data}->>'filePath' = ${safePathname}`)).limit(1),
    db.select({ id: additionalDocumentsTable.id }).from(additionalDocumentsTable).where(and(eq(additionalDocumentsTable.ownerUserId, ownerUserId), eq(additionalDocumentsTable.organizationId, organizationId), sql`${additionalDocumentsTable.data}->>'filePath' = ${safePathname}`)).limit(1),
    db.select({ id: bankingTable.id }).from(bankingTable).where(and(eq(bankingTable.ownerUserId, ownerUserId), eq(bankingTable.organizationId, organizationId), sql`${bankingTable.data}->'attachments' @> ${attachmentJson}::jsonb`)).limit(1),
    db.select({ id: peopleTable.id }).from(peopleTable).where(and(eq(peopleTable.ownerUserId, ownerUserId), eq(peopleTable.organizationId, organizationId), sql`${peopleTable.data}->'attachments' @> ${attachmentJson}::jsonb`)).limit(1),
    db.select({ id: complianceTable.id }).from(complianceTable).where(and(eq(complianceTable.ownerUserId, ownerUserId), eq(complianceTable.organizationId, organizationId), sql`${complianceTable.data}->>'filePath' = ${safePathname}`)).limit(1),
  ])
  if (!legacyReferences.length && !documentReferences.length && !additionalDocumentReferences.length && !bankingReferences.length && !peopleReferences.length && !complianceReferences.length) await del(safePathname).catch(() => undefined)
}

async function readBody(request: Request) {
  return request.json().catch(() => null) as Promise<unknown>
}

async function writeAudit(input: {
  ownerUserId: string
  organizationId: string
  sectionKey: string
  recordId: string
  action: 'created' | 'updated' | 'deleted'
  summary: string
  actorEmail: string
  beforeData?: Record<string, unknown> | null
  afterData?: Record<string, unknown> | null
}, tx: DatabaseTransaction) {
  await tx.insert(organizationMasterAuditLogs).values({
    ownerUserId: input.ownerUserId,
    organizationId: input.organizationId,
    sectionKey: input.sectionKey,
    recordId: input.recordId,
    action: input.action,
    summary: input.summary,
    actorEmail: input.actorEmail,
    beforeData: input.beforeData ?? null,
    afterData: input.afterData ?? null,
  })
}

/** Business group for a new company: the one picked on the page (if it is this workspace's), else the one at the top. */
async function chosenGroup(request: Request, owner: string, picked: string | null | undefined) {
  if (picked) {
    const { rows } = await pool.query('SELECT id FROM business_groups WHERE id = $1 AND owner_user_id = $2', [picked, owner])
    if (rows.length) return picked
  }
  return activeGroupId(request, owner)
}

async function handleGET(request: Request) {
  const user = await requireApiUser(request)
  if (!user) return apiAuthError(request)

  const params = new URL(request.url).searchParams
  const resource = params.get('resource') ?? 'companies'
  const query = (params.get('q') ?? '').trim().slice(0, 120)

  if (resource === 'companies') {
    await ensureGroupCompanyLink()
    const conditions = [eq(organizationMasterCompanies.ownerUserId, user.id)]
    const groupId = params.get('group') === 'all' ? null : await activeGroupId(request, user.id)
    if (groupId) conditions.push(eq(organizationMasterCompanies.businessGroupId, groupId))
    if (query) conditions.push(or(ilike(organizationMasterCompanies.legalName, `%${query}%`), ilike(organizationMasterCompanies.tradeName, `%${query}%`), ilike(organizationMasterCompanies.companyCode, `%${query}%`))!)
    const companies = await db.select().from(organizationMasterCompanies).where(and(...conditions)).orderBy(organizationMasterCompanies.legalName).limit(5000)
    return NextResponse.json({ companies })
  }

  const organizationId = params.get('organizationId')
  if (!organizationId || !z.string().uuid().safeParse(organizationId).success) return jsonError('A valid organizationId is required.', 400)
  if (!(await ownsOrganization(user.id, organizationId))) return jsonError('Organization not found.', 404)

  if (resource === 'report') {
    const viewedAt = new Date()
    const sectionEntries = await Promise.all(Object.entries(organizationMasterSectionTables).map(async ([sectionKey, table]) => {
      const records = await db.select().from(table).where(and(eq(table.ownerUserId, user.id), eq(table.organizationId, organizationId))).orderBy(desc(table.updatedAt)).limit(300)
      return [sectionKey, records] as const
    }))
    await db.insert(organizationMasterAuditLogs).values({ ownerUserId: user.id, organizationId, sectionKey: 'report', recordId: organizationId, action: 'viewed', summary: 'Viewed consolidated organisation report.', actorEmail: user.email, createdAt: viewedAt })
    const events = await db.select({ action: organizationMasterAuditLogs.action, actorEmail: organizationMasterAuditLogs.actorEmail, createdAt: organizationMasterAuditLogs.createdAt, sectionKey: organizationMasterAuditLogs.sectionKey, recordId: organizationMasterAuditLogs.recordId, summary: organizationMasterAuditLogs.summary }).from(organizationMasterAuditLogs).where(and(eq(organizationMasterAuditLogs.ownerUserId, user.id), eq(organizationMasterAuditLogs.organizationId, organizationId))).orderBy(desc(organizationMasterAuditLogs.createdAt)).limit(500)
    return NextResponse.json({ sections: Object.fromEntries(sectionEntries), events, viewedAt })
  }

  if (resource === 'audit') {
    const section = params.get('section')
    const filters = [eq(organizationMasterAuditLogs.ownerUserId, user.id), eq(organizationMasterAuditLogs.organizationId, organizationId)]
    if (section && section !== 'all') filters.push(eq(organizationMasterAuditLogs.sectionKey, section))
    if (query) filters.push(or(ilike(organizationMasterAuditLogs.summary, `%${query}%`), ilike(organizationMasterAuditLogs.actorEmail, `%${query}%`))!)
    const events = await db.select({ id: organizationMasterAuditLogs.id, sectionKey: organizationMasterAuditLogs.sectionKey, recordId: organizationMasterAuditLogs.recordId, action: organizationMasterAuditLogs.action, summary: organizationMasterAuditLogs.summary, actorEmail: organizationMasterAuditLogs.actorEmail, createdAt: organizationMasterAuditLogs.createdAt }).from(organizationMasterAuditLogs).where(and(...filters)).orderBy(desc(organizationMasterAuditLogs.createdAt)).limit(300)
    return NextResponse.json({ events })
  }

  const section = params.get('section') ?? ''
  if (!sectionByKey[section]) return jsonError('Choose a valid organization master tab.', 400)
  const table = organizationMasterSectionTables[section as keyof typeof organizationMasterSectionTables]
  const filters = [eq(table.ownerUserId, user.id), eq(table.organizationId, organizationId)]
  if (query) filters.push(ilike(table.searchText, `%${query}%`))
  const records = await db.select().from(table).where(and(...filters)).orderBy(desc(table.updatedAt)).limit(300)
  await db.insert(organizationMasterAuditLogs).values({ ownerUserId: user.id, organizationId, sectionKey: section, action: 'viewed', summary: `Viewed ${sectionByKey[section].label} section.`, actorEmail: user.email })
  return NextResponse.json({ records })
}

async function handlePOST(request: Request) {
  const user = await requireApiUser(request)
  if (!user) return apiAuthError(request)
  const body = await readBody(request)
  await ensureGroupCompanyLink()
  const companyRequest = companyRequestSchema.safeParse(body)

  if (companyRequest.success) {
    const parsed = companySchema.safeParse(companyRequest.data.data)
    if (!parsed.success) return jsonError('Review the highlighted company profile fields.', 400, parsed.error.flatten())
    const values = parsed.data
    // Group-first rule: every company is created under a group company, and the group
    // code is stamped from the group master instead of being typed by hand.
    if (!values.groupCompanyId) return jsonError('Select the group company this organisation belongs to. Register the group company first if it is not listed.', 400)
    const group = await findGroupCompany(user.id, values.groupCompanyId)
    if (!group) return jsonError('Choose a group company from your group master.', 400)
    try {
      const company = await db.transaction(async (tx) => {
        const [created] = await tx.insert(organizationMasterCompanies).values({ ...values, groupCode: group.groupCode ?? group.companyId, businessGroupId: await chosenGroup(request, user.id, companyRequest.data.businessGroupId), ownerUserId: user.id }).returning()
        await writeAudit({ ownerUserId: user.id, organizationId: created.id, sectionKey: 'profile', recordId: created.id, action: 'created', summary: `Created organisation ${created.legalName} under group company ${group.companyName} (${group.groupCode ?? group.companyId}).`, actorEmail: user.email, afterData: created }, tx)
        return created
      })
      return NextResponse.json({ company }, { status: 201 })
    } catch (error) {
      if (isUniqueViolation(error)) return jsonError('Company code or PAN is already registered in your workspace.', 409)
      throw error
    }
  }

  const recordRequest = recordRequestSchema.safeParse(body)
  if (!recordRequest.success) return jsonError('The request is incomplete or invalid.', 400, recordRequest.error.flatten())
  const input = recordRequest.data
  const section = sectionByKey[input.section]
  const table = organizationMasterSectionTables[input.section as keyof typeof organizationMasterSectionTables]
  const recordSchema = makeRecordSchema(input.section)
  if (!section || !table || !recordSchema) return jsonError('Choose a valid organization master tab.', 400)
  if (!(await ownsOrganization(user.id, input.organizationId))) return jsonError('Organization not found.', 404)

  const parsed = recordSchema.safeParse(input.data)
  if (!parsed.success) return jsonError('Review the highlighted fields before saving.', 400, parsed.error.flatten())
  const data = compactData(parsed.data as Record<string, unknown>)
  if (input.section === 'registrations' && typeof data.registrationNumber === 'string') data.registrationNumber = data.registrationNumber.toUpperCase()
  if (data.filePath !== undefined && !isOrganizationFilePath(data.filePath, input.organizationId)) return jsonError('Upload documents through the secure attachment control.', 400)
  if (input.section === 'income-tax' && (Boolean(data.filePath) !== Boolean(data.fileName) || Boolean(data.filePath) !== Boolean(data.documentType) || Boolean(data.filePath) !== Boolean(data.financialYear))) return jsonError('Income-tax documents must include a file name, document type and financial year.', 400)
  if (input.section === 'compliance' && data.complianceCategory === 'GST') {
    if (typeof data.returnForm !== 'string' || typeof data.financialYear !== 'string' || !/^\d{4}-\d{2}$/.test(data.financialYear) || typeof data.period !== 'string' || !data.period.trim() || typeof data.gstin !== 'string' || !data.gstin.trim()) return jsonError('GST filings require a return form, financial year, tax period and GSTIN.', 400)
    if ((typeof data.filePath === 'string') !== (typeof data.fileName === 'string')) return jsonError('Upload both the filed return and its file name, or remove the file.', 400)
    if (['Filed', 'Completed'].includes(String(data.status)) && (!data.filePath || !data.filingDate)) return jsonError('A filed GST return requires its filed document and filing date.', 400)
  }
  if (['banking', 'people'].includes(input.section) && Array.isArray(data.attachments) && data.attachments.some((attachment) => { const item = attachment as { filePath?: unknown; companyId?: unknown }; return item.companyId !== input.organizationId || !isOrganizationFilePath(item.filePath, input.organizationId) })) return jsonError('Every evidence document must be a valid private upload linked to this company.', 400)
  if (input.section === 'addresses' && typeof data.branchCode === 'string' && await branchCodeExists(user.id, input.organizationId, data.branchCode)) return jsonError('This branch code is already in use for this organisation.', 409)
  if (input.section === 'registrations' && typeof data.officeCode === 'string' && data.officeCode && !await officeCodeExists(user.id, input.organizationId, data.officeCode)) return jsonError('Link this registration to a saved office code, or leave the office code blank.', 400)
  const title = titleFor(input.section, data)
  if (!title) return jsonError(`${section.fields.find((item) => item.key === section.titleField)?.label ?? 'Record name'} is required.`, 400)
  const status = statusFor(data)

  const record = await db.transaction(async (tx) => {
    const [created] = await tx.insert(table).values({ ownerUserId: user.id, organizationId: input.organizationId, title, status, data, searchText: searchText(data) }).returning()
    await writeAudit({ ownerUserId: user.id, organizationId: input.organizationId, sectionKey: input.section, recordId: created.id, action: 'created', summary: `Added ${section.label}: ${title}.`, actorEmail: user.email, afterData: data }, tx)
    return created
  })

  return NextResponse.json({ record }, { status: 201 })
}

async function handlePATCH(request: Request) {
  const user = await requireApiUser(request)
  if (!user) return apiAuthError(request)
  const body = await readBody(request)
  await ensureGroupCompanyLink()
  const companyRequest = companyMutationSchema.safeParse(body)

  if (companyRequest.success) {
    const parsed = companySchema.safeParse(companyRequest.data.data)
    if (!parsed.success) return jsonError('Review the highlighted company profile fields.', 400, parsed.error.flatten())
    // A company always stays linked to a group; the group code follows the group master.
    if (!parsed.data.groupCompanyId) return jsonError('Select the group company this organisation belongs to.', 400)
    const group = await findGroupCompany(user.id, parsed.data.groupCompanyId)
    if (!group) return jsonError('Choose a group company from your group master.', 400)
    const [before] = await db.select().from(organizationMasterCompanies).where(and(eq(organizationMasterCompanies.id, companyRequest.data.id), eq(organizationMasterCompanies.ownerUserId, user.id))).limit(1)
    if (!before) return jsonError('Organization not found.', 404)
    try {
      const company = await db.transaction(async (tx) => {
        const [updated] = await tx.update(organizationMasterCompanies).set({ ...parsed.data, groupCode: group.groupCode ?? group.companyId, updatedAt: new Date() }).where(and(eq(organizationMasterCompanies.id, companyRequest.data.id), eq(organizationMasterCompanies.ownerUserId, user.id))).returning()
        await writeAudit({ ownerUserId: user.id, organizationId: updated.id, sectionKey: 'profile', recordId: updated.id, action: 'updated', summary: `Updated organisation ${updated.legalName}.`, actorEmail: user.email, beforeData: before, afterData: updated }, tx)
        return updated
      })
      return NextResponse.json({ company })
    } catch (error) {
      if (isUniqueViolation(error)) return jsonError('Company code or PAN is already registered in your workspace.', 409)
      throw error
    }
  }

  const recordMutation = recordMutationSchema.safeParse(body)
  if (!recordMutation.success) return jsonError('The request is incomplete or invalid.', 400, recordMutation.error.flatten())
  const input = recordMutation.data
  const section = sectionByKey[input.section]
  const table = organizationMasterSectionTables[input.section as keyof typeof organizationMasterSectionTables]
  const recordSchema = makeRecordSchema(input.section)
  if (!section || !table || !recordSchema) return jsonError('Choose a valid organization master tab.', 400)
  if (!(await ownsOrganization(user.id, input.organizationId))) return jsonError('Organization not found.', 404)
  const parsed = recordSchema.safeParse(input.data)
  if (!parsed.success) return jsonError('Review the highlighted fields before saving.', 400, parsed.error.flatten())
  const data = compactData(parsed.data as Record<string, unknown>)
  if (input.section === 'registrations' && typeof data.registrationNumber === 'string') data.registrationNumber = data.registrationNumber.toUpperCase()
  if (data.filePath !== undefined && !isOrganizationFilePath(data.filePath, input.organizationId)) return jsonError('Upload documents through the secure attachment control.', 400)
  if (input.section === 'income-tax' && (Boolean(data.filePath) !== Boolean(data.fileName) || Boolean(data.filePath) !== Boolean(data.documentType) || Boolean(data.filePath) !== Boolean(data.financialYear))) return jsonError('Income-tax documents must include a file name, document type and financial year.', 400)
  if (input.section === 'compliance' && data.complianceCategory === 'GST') {
    if (typeof data.returnForm !== 'string' || typeof data.financialYear !== 'string' || !/^\d{4}-\d{2}$/.test(data.financialYear) || typeof data.period !== 'string' || !data.period.trim() || typeof data.gstin !== 'string' || !data.gstin.trim()) return jsonError('GST filings require a return form, financial year, tax period and GSTIN.', 400)
    if ((typeof data.filePath === 'string') !== (typeof data.fileName === 'string')) return jsonError('Upload both the filed return and its file name, or remove the file.', 400)
    if (['Filed', 'Completed'].includes(String(data.status)) && (!data.filePath || !data.filingDate)) return jsonError('A filed GST return requires its filed document and filing date.', 400)
  }
  if (['banking', 'people'].includes(input.section) && Array.isArray(data.attachments) && data.attachments.some((attachment) => { const item = attachment as { filePath?: unknown; companyId?: unknown }; return item.companyId !== input.organizationId || !isOrganizationFilePath(item.filePath, input.organizationId) })) return jsonError('Every evidence document must be a valid private upload linked to this company.', 400)
  if (input.section === 'addresses' && typeof data.branchCode === 'string' && await branchCodeExists(user.id, input.organizationId, data.branchCode, input.id)) return jsonError('This branch code is already in use for this organisation.', 409)
  if (input.section === 'registrations' && typeof data.officeCode === 'string' && data.officeCode && !await officeCodeExists(user.id, input.organizationId, data.officeCode)) return jsonError('Link this registration to a saved office code, or leave the office code blank.', 400)
  const title = titleFor(input.section, data)
  if (!title) return jsonError(`${section.fields.find((item) => item.key === section.titleField)?.label ?? 'Record name'} is required.`, 400)
  const status = statusFor(data)
  const conditions = and(eq(table.id, input.id), eq(table.ownerUserId, user.id), eq(table.organizationId, input.organizationId))
  const [before] = await db.select().from(table).where(conditions).limit(1)
  if (!before) return jsonError('Record not found.', 404)
  if (before.data.documentApprovals && typeof before.data.documentApprovals === 'object') data.documentApprovals = before.data.documentApprovals
  if (input.section === 'addresses' && before.data.branchCode !== data.branchCode && typeof before.data.branchCode === 'string' && await officeCodeInUse(user.id, input.organizationId, before.data.branchCode)) return jsonError('This branch code is linked to statutory records. Reassign those records before changing the code.', 409)

  const record = await db.transaction(async (tx) => {
    const [updated] = await tx.update(table).set({ title, status, data, searchText: searchText(data), updatedAt: new Date() }).where(conditions).returning()
    await writeAudit({ ownerUserId: user.id, organizationId: input.organizationId, sectionKey: input.section, recordId: updated.id, action: 'updated', summary: `Updated ${section.label}: ${title}.`, actorEmail: user.email, beforeData: before.data, afterData: data }, tx)
    return updated
  })

  if (before.data.filePath !== data.filePath) await removeUnlinkedPrivateFile(before.data.filePath, user.id, input.organizationId)
  if (['banking', 'people'].includes(input.section)) {
    const previousPaths = Array.isArray(before.data.attachments) ? before.data.attachments.map((item) => (item as { filePath?: unknown }).filePath).filter((path): path is string => typeof path === 'string') : []
    const retainedPaths = new Set(Array.isArray(data.attachments) ? data.attachments.map((item) => (item as { filePath?: unknown }).filePath).filter((path): path is string => typeof path === 'string') : [])
    await Promise.all(previousPaths.filter((path) => !retainedPaths.has(path)).map((path) => removeUnlinkedPrivateFile(path, user.id, input.organizationId)))
  }
  return NextResponse.json({ record })
}

async function handleDELETE(request: Request) {
  const user = await requireApiUser(request)
  if (!user) return apiAuthError(request)
  const params = new URL(request.url).searchParams
  const parsed = deleteRequestSchema.safeParse({ resource: params.get('resource'), id: params.get('id'), organizationId: params.get('organizationId'), section: params.get('section') })
  if (!parsed.success) return jsonError('A valid record, organization and tab are required.', 400)
  const input = parsed.data
  const section = sectionByKey[input.section]
  const table = organizationMasterSectionTables[input.section as keyof typeof organizationMasterSectionTables]
  if (!section || !table) return jsonError('Choose a valid organization master tab.', 400)
  if (!(await ownsOrganization(user.id, input.organizationId))) return jsonError('Organization not found.', 404)
  const conditions = and(eq(table.id, input.id), eq(table.ownerUserId, user.id), eq(table.organizationId, input.organizationId))
  const [record] = await db.select().from(table).where(conditions).limit(1)
  if (!record) return jsonError('Record not found.', 404)
  if (input.section === 'addresses' && typeof record.data.branchCode === 'string' && await officeCodeInUse(user.id, input.organizationId, record.data.branchCode)) return jsonError('This office has linked statutory records. Reassign or remove them before deleting the office.', 409)

  await db.transaction(async (tx) => {
    await tx.delete(table).where(conditions)
    await writeAudit({ ownerUserId: user.id, organizationId: input.organizationId, sectionKey: input.section, recordId: record.id, action: 'deleted', summary: `Removed ${section.label}: ${record.title}.`, actorEmail: user.email, beforeData: record.data }, tx)
  })
  await removeUnlinkedPrivateFile(record.data.filePath, user.id, input.organizationId)
  if (['banking', 'people'].includes(input.section) && Array.isArray(record.data.attachments)) {
    await Promise.all(record.data.attachments.map((item) => removeUnlinkedPrivateFile((item as { filePath?: unknown }).filePath, user.id, input.organizationId)))
  }

  return NextResponse.json({ deleted: true })
}

function isUniqueViolation(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === '23505'
}

// Each request runs in its own organisation context (see lib/db/tenant-context.ts).
export const GET = withTenant(handleGET)
export const POST = withTenant(handlePOST)
export const PATCH = withTenant(handlePATCH)
export const DELETE = withTenant(handleDELETE)
