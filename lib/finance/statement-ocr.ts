import 'server-only'

/**
 * OCR for scanned (image-only) bank statement PDFs, inside the portal:
 * each page is drawn as an image (pdf.js + @napi-rs/canvas) and read with
 * Tesseract (tesseract.js, English language data shipped with the app, so no
 * download from the internet is needed on the server).
 */

// process.getBuiltinModule keeps bundlers from rewriting createRequire.
const { createRequire } = process.getBuiltinModule('node:module')
const rootRequire = createRequire(`${process.cwd()}/package.json`)

/** Most pages read from one scanned PDF (OCR takes a few seconds a page). */
export const OCR_MAX_PAGES = 40
const PAGE_WIDTH = 2400

type Screenshot = { data?: Uint8Array; pageNumber: number }
type Parser = { getScreenshot(params: Record<string, unknown>): Promise<{ pages: Screenshot[] }> }

export type OcrResult = { text: string; pagesRead: number; confidence: number }

/** Text of the first OCR_MAX_PAGES pages of a scanned PDF. */
export async function ocrPdfPages(parser: Parser, pages: number): Promise<OcrResult> {
  const count = Math.min(pages || OCR_MAX_PAGES, OCR_MAX_PAGES)
  const shots = await parser.getScreenshot({ first: count, desiredWidth: PAGE_WIDTH, imageBuffer: true, imageDataUrl: false })
  const tesseract = rootRequire('tesseract.js') as typeof import('tesseract.js')
  const eng = rootRequire('@tesseract.js-data/eng') as { langPath: string; gzip: boolean }
  const worker = await tesseract.createWorker('eng', tesseract.OEM.LSTM_ONLY, {
    langPath: eng.langPath,
    gzip: eng.gzip,
    cacheMethod: 'none',
    logger: () => undefined,
    errorHandler: () => undefined,
  })
  try {
    // Statement tables: keep the words of a row on one line.
    await worker.setParameters({ tessedit_pageseg_mode: tesseract.PSM.SINGLE_BLOCK, preserve_interword_spaces: '1' })
    const texts: string[] = []
    let confidence = 0
    let read = 0
    for (const shot of shots.pages.slice(0, count)) {
      if (!shot.data?.length) continue
      const { data } = await worker.recognize(Buffer.from(shot.data))
      texts.push(data.text ?? '')
      confidence += data.confidence ?? 0
      read += 1
    }
    return { text: texts.join('\n'), pagesRead: read, confidence: read ? Math.round(confidence / read) : 0 }
  } finally {
    await worker.terminate()
  }
}
