import { z } from 'zod'
import { sectionByKey } from '@/lib/organization-master-definitions'

// Single source of truth for organisation-master validation. The form-entry API
// (app/api/organization-master/route.ts) and the bulk-import API + client preview
// (lib/organization-master-import.ts) both validate through these helpers, so a
// spreadsheet row is held to exactly the same rules as a field typed in the UI.

export const requiredText = (maximum: number) => z.string().trim().min(1).max(maximum)
export const nullableText = (maximum: number) => z.string().trim().max(maximum).optional().transform((value) => value || null)
export const validDate = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00.000Z`))
export const nullableDate = z.string().trim().refine((value) => !value || validDate(value), 'Enter a valid date.').optional().transform((value) => value || null)
export const optionalUrl = (maximum: number) => z.string().trim().max(maximum).refine((value) => !value || /^https?:\/\//i.test(value) && URL.canParse(value), 'Enter a valid http or https URL.').optional().transform((value) => value || null)

export const companySchema = z.object({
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
  // Classification inside the group and the group's ownership stake in this company.
  groupRelationship: nullableText(60),
  ownershipPercentage: z.preprocess((value) => value === '' || value === null || value === undefined ? null : Number(value), z.number({ error: 'Ownership percentage must be a number.' }).min(0).max(100).nullable()).transform((value) => value ?? null),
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

export function makeRecordSchema(sectionKey: string) {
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

export function compactData(value: Record<string, unknown>) {
  return Object.fromEntries(Object.entries(value).filter(([, item]) => item !== '' && item !== undefined && item !== null)) as Record<string, unknown>
}

export function searchText(data: Record<string, unknown>) {
  return Object.values(data).flatMap((value) => Array.isArray(value) ? value : [value]).filter((value) => value !== null && value !== undefined).map(String).join(' ').slice(0, 8000)
}

export function titleFor(sectionKey: string, data: Record<string, unknown>) {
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

export function statusFor(data: Record<string, unknown>) {
  for (const key of ['status', 'verificationStatus', 'approvalStatus', 'reviewStatus']) {
    const value = data[key]
    if (typeof value === 'string' && value.trim()) return value.trim()
  }
  return 'Active'
}

// Fields that uniquely identify a record within a section, used to detect an
// existing row during bulk import so records are updated instead of duplicated.
export const SECTION_UNIQUE_KEYS: Record<string, string[]> = {
  addresses: ['addressType', 'branchCode', 'addressLine1', 'city', 'postalCode'],
  registrations: ['registrationType', 'registrationNumber'],
  'income-tax': ['assessmentYear', 'documentType', 'financialYear', 'returnType'],
  'roc-verification': ['companyStatus', 'rocRegistrationNumber', 'verifiedOn'],
  incorporation: ['recordType', 'documentNumber', 'issueDate'],
  msme: ['registrationNumber'],
  governance: ['provisionTitle'],
  people: ['fullName', 'personType', 'dinDpin'],
  banking: ['bankName', 'accountType', 'accountNumberLast4'],
  licenses: ['documentCategory', 'documentTitle', 'documentNumber'],
  documents: ['documentTitle', 'fileName'],
  'additional-documents': ['documentTitle', 'relatedTo', 'fileName'],
  compliance: ['complianceCategory', 'obligationName', 'period', 'financialYear'],
  'ai-intelligence': ['sourceDocument', 'extractedField'],
}

export function dedupKey(sectionKey: string, data: Record<string, unknown>) {
  const keys = SECTION_UNIQUE_KEYS[sectionKey] ?? [sectionByKey[sectionKey]?.titleField ?? 'title']
  return keys
    .map((key) => {
      const value = data[key]
      return value === undefined || value === null ? '' : String(value).trim().toLowerCase()
    })
    .join('||')
}

/**
 * Private-upload pathnames are always scoped to one organisation's folder, so a
 * record can only ever reference a file that was uploaded for that company.
 */
export function isOrganizationFilePath(value: unknown, organizationId: string) {
  return typeof value === 'string' && value.length <= 500 && value.startsWith(`organization-master/${organizationId}/`) && !value.includes('..')
}
