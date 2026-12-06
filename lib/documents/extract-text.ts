import 'server-only'
import mammoth from 'mammoth'
import { PDFParse } from 'pdf-parse'
import { pathToFileURL } from 'node:url'
import { OCR_MAX_PAGES, ocrPdfPages } from '@/lib/finance/statement-ocr'

// process.getBuiltinModule keeps bundlers (Turbopack and webpack) from rewriting createRequire.
const { createRequire } = process.getBuiltinModule('node:module')
const rootRequire = createRequire(`${process.cwd()}/package.json`)
const pdfParseRequire = createRequire(rootRequire.resolve('pdf-parse'))
const pdfWorkerUrl = pathToFileURL(pdfParseRequire.resolve('pdfjs-dist/legacy/build/pdf.worker.mjs')).href

export type ExtractedText = { text: string; note: string | null; ocr: boolean; ocrConfidence: number | null }

/**
 * Text of an uploaded document: the PDF text layer, OCR for a scanned PDF
 * (inside the portal, no outside service), Word (.docx), or plain text.
 */
export async function extractDocumentText(fileName: string, buffer: Buffer): Promise<ExtractedText> {
  const name = fileName.toLowerCase()
  if (name.endsWith('.pdf')) {
    PDFParse.setWorker(pdfWorkerUrl)
    const parser = new PDFParse({ data: new Uint8Array(buffer) })
    let text = ''
    let pages = 0
    try {
      const result = await parser.getText()
      text = (result.text ?? '').replace(/--\s*\d+\s*of\s*\d+\s*--/g, '')
      pages = result.total ?? 0
    } finally {
      await parser.destroy()
    }
    // Scanned PDF (no text layer): read the pages with OCR inside the portal.
    if (text.replace(/\s/g, '').length < Math.max(40, pages * 25)) {
      const ocrParser = new PDFParse({ data: new Uint8Array(buffer) })
      try {
        const ocr = await ocrPdfPages(ocrParser, pages)
        if (ocr.text.trim()) {
          return {
            text: ocr.text,
            note: `scanned PDF read with OCR (${ocr.pagesRead} of ${pages} pages${pages > OCR_MAX_PAGES ? `, first ${OCR_MAX_PAGES} only` : ''})`,
            ocr: true,
            ocrConfidence: ocr.confidence,
          }
        }
      } catch (error) {
        console.error('OCR failed:', (error as Error).message)
      } finally {
        await ocrParser.destroy()
      }
    }
    return { text, note: null, ocr: false, ocrConfidence: null }
  }
  if (name.endsWith('.docx')) {
    const result = await mammoth.extractRawText({ buffer })
    return { text: result.value, note: null, ocr: false, ocrConfidence: null }
  }
  if (/\.(txt|md|csv|html?)$/.test(name)) {
    const raw = buffer.toString('utf8')
    const text = /\.html?$/.test(name) ? raw.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&') : raw
    return { text, note: null, ocr: false, ocrConfidence: null }
  }
  throw new Error('Unsupported file type. Upload PDF, DOCX, TXT, HTML, Markdown or CSV.')
}
