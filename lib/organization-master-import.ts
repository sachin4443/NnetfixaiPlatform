import * as XLSX from 'xlsx'
import { jsPDF } from 'jspdf'
import autoTable from 'jspdf-autotable'
import { z } from 'zod'
import type { MasterField } from '@/lib/organization-master-definitions'
import { companySchema, compactData, dedupKey, makeRecordSchema, titleFor } from '@/lib/organization-master-validation'

// Client-side spreadsheet parsing, validation preview, template generation and
// CSV / Excel / PDF export for every organisation-master tab. Validation reuses
// makeRecordSchema / companySchema so the preview matches the server exactly.

export type ImportRecord = { id: string; title: string; status: string; data: Record<string, unknown>; createdAt: string; updatedAt: string }
export type ParsedRow = { rowNumber: number; values: Record<string, string | number> }
export type RowValidation = {
  rowNumber: number
  values: Record<string, string | number>
  payload?: Record<string, unknown>
  status: 'valid' | 'invalid'
  action: 'insert' | 'update' | 'skip'
  title?: string
  fieldErrors?: Record<string, string[]>
}
export type ParseResult = { rows: ParsedRow[]; headers: string[]; mappedColumns: number; error?: string }
export type ImportRelationship = { groupCompanyCode: string; companyCode: string; companyName: string }

const UPPER_KEYS = new Set(['pan', 'tan', 'gstin', 'cin', 'ifscCode', 'accountingCurrency', 'currency', 'registrationNumber', 'panNumber'])

// Relationship columns included in every import template and export. The import API
// resolves these codes against the database (group_company_master → child company), so a
// sheet can spread rows across companies and each record still lands under the right one.
const relationshipColumns: readonly MasterField[] = [
  { key: 'groupCompanyCode', label: 'Group company code', type: 'text', maxLength: 40 },
  { key: 'companyCode', label: 'Company code', type: 'text', maxLength: 40 },
  { key: 'companyName', label: 'Company name', type: 'text', maxLength: 200 },
]

// The company-profile template already carries "Company code" and "Legal name" as section
// fields, so only the group link column is added there; record tabs get all three.
function relationshipColumnsFor(resource: 'records' | 'companies') {
  return resource === 'companies' ? relationshipColumns.slice(0, 1) : relationshipColumns
}

function excelSerialToIso(serial: number) {
  const utcDays = Math.floor(serial - 25569)
  return new Date(utcDays * 86400 * 1000).toISOString().slice(0, 10)
}

export function normalizeDate(value: unknown): string {
  if (value instanceof Date && !Number.isNaN(value.getTime())) return value.toISOString().slice(0, 10)
  if (typeof value === 'number' && Number.isFinite(value)) return excelSerialToIso(value)
  const text = String(value ?? '').trim()
  if (!text) return ''
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) return text
  const dmy = text.match(/^(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{4})$/)
  if (dmy) return `${dmy[3]}-${dmy[2].padStart(2, '0')}-${dmy[1].padStart(2, '0')}`
  const ymd = text.match(/^(\d{4})[/](\d{1,2})[/](\d{1,2})$/)
  if (ymd) return `${ymd[1]}-${ymd[2].padStart(2, '0')}-${ymd[3].padStart(2, '0')}`
  const parsed = Date.parse(text)
  if (!Number.isNaN(parsed)) return new Date(parsed).toISOString().slice(0, 10)
  return text
}

export function normalizeCell(field: MasterField, raw: unknown): string | number {
  if (raw === null || raw === undefined) return ''
  if (field.type === 'date') return normalizeDate(raw)
  if (field.type === 'number' || field.type === 'percent') {
    if (typeof raw === 'number' && Number.isFinite(raw)) return raw
    const text = String(raw).trim().replace(/,/g, '')
    if (!text) return ''
    const num = Number(text)
    return Number.isFinite(num) ? num : text
  }
  let text = raw instanceof Date ? normalizeDate(raw) : String(raw).trim()
  if (UPPER_KEYS.has(field.key)) text = text.toUpperCase()
  if (field.type === 'select' && field.options) {
    const match = field.options.find((option) => option.toLowerCase() === text.toLowerCase())
    if (match) text = match
  }
  return text
}

function normalizeHeader(text: string) {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, '')
}

export function mapHeaderToFieldKey(fields: readonly MasterField[], header: string): string | null {
  const raw = String(header ?? '').trim()
  if (!raw) return null
  const byKey = fields.find((field) => field.key === raw)
  if (byKey) return byKey.key
  const byLabel = fields.find((field) => field.label === raw)
  if (byLabel) return byLabel.key
  const norm = normalizeHeader(raw)
  const byNormLabel = fields.find((field) => normalizeHeader(field.label) === norm)
  if (byNormLabel) return byNormLabel.key
  const byNormKey = fields.find((field) => normalizeHeader(field.key) === norm)
  if (byNormKey) return byNormKey.key
  return null
}

export async function parseImportFile(fields: readonly MasterField[], file: File, resource: 'records' | 'companies' = 'records'): Promise<ParseResult> {
  const buffer = await file.arrayBuffer()
  let workbook: XLSX.WorkBook
  try {
    workbook = XLSX.read(new Uint8Array(buffer), { type: 'array', cellDates: true })
  } catch {
    return { rows: [], headers: [], mappedColumns: 0, error: 'Could not read this file. Upload a valid .xlsx or .csv.' }
  }
  const sheetName = workbook.SheetNames[0]
  const sheet = sheetName ? workbook.Sheets[sheetName] : undefined
  if (!sheet) return { rows: [], headers: [], mappedColumns: 0, error: 'The file has no readable sheet.' }
  const matrix = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, raw: true, defval: '', blankrows: false })
  if (!matrix.length) return { rows: [], headers: [], mappedColumns: 0, error: 'The file is empty.' }
  const headers = (matrix[0] as unknown[]).map((cell) => String(cell ?? '').trim())
  const allFields = [...relationshipColumnsFor(resource), ...fields]
  const columnFields = headers.map((header) => {
    const key = mapHeaderToFieldKey(allFields, header)
    return key ? allFields.find((field) => field.key === key) ?? null : null
  })
  const mappedColumns = columnFields.filter(Boolean).length
  if (!mappedColumns) return { rows: [], headers, mappedColumns: 0, error: 'No columns matched this tab. Download the template and keep its exact column headings.' }
  const rows: ParsedRow[] = []
  for (let index = 1; index < matrix.length; index++) {
    const rawRow = (matrix[index] as unknown[]) ?? []
    const values: Record<string, string | number> = {}
    let hasValue = false
    columnFields.forEach((field, columnIndex) => {
      if (!field) return
      const normalized = normalizeCell(field, rawRow[columnIndex])
      if (normalized !== '') hasValue = true
      values[field.key] = normalized
    })
    if (!hasValue) continue
    rows.push({ rowNumber: index + 1, values })
  }
  if (!rows.length) return { rows: [], headers, mappedColumns, error: 'No data rows found below the header row.' }
  return { rows, headers, mappedColumns }
}

function flattenFieldErrors(error: z.ZodError): Record<string, string[]> {
  const result: Record<string, string[]> = {}
  for (const issue of error.issues) {
    const key = issue.path.length ? String(issue.path[0]) : '_row'
    const messages = result[key] ?? []
    messages.push(issue.message)
    result[key] = messages
  }
  return result
}

export function validateImportRows(options: {
  sectionKey: string
  rows: ParsedRow[]
  existingRecords: ImportRecord[]
  resource: 'records' | 'companies'
  buildGroupStamp?: (sectionKey: string, fy?: string) => Record<string, string>
}): RowValidation[] {
  const { sectionKey, rows, existingRecords, resource, buildGroupStamp } = options

  if (resource === 'companies') {
    return rows.map((row) => {
      const parsed = companySchema.safeParse(row.values)
      if (!parsed.success) return { rowNumber: row.rowNumber, values: row.values, status: 'invalid' as const, action: 'skip' as const, fieldErrors: flattenFieldErrors(parsed.error) }
      return { rowNumber: row.rowNumber, values: row.values, payload: { ...row.values }, status: 'valid' as const, action: 'update' as const, title: String(parsed.data.legalName ?? '') }
    })
  }

  const schema = makeRecordSchema(sectionKey)
  if (!schema) return rows.map((row) => ({ rowNumber: row.rowNumber, values: row.values, status: 'invalid' as const, action: 'skip' as const, fieldErrors: { _row: ['Unknown organisation-master tab.'] } }))

  const existingByKey = new Map<string, ImportRecord>()
  for (const record of existingRecords) {
    const key = dedupKey(sectionKey, record.data)
    if (!existingByKey.has(key)) existingByKey.set(key, record)
  }
  const seenKeys = new Set<string>()
  const results: RowValidation[] = []
  // Relationship codes typed in the sheet must survive the preview stamp so the server can
  // resolve each row against the right child company; the server re-stamps authoritatively.
  const relationshipKeys = ['groupCompanyCode', 'companyCode', 'companyName']

  for (const row of rows) {
    const stamp = buildGroupStamp ? buildGroupStamp(sectionKey, String(row.values.financialYear ?? '')) : {}
    const sheetRelationship = Object.fromEntries(relationshipKeys.filter((key) => String(row.values[key] ?? '').trim() !== '').map((key) => [key, row.values[key]]))
    const candidate: Record<string, unknown> = { ...row.values, ...stamp, ...sheetRelationship }
    const parsed = schema.safeParse(candidate)
    if (!parsed.success) {
      results.push({ rowNumber: row.rowNumber, values: row.values, status: 'invalid', action: 'skip', fieldErrors: flattenFieldErrors(parsed.error) })
      continue
    }
    const data = compactData(parsed.data as Record<string, unknown>)
    const title = titleFor(sectionKey, data)
    if (!title) {
      results.push({ rowNumber: row.rowNumber, values: row.values, status: 'invalid', action: 'skip', fieldErrors: { _row: ['The record name / title field is required.'] } })
      continue
    }
    const key = dedupKey(sectionKey, data)
    const isUpdate = existingByKey.has(key) || seenKeys.has(key)
    seenKeys.add(key)
    results.push({ rowNumber: row.rowNumber, values: row.values, payload: candidate, status: 'valid', action: isUpdate ? 'update' : 'insert', title })
  }
  return results
}

function sampleValue(field: MasterField): string {
  if (field.type === 'select') return field.options?.[0] ?? ''
  if (field.type === 'date') return '2026-01-15'
  if (field.type === 'number') return '1000'
  if (field.type === 'percent') return '10'
  if (field.type === 'email') return 'name@example.com'
  if (field.type === 'tel') return '+91 98765 43210'
  if (field.type === 'url') return 'https://example.com'
  if (field.key === 'pan' || field.key === 'panNumber') return 'ABCDE1234F'
  if (field.key === 'tan') return 'ABCD12345E'
  if (field.key === 'gstin') return '22ABCDE1234F1Z5'
  if (field.key === 'ifscCode') return 'HDFC0001234'
  if (field.key === 'accountingCurrency' || field.key === 'currency') return 'INR'
  return ''
}

function typeHint(field: MasterField): string {
  if (field.type === 'date') return 'Date · YYYY-MM-DD'
  if (field.type === 'number') return 'Whole or decimal number'
  if (field.type === 'percent') return 'Number 0–100'
  if (field.type === 'email') return 'Email address'
  if (field.type === 'tel') return 'Phone number'
  if (field.type === 'url') return 'https://…'
  if (field.type === 'textarea') return 'Long text'
  if (field.type === 'select') return 'Choose one allowed value'
  return 'Text'
}

export function buildTemplateMatrix(fields: readonly MasterField[], relationship?: ImportRelationship, resource: 'records' | 'companies' = 'records'): string[][] {
  const columns = relationshipColumnsFor(resource)
  const sampleRelationship: Record<string, string> = {
    groupCompanyCode: relationship?.groupCompanyCode || 'GC-0001',
    companyCode: relationship?.companyCode || 'COMP-001',
    companyName: relationship?.companyName || 'Example Company Private Limited',
  }
  return [
    [...columns.map((field) => field.label), ...fields.map((field) => field.label)],
    [...columns.map((field) => sampleRelationship[field.key] ?? ''), ...fields.map((field) => sampleValue(field))],
  ]
}

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  document.body.appendChild(anchor)
  anchor.click()
  document.body.removeChild(anchor)
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export function exportMatrixToCsv(filename: string, matrix: (string | number)[][]) {
  const csv = matrix.map((row) => row.map((cell) => `"${String(cell ?? '').replaceAll('"', '""')}"`).join(',')).join('\r\n')
  downloadBlob(new Blob([`\ufeff${csv}`], { type: 'text/csv;charset=utf-8' }), filename)
}

export function exportRowsToExcel(filename: string, sheetName: string, rows: Record<string, unknown>[]) {
  const worksheet = XLSX.utils.json_to_sheet(rows)
  const workbook = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(workbook, worksheet, sheetName.slice(0, 31))
  XLSX.writeFile(workbook, filename)
}

export function exportMatrixToPdf(filename: string, title: string, subtitle: string, columns: string[], rows: (string | number)[][]) {
  const doc = new jsPDF({ orientation: columns.length > 5 ? 'landscape' : 'portrait', unit: 'pt', format: 'a4' })
  doc.setFontSize(15)
  doc.setTextColor(16, 45, 75)
  doc.text(title, 40, 44)
  doc.setFontSize(9)
  doc.setTextColor(100, 116, 139)
  doc.text(subtitle, 40, 60)
  autoTable(doc, {
    head: [columns],
    body: rows.map((row) => row.map((cell) => String(cell ?? ''))),
    startY: 74,
    styles: { fontSize: 7, cellPadding: 3, overflow: 'linebreak' },
    headStyles: { fillColor: [16, 45, 75], textColor: 255, fontSize: 7, fontStyle: 'bold' },
    alternateRowStyles: { fillColor: [245, 247, 250] },
    margin: { left: 40, right: 40 },
  })
  doc.save(filename)
}

function relationshipCell(record: ImportRecord, column: MasterField, relationship?: ImportRelationship) {
  const value = record.data[column.key]
  if (value !== undefined && value !== null && String(value).trim() !== '') return String(value)
  return relationship?.[column.key as keyof ImportRelationship] ?? ''
}

export function recordsToExportRows(fields: readonly MasterField[], records: ImportRecord[], relationship?: ImportRelationship, resource: 'records' | 'companies' = 'records'): Record<string, unknown>[] {
  const columns = relationshipColumnsFor(resource)
  return records.map((record) => {
    const row: Record<string, unknown> = { 'Record ID': record.id }
    for (const column of columns) row[column.label] = relationshipCell(record, column, relationship)
    for (const field of fields) {
      const value = record.data[field.key]
      row[field.label] = value === undefined || value === null ? '' : typeof value === 'object' ? JSON.stringify(value) : String(value)
    }
    row['Last updated'] = record.updatedAt ? new Date(record.updatedAt).toISOString().slice(0, 10) : ''
    return row
  })
}

function columnsWithData(fields: readonly MasterField[], records: ImportRecord[]): MasterField[] {
  return fields.filter((field) => records.some((record) => {
    const value = record.data[field.key]
    return value !== undefined && value !== null && String(value).trim() !== ''
  }))
}

export function exportRecords(options: { format: 'csv' | 'excel' | 'pdf'; sectionKey: string; label: string; fields: readonly MasterField[]; records: ImportRecord[]; organizationName?: string; relationship?: ImportRelationship; resource?: 'records' | 'companies' }) {
  const { format, sectionKey, label, fields, records, organizationName, relationship, resource = 'records' } = options
  if (!records.length) return false
  const base = `${sectionKey}-${new Date().toISOString().slice(0, 10)}`
  if (format === 'excel') {
    exportRowsToExcel(`${base}.xlsx`, label, recordsToExportRows(fields, records, relationship, resource))
    return true
  }
  if (format === 'csv') {
    const rows = recordsToExportRows(fields, records, relationship, resource)
    const columns = Object.keys(rows[0] ?? {})
    exportMatrixToCsv(`${base}.csv`, [columns, ...rows.map((row) => columns.map((column) => String(row[column] ?? '')))])
    return true
  }
  const relationshipCols = relationshipColumnsFor(resource).filter((column) => records.some((record) => relationshipCell(record, column, relationship) !== ''))
  const pdfFields = columnsWithData(fields, records)
  const columns = ['Record', ...relationshipCols.map((column) => column.label), ...pdfFields.map((field) => field.label)]
  const rows = records.map((record) => [record.title, ...relationshipCols.map((column) => relationshipCell(record, column, relationship)), ...pdfFields.map((field) => {
    const value = record.data[field.key]
    return value === undefined || value === null ? '' : typeof value === 'object' ? JSON.stringify(value) : String(value)
  })])
  const subtitle = `${organizationName ? `${organizationName} · ` : ''}${records.length} record${records.length === 1 ? '' : 's'} · generated ${new Date().toLocaleString()}`
  exportMatrixToPdf(`${base}.pdf`, label, subtitle, columns, rows)
  return true
}

export function downloadTemplate(options: { format: 'csv' | 'excel'; sectionKey: string; fields: readonly MasterField[]; relationship?: ImportRelationship; resource?: 'records' | 'companies' }) {
  const { format, sectionKey, fields, relationship, resource = 'records' } = options
  const matrix = buildTemplateMatrix(fields, relationship, resource)
  if (format === 'csv') {
    exportMatrixToCsv(`${sectionKey}-import-template.csv`, matrix)
    return
  }
  const worksheet = XLSX.utils.aoa_to_sheet(matrix)
  worksheet['!cols'] = matrix[0].map(() => ({ wch: 24 }))
  const guide = XLSX.utils.aoa_to_sheet([
    ['Column heading', 'Field key', 'Type', 'Required', 'Allowed values / format', 'Max length'],
    ...relationshipColumnsFor(resource).map((field) => [field.label, field.key, 'relationship', 'No', 'Resolved from the database · links the row to its group company and child company', field.maxLength ? String(field.maxLength) : '']),
    ...fields.map((field) => [field.label, field.key, field.type, field.required ? 'Yes' : 'No', field.options ? field.options.join(' | ') : typeHint(field), field.maxLength ? String(field.maxLength) : '']),
  ])
  guide['!cols'] = [{ wch: 32 }, { wch: 24 }, { wch: 10 }, { wch: 10 }, { wch: 58 }, { wch: 10 }]
  const workbook = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(workbook, worksheet, 'Template')
  XLSX.utils.book_append_sheet(workbook, guide, 'Field guide')
  XLSX.writeFile(workbook, `${sectionKey}-import-template.xlsx`)
}
