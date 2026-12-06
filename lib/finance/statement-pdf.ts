import 'server-only'
import { pathToFileURL } from 'node:url'
import { PDFParse } from 'pdf-parse'
import { mask } from '@/lib/finance-engine'
import { parseStatementText, type ParsedStatement } from './statement-parser'

// process.getBuiltinModule keeps bundlers from rewriting createRequire.
const { createRequire } = process.getBuiltinModule('node:module')
const rootRequire = createRequire(`${process.cwd()}/package.json`)
let workerSet = false

export type PdfStatement = ParsedStatement & {
  pages: number
  /** No text layer: a scanned (image) PDF that needs OCR. */
  scanned: boolean
  text: string
}

/** Text of every page of a PDF (password-protected or broken files throw). */
export async function pdfText(data: Uint8Array): Promise<{ text: string; pages: number }> {
  if (!workerSet) {
    PDFParse.setWorker(pathToFileURL(createRequire(rootRequire.resolve('pdf-parse')).resolve('pdfjs-dist/legacy/build/pdf.worker.mjs')).href)
    workerSet = true
  }
  const parser = new PDFParse({ data })
  try {
    const result = await parser.getText()
    return { text: result.text ?? '', pages: result.total ?? result.pages?.length ?? 0 }
  } finally {
    await parser.destroy()
  }
}

/**
 * Bank lines of a PDF e-statement, read inside the portal. A scanned PDF has
 * (almost) no text: `scanned` is then true and no lines are returned.
 * Narrations are masked (PAN, long account numbers) like every finance import.
 */
export async function readPdfStatement(data: Uint8Array): Promise<PdfStatement> {
  const { text, pages } = await pdfText(data)
  const letters = text.replace(/--\s*\d+\s*of\s*\d+\s*--/g, '').replace(/\s/g, '').length
  const scanned = letters < Math.max(40, pages * 25)
  const parsed = scanned
    ? { rows: [], openingBalance: null, closingBalance: null, balanceChecked: 0, warnings: [] }
    : parseStatementText(text)
  return {
    ...parsed,
    rows: parsed.rows.map((row) => ({ ...row, narration: mask(row.narration) })),
    pages,
    scanned,
    text: mask(text.slice(0, 12000)),
  }
}

export const SCANNED_PDF_MESSAGE =
  'This PDF is a scanned image: it has no text the portal can read. Download the statement from net banking as PDF (not a scan), Excel or CSV and upload that instead.'
