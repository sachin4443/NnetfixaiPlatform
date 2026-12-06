'use client'

/** Excel / PDF export of what a table shows (exactly the filtered rows). */
export async function exportRows(kind: 'xlsx' | 'pdf', fileName: string, title: string, columns: Array<[key: string, label: string]>, rows: Array<Record<string, unknown>>) {
  const matrix = rows.map((row) => columns.map(([key]) => {
    const value = row[key]
    return value === null || value === undefined ? '' : typeof value === 'object' ? JSON.stringify(value) : String(value)
  }))
  if (kind === 'xlsx') {
    const XLSX = await import('xlsx')
    const sheet = XLSX.utils.aoa_to_sheet([columns.map(([, label]) => label), ...matrix])
    const book = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(book, sheet, title.slice(0, 31))
    XLSX.writeFile(book, `${fileName}.xlsx`)
    return
  }
  const { jsPDF } = await import('jspdf')
  const autoTable = (await import('jspdf-autotable')).default
  const doc = new jsPDF({ orientation: 'landscape' })
  doc.setFontSize(13)
  doc.text(title, 14, 14)
  doc.setFontSize(8)
  doc.text(`Generated ${new Date().toLocaleString('en-IN')} · ${rows.length} rows`, 14, 20)
  autoTable(doc, { head: [columns.map(([, label]) => label)], body: matrix, startY: 24, styles: { fontSize: 7 } })
  doc.save(`${fileName}.pdf`)
}
