import 'server-only'
import { pathToFileURL } from 'node:url'
import { PDFParse } from 'pdf-parse'
import { mask } from '@/lib/finance-engine'
import { parseStatementText, type ParsedStatement } from './statement-parser'
import { OCR_MAX_PAGES, ocrPdfPages } from './statement-ocr'

// process.getBuiltinModule keeps bundlers from rewriting createRequire.
const { createRequire } = process.getBuiltinModule('node:module')
const rootRequire = createRequire(`${process.cwd()}/package.json`)
let workerSet = false

export type PdfStatement = ParsedStatement & {
  pages: number
  /** No text layer: a scanned (image) PDF, read with OCR. */
  scanned: boolean
  /** Lines were read with OCR (average Tesseract confidence 0-100), else null. */
  ocrConfidence: number | null
  text: string
}

/** Text of every page of a PDF (password-protected or broken files throw). */
function setWorker() {
  if (!workerSet) {
    PDFParse.setWorker(pathToFileURL(createRequire(rootRequire.resolve('pdf-parse')).resolve('pdfjs-dist/legacy/build/pdf.worker.mjs')).href)
    workerSet = true
  }
}

export async function pdfText(data: Uint8Array): Promise<{ text: string; pages: number }> {
  setWorker()
  const parser = new PDFParse({ data })
  try {
    const result = await parser.getText()
    return { text: result.text ?? '', pages: result.total ?? result.pages?.length ?? 0 }
  } finally {
    await parser.destroy()
  }
}

/**
 * Bank lines of a PDF e-statement, read inside the portal. A scanned PDF (no
 * text layer) is read with OCR (Tesseract); its lines get `scanned` and an
 * OCR confidence and must be checked against the paper.
 * Narrations are masked (PAN, long account numbers) like every finance import.
 */
export async function readPdfStatement(data: Uint8Array): Promise<PdfStatement> {
  // pdf.js detaches the buffer it is given: OCR needs its own copy, made first.
  const copy = new Uint8Array(data)
  const { text: layer, pages } = await pdfText(data)
  const letters = layer.replace(/--\s*\d+\s*of\s*\d+\s*--/g, '').replace(/\s/g, '').length
  const scanned = letters < Math.max(40, pages * 25)
  let text = layer
  let ocrConfidence: number | null = null
  const extra: string[] = []
  if (scanned) {
    setWorker()
    const parser = new PDFParse({ data: copy })
    try {
      const ocr = await ocrPdfPages(parser, pages)
      text = cleanOcrNumbers(ocr.text)
      ocrConfidence = ocr.confidence
      extra.push(`Scanned PDF: lines were read with OCR (${ocr.pagesRead} page${ocr.pagesRead === 1 ? '' : 's'}, confidence ${ocr.confidence}%). Check them against the paper statement before approving matches.`)
      if (pages > OCR_MAX_PAGES) extra.push(`Only the first ${OCR_MAX_PAGES} of ${pages} pages were read. Upload the rest as a separate file.`)
    } catch (error) {
      console.error('statement OCR failed', (error as Error).message)
      text = ''
    } finally {
      await parser.destroy()
    }
  }
  const parsed = text.trim()
    ? parseStatementText(text)
    : { rows: [], openingBalance: null, closingBalance: null, balanceChecked: 0, warnings: [] }
  return {
    ...parsed,
    warnings: [...extra, ...parsed.warnings],
    rows: parsed.rows.map((row) => ({ ...row, narration: mask(row.narration) })),
    pages,
    scanned,
    ocrConfidence,
    text: mask(text.slice(0, 12000)),
  }
}

/**
 * Usual OCR slips in amounts: a grouping comma read as a dot ("3.68,000.00"),
 * a space after a comma ("1, 18,000.00") and the letter O inside a number.
 */
export function cleanOcrNumbers(text: string) {
  let out = text
  for (let i = 0; i < 3; i += 1) out = out.replace(/(\d)\.(\d{2,3}),(?=\d)/g, '$1,$2,')
  return out
    .replace(/(\d),\s+(\d{2,3}[,.])/g, '$1,$2')
    .replace(/(?<=\d[\d,]*)[oO](?=[\d,]*\.\d{2}\b)/g, '0')
}

export const SCANNED_PDF_MESSAGE =
  'No bank lines could be read from this PDF, even with OCR (the scan may be unclear, rotated or password-protected). Download the statement from net banking as PDF, Excel or CSV and upload that instead.'
