// Rebuilds the bundled official texts in data/gst-law/ from the publishers' URLs.
//   node --experimental-strip-types scripts/gst/build-law-snapshots.mts [--cache <dir>]
// --cache: read already-downloaded files (named as the last part of each URL) instead of fetching.
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { gzipSync } from 'node:zlib'
import { OFFICIAL_TEXTS } from '../../lib/gst-intelligence/law-catalogue.ts'
import { cleanPdfLegalText, htmlToLegalText, splitActSections } from '../../lib/gst-intelligence/law-parse.ts'

const cacheIndex = process.argv.indexOf('--cache')
const cache = cacheIndex > 0 ? process.argv[cacheIndex + 1] : null
const out = join(import.meta.dirname, '../../data/gst-law')
const manifestPath = join(out, 'manifest.json')
const manifest: Record<string, unknown> = existsSync(manifestPath) ? JSON.parse(readFileSync(manifestPath, 'utf8')) : {}

async function bytesOf(url: string): Promise<Buffer> {
  const name = decodeURIComponent(url.split('/').pop()!)
  if (cache && existsSync(join(cache, name))) return readFileSync(join(cache, name))
  const response = await fetch(url, { headers: { 'user-agent': 'NetfixAI-LegalLibrary/1.0 (+official text snapshot)' }, signal: AbortSignal.timeout(120_000) })
  if (!response.ok) throw new Error(`HTTP ${response.status}`)
  return Buffer.from(await response.arrayBuffer())
}

for (const entry of OFFICIAL_TEXTS.filter((item) => item.bundled)) {
  let done = false
  for (const source of entry.sources) {
    try {
      const raw = await bytesOf(source.url)
      let text: string
      if (source.format === 'pdf') {
        if (raw.subarray(0, 5).toString('latin1') !== '%PDF-') throw new Error('not a PDF')
        const { PDFParse } = await import('pdf-parse')
        const parsed = await new PDFParse({ data: raw }).getText()
        text = cleanPdfLegalText(parsed.text)
      } else {
        text = htmlToLegalText(raw.toString('utf8'))
      }
      const sections = splitActSections(text)
      if (sections.length < 5) throw new Error(`only ${sections.length} sections parsed`)
      writeFileSync(join(out, entry.bundled!), gzipSync(Buffer.from(text, 'utf8'), { level: 9 }))
      manifest[entry.key] = {
        file: entry.bundled, url: source.url, publisher: source.publisher,
        sourceSha256: createHash('sha256').update(raw).digest('hex'), sourceBytes: raw.length,
        textSha256: createHash('sha256').update(text).digest('hex'), sections: sections.length, builtAt: new Date().toISOString().slice(0, 10),
      }
      console.log(`OK    ${entry.key}: ${sections.length} sections from ${source.url}`)
      done = true
      break
    } catch (error) {
      console.log(`SKIP  ${entry.key}: ${source.url} — ${(error as Error).message}`)
    }
  }
  if (!done) console.log(`FAIL  ${entry.key}: no source could be read`)
}
writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`)
