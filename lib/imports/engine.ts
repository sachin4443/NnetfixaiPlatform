import * as XLSX from 'xlsx'
import { pool } from '@/lib/db/index'
import { seal, unseal } from '@/lib/secure-fields'
import type { ColumnDef, ImportContext, ImportType, RawRow } from './registry'

export const MAX_IMPORT_ROWS = 5000
export const MAX_IMPORT_BYTES = 10 * 1024 * 1024
const SEAL_PURPOSE = 'import-batch'
const SEALED = 'sealed:'

export type Mapping = Record<string, string | null>
export type StoredRow = { row: number; values: RawRow; errors: string[]; imported?: boolean }

const norm = (value: string) => value.toLowerCase().replace(/[^a-z0-9]/g, '')

/** Reads the first sheet (or one called "Data"): header row + data rows as text. */
export function readSheet(buffer: Buffer): { headers: string[]; rows: unknown[][] } {
  const book = XLSX.read(buffer, { type: 'buffer', cellDates: false, dense: true })
  const name = book.SheetNames.find((n) => n.toLowerCase() === 'data') ?? book.SheetNames[0]
  if (!name) throw new Error('The file has no sheets.')
  const matrix = XLSX.utils.sheet_to_json<unknown[]>(book.Sheets[name], { header: 1, raw: true, defval: '', blankrows: false })
  const headerIndex = matrix.findIndex((r) => r.some((c) => String(c).trim()))
  if (headerIndex < 0) throw new Error('The sheet is empty.')
  const headers = matrix[headerIndex].map((c) => String(c).trim())
  const rows = matrix.slice(headerIndex + 1).filter((r) => r.some((c) => String(c ?? '').trim()))
  return { headers, rows }
}

/** Column key -> header, matched on label, key or aliases (case, spaces and punctuation ignored). */
export function autoMap(columns: ColumnDef[], headers: string[]): Mapping {
  const byNorm = new Map(headers.map((h) => [norm(h.replace(/\*$/, '')), h]))
  return Object.fromEntries(columns.map((c) => [c.key, [c.label, c.key, ...(c.aliases ?? [])].map((n) => byNorm.get(norm(n))).find(Boolean) ?? null]))
}

function cellText(value: unknown, type: ColumnDef['type']): string {
  if (value === null || value === undefined) return ''
  if (type === 'date') {
    if (typeof value === 'number' && value > 0 && value < 2958466) {
      const d = XLSX.SSF.parse_date_code(value)
      return `${d.y}-${String(d.m).padStart(2, '0')}-${String(d.d).padStart(2, '0')}`
    }
    const text = String(value).trim()
    const dmy = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(text)
    if (dmy) return `${dmy[3]}-${dmy[2].padStart(2, '0')}-${dmy[1].padStart(2, '0')}`
    return text
  }
  if (typeof value === 'number') return Number.isInteger(value) ? value.toFixed(0) : String(value)
  return String(value).trim()
}

export function applyMapping(type: ImportType, headers: string[], rows: unknown[][], mapping: Mapping): RawRow[] {
  const index = Object.fromEntries(type.columns.map((c) => [c.key, mapping[c.key] ? headers.indexOf(mapping[c.key] as string) : -1]))
  return rows.map((r) => Object.fromEntries(type.columns.map((c) => [c.key, index[c.key] >= 0 ? cellText(r[index[c.key]], c.type) : ''])))
}

export function mappingProblems(type: ImportType, headers: string[], mapping: Mapping): string[] {
  const problems: string[] = []
  for (const c of type.columns) {
    const header = mapping[c.key]
    if (header && !headers.includes(header)) problems.push(`Column "${header}" is not in the file.`)
    if (c.required && !header) problems.push(`Required column "${c.label}" is not mapped.`)
  }
  const used = Object.values(mapping).filter(Boolean)
  const repeated = used.filter((h, i) => used.indexOf(h) !== i)
  if (repeated.length) problems.push(`Column "${repeated[0]}" is mapped twice.`)
  return problems
}

/** Sensitive cells are kept encrypted in the stored batch, and masked in anything shown or downloaded. */
export function sealRow(type: ImportType, values: RawRow): RawRow {
  const out = { ...values }
  for (const c of type.columns) if (c.sensitive && out[c.key]) out[c.key] = SEALED + seal(SEAL_PURPOSE, out[c.key])
  return out
}
export function unsealRow(values: RawRow): RawRow {
  return Object.fromEntries(Object.entries(values).map(([k, v]) => [k, v?.startsWith(SEALED) ? unseal(SEAL_PURPOSE, v.slice(SEALED.length)) ?? '' : v]))
}
export function maskRow(values: RawRow): RawRow {
  return Object.fromEntries(Object.entries(values).map(([k, v]) => [k, v?.startsWith(SEALED) ? '•••• (hidden)' : v]))
}

/** Validates rows against the type and returns stored rows (row = Excel row number). */
export async function checkRows(type: ImportType, rows: RawRow[], ctx: ImportContext): Promise<StoredRow[]> {
  const results = await type.check(rows, ctx, pool)
  const required = type.columns.filter((c) => c.required)
  return rows.map((values, i) => {
    const missing = required.filter((c) => !values[c.key]?.trim()).map((c) => `${c.label} is required.`)
    const errors = [...new Set([...missing, ...results[i].errors])]
    return { row: i + 2, values, errors }
  })
}

export type CommitResult = { imported: number; failed: number; warnings: string[]; rows: StoredRow[] }

/**
 * Imports in one transaction. all-or-nothing: any error rolls everything back.
 * valid-only: rows with errors are skipped; a row the database refuses is rolled
 * back on its own (savepoint) and reported; the rest are kept.
 */
export async function commitRows(type: ImportType, stored: StoredRow[], ctx: ImportContext, mode: 'valid-only' | 'all-or-nothing'): Promise<CommitResult> {
  const plain = stored.map((r) => unsealRow(r.values))
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    // Re-check now: the organisation's data may have changed since the preview.
    const results = await type.check(plain, ctx, client)
    const rows: StoredRow[] = stored.map((r, i) => ({ ...r, errors: [...new Set([...type.columns.filter((c) => c.required && !plain[i][c.key]?.trim()).map((c) => `${c.label} is required.`), ...results[i].errors])] }))
    if (mode === 'all-or-nothing' && rows.some((r) => r.errors.length)) {
      await client.query('ROLLBACK')
      return { imported: 0, failed: rows.filter((r) => r.errors.length).length, warnings: ['Nothing was imported: the file has rows with errors and the mode is all-or-nothing.'], rows }
    }
    const inserted: unknown[] = []
    for (let i = 0; i < rows.length; i++) {
      if (rows[i].errors.length) continue
      await client.query('SAVEPOINT import_row')
      try {
        await type.insert(client, results[i].value, ctx)
        await client.query('RELEASE SAVEPOINT import_row')
        rows[i].imported = true
        inserted.push(results[i].value)
      } catch (error) {
        await client.query('ROLLBACK TO SAVEPOINT import_row')
        const message = (error as { code?: string }).code === '23505' ? 'Duplicate: this record already exists.' : (error as Error).message
        rows[i].errors.push(`Not imported: ${message}`)
        if (mode === 'all-or-nothing') {
          await client.query('ROLLBACK')
          return { imported: 0, failed: 1, warnings: [`Row ${rows[i].row} failed (${message}); everything was rolled back.`], rows: rows.map((r) => ({ ...r, imported: false })) }
        }
      }
    }
    const warnings = type.after ? await type.after(client, inserted, ctx) : []
    await client.query('COMMIT')
    return { imported: inserted.length, failed: rows.filter((r) => r.errors.length).length, warnings, rows }
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {})
    throw error
  } finally {
    client.release()
  }
}

/** Template: a "Data" sheet with headers (required marked *) and one example row, plus an "Instructions" sheet. */
export function templateBook(type: ImportType): Buffer {
  const book = XLSX.utils.book_new()
  const data = XLSX.utils.aoa_to_sheet([type.columns.map((c) => c.label + (c.required ? ' *' : '')), type.columns.map((c) => c.example ?? '')])
  data['!cols'] = type.columns.map((c) => ({ wch: Math.max(14, c.label.length + 4) }))
  // Text format for every column so long numbers (accounts, Aadhaar, mobile) keep all digits.
  const range = XLSX.utils.decode_range(data['!ref'] as string)
  for (let col = range.s.c; col <= range.e.c; col++) for (let row = 1; row <= 500; row++) {
    const ref = XLSX.utils.encode_cell({ r: row, c: col })
    if (!data[ref]) data[ref] = { t: 's', v: '', z: '@' }
    else data[ref].z = '@'
  }
  data['!ref'] = XLSX.utils.encode_range({ s: range.s, e: { r: 500, c: range.e.c } })
  XLSX.utils.book_append_sheet(book, data, 'Data')
  const help = XLSX.utils.aoa_to_sheet([
    [`${type.label} import`], [type.description], ['Fill the "Data" sheet from row 2. Delete the example row. Columns marked * are required.'], [],
    ['Column', 'Required', 'Format / allowed values'],
    ...type.columns.map((c) => [c.label, c.required ? 'Yes' : 'No', [c.type === 'date' ? 'Date: YYYY-MM-DD or DD/MM/YYYY' : '', c.help ?? ''].filter(Boolean).join(' · ')]),
  ])
  help['!cols'] = [{ wch: 30 }, { wch: 10 }, { wch: 90 }]
  XLSX.utils.book_append_sheet(book, help, 'Instructions')
  return XLSX.write(book, { type: 'buffer', bookType: 'xlsx' }) as Buffer
}

/** Error file: every row with problems, its values (sensitive ones hidden) and the reasons. */
export function errorBook(type: ImportType, rows: StoredRow[]): Buffer {
  const bad = rows.filter((r) => r.errors.length)
  const sheet = XLSX.utils.aoa_to_sheet([
    ['Excel row', 'Errors', ...type.columns.map((c) => c.label)],
    ...bad.map((r) => { const v = maskRow(r.values); return [r.row, r.errors.join(' | '), ...type.columns.map((c) => v[c.key] ?? '')] }),
  ])
  sheet['!cols'] = [{ wch: 10 }, { wch: 70 }, ...type.columns.map(() => ({ wch: 18 }))]
  const book = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(book, sheet, 'Errors')
  return XLSX.write(book, { type: 'buffer', bookType: 'xlsx' }) as Buffer
}
