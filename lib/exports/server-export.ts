import * as XLSX from 'xlsx'
import { jsPDF } from 'jspdf'
import autoTable from 'jspdf-autotable'

export type Column = [key: string, label: string]

function cell(value: unknown): string | number {
  if (value === null || value === undefined) return ''
  if (typeof value === 'number') return value
  if (value instanceof Date) return value.toISOString().slice(0, 10)
  return typeof value === 'object' ? JSON.stringify(value) : String(value)
}

/** Builds an .xlsx or .pdf download on the server (so rights and masking are applied before the file exists). */
export function exportResponse(format: string, fileName: string, title: string, columns: Column[], rows: Array<Record<string, unknown>>): Response {
  const matrix = rows.map((row) => columns.map(([key]) => cell(row[key])))
  if (format === 'pdf') {
    const doc = new jsPDF({ orientation: 'landscape' })
    doc.setFontSize(13)
    doc.text(title, 14, 14)
    doc.setFontSize(8)
    doc.text(`Generated ${new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })} · ${rows.length} rows`, 14, 20)
    autoTable(doc, { head: [columns.map(([, label]) => label)], body: matrix.map((r) => r.map(String)), startY: 24, styles: { fontSize: 7 } })
    return new Response(Buffer.from(doc.output('arraybuffer')), { headers: { 'Content-Type': 'application/pdf', 'Content-Disposition': `attachment; filename="${fileName}.pdf"`, 'Cache-Control': 'no-store' } })
  }
  const sheet = XLSX.utils.aoa_to_sheet([columns.map(([, label]) => label), ...matrix])
  const book = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(book, sheet, title.slice(0, 31))
  const buffer = XLSX.write(book, { type: 'buffer', bookType: 'xlsx' }) as Buffer
  return new Response(new Uint8Array(buffer), { headers: { 'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'Content-Disposition': `attachment; filename="${fileName}.xlsx"`, 'Cache-Control': 'no-store' } })
}
