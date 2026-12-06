import { embeddingsConfigured, tryEmbed } from '@/lib/rag'
import { OCR_MAX_PAGES, ocrPdfPages } from '@/lib/finance/statement-ocr'
import { put, del } from '@/lib/storage'
import mammoth from 'mammoth'
import { PDFParse } from 'pdf-parse'
import { pathToFileURL } from 'node:url'
import { NextResponse } from 'next/server'
import { apiAuthError, requireApiUser } from '@/lib/require-api-user'
import { db } from '@/lib/db/index'
import { ragDocumentChunks, ragDocuments } from '@/lib/db/schema'
import { and, desc, eq, isNotNull, sql } from 'drizzle-orm'
import { withTenant } from '@/lib/db/tenant-context'

export const runtime = 'nodejs'
const MAX_BYTES = 4 * 1024 * 1024
// process.getBuiltinModule keeps bundlers (Turbopack and webpack) from rewriting createRequire.
const { createRequire } = process.getBuiltinModule('node:module')
const rootRequire = createRequire(`${process.cwd()}/package.json`)
const pdfParseRequire = createRequire(rootRequire.resolve('pdf-parse'))
const pdfWorkerUrl = pathToFileURL(pdfParseRequire.resolve('pdfjs-dist/legacy/build/pdf.worker.mjs')).href

/** Workspace owner's id when the caller may make this request, else null. */
async function getUserId(request: Request) {
  const user = await requireApiUser(request)
  return user?.id ?? null
}

function splitIntoChunks(text: string) {
  const normalized = text.replace(/\u0000/g, '').replace(/\r/g, '').replace(/[ \t]+/g, ' ').trim()
  const chunks: string[] = []
  const size = 1200
  const overlap = 150
  let start = 0
  while (start < normalized.length) {
    let end = Math.min(start + size, normalized.length)
    if (end < normalized.length) {
      const boundary = normalized.lastIndexOf(' ', end)
      if (boundary > start + size * 0.65) end = boundary
    }
    const chunk = normalized.slice(start, end).trim()
    if (chunk) chunks.push(chunk)
    if (end >= normalized.length) break
    start = Math.max(end - overlap, start + 1)
  }
  return chunks
}

async function extractText(file: File, buffer: Buffer) {
  const name = file.name.toLowerCase()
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
        if (ocr.text.trim()) return { text: ocr.text, note: `scanned PDF read with OCR (${ocr.pagesRead} of ${pages} pages${pages > OCR_MAX_PAGES ? `, first ${OCR_MAX_PAGES} only` : ''})` }
      } catch (error) {
        console.error('RAG OCR failed:', (error as Error).message)
      } finally {
        await ocrParser.destroy()
      }
    }
    return { text, note: null as string | null }
  }
  if (name.endsWith('.docx')) {
    const result = await mammoth.extractRawText({ buffer })
    return { text: result.value, note: null }
  }
  if (/\.(txt|md|csv)$/.test(name)) return { text: buffer.toString('utf8'), note: null }
  throw new Error('Unsupported file type. Upload PDF, DOCX, TXT, Markdown or CSV.')
}

async function handleGET(request: Request) {
  const userId = await getUserId(request)
  if (!userId) return apiAuthError(request)
  const result = await db
    .select({
      id: ragDocuments.id,
      title: ragDocuments.title,
      original_filename: ragDocuments.originalFilename,
      document_type: ragDocuments.documentType,
      processing_status: ragDocuments.processingStatus,
      file_size: ragDocuments.fileSize,
      created_at: ragDocuments.createdAt,
      chunk_count: sql<number>`count(${ragDocumentChunks.id})::int`,
    })
    .from(ragDocuments)
    .leftJoin(ragDocumentChunks, and(
      eq(ragDocumentChunks.documentId, ragDocuments.id),
      eq(ragDocumentChunks.userId, ragDocuments.userId),
    ))
    .where(eq(ragDocuments.userId, userId))
    .groupBy(ragDocuments.id)
    .orderBy(desc(ragDocuments.createdAt))
    .limit(100)
  const [counts] = await db
    .select({ chunk_count: sql<number>`count(*)::int` })
    .from(ragDocumentChunks)
    .where(eq(ragDocumentChunks.userId, userId))
  const [embedded] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(ragDocumentChunks)
    .where(and(eq(ragDocumentChunks.userId, userId), isNotNull(ragDocumentChunks.embedding)))
  return NextResponse.json({ documents: result, chunk_count: counts?.chunk_count ?? 0, embedded_count: embedded?.n ?? 0, vector_search: embeddingsConfigured() })
}

async function handlePOST(request: Request) {
  const userId = await getUserId(request)
  if (!userId) return apiAuthError(request)
  const formData = await request.formData()
  const file = formData.get('file')
  if (!(file instanceof File)) return NextResponse.json({ error: 'Select a document to upload.' }, { status: 400 })
  if (!file.size || file.size > MAX_BYTES) return NextResponse.json({ error: 'Files must be between 1 byte and 4 MB.' }, { status: 413 })
  const safeName = file.name.replace(/[\\/]/g, '_').slice(0, 200) || 'document'
  const buffer = Buffer.from(await file.arrayBuffer())
  let blobUrl: string | undefined
  try {
    const { text: extractedText, note } = await extractText(file, buffer)
    if (!extractedText.trim()) return NextResponse.json({ error: 'No text could be read from this file, even with OCR (the scan may be unclear or password-protected).' }, { status: 422 })
    const chunks = splitIntoChunks(extractedText)
    if (!chunks.length) return NextResponse.json({ error: 'No searchable text was found.' }, { status: 422 })
    // Without an embedding service the passages are still found by keyword search.
    const embeddings = await tryEmbed(chunks)
    const blob = await put(`rag/${userId}/${crypto.randomUUID()}/${safeName}`, file, { access: 'private', contentType: file.type || 'application/octet-stream', addRandomSuffix: true })
    blobUrl = blob.url
    const title = String(formData.get('title') || safeName).trim().slice(0, 180) || safeName
    const document = await db.transaction(async (tx) => {
      const [insertedDocument] = await tx
        .insert(ragDocuments)
        .values({
          userId,
          title,
          originalFilename: safeName,
          mimeType: file.type || 'application/octet-stream',
          fileSize: file.size,
          blobPathname: blob.pathname,
          extractedText,
          documentType: safeName.split('.').pop()?.toLowerCase() || 'other',
          processingStatus: embeddings ? 'indexed' : 'indexed (keyword search)',
          metadata: note ? { note } : {},
        })
        .returning({ id: ragDocuments.id, title: ragDocuments.title })
      await tx.insert(ragDocumentChunks).values(chunks.map((chunkText, chunkIndex) => ({
        documentId: insertedDocument.id,
        userId,
        chunkIndex,
        chunkText,
        embedding: embeddings?.[chunkIndex] ?? null,
      })))
      return insertedDocument
    })
    return NextResponse.json({ id: document.id, title: document.title, chunk_count: chunks.length, search: embeddings ? 'meaning' : 'keyword', note }, { status: 201 })
  } catch (error) {
    if (blobUrl) await del(blobUrl).catch(() => undefined)
    console.error('RAG ingestion failed:', (error as Error).message)
    const message = error instanceof Error ? error.message : 'Document indexing failed.'
    // Only the known user-facing parse error is echoed back; database, storage
    // and provider internals stay in the server log.
    if (message.startsWith('Unsupported file type')) {
      return NextResponse.json({ error: message }, { status: 422 })
    }
    return NextResponse.json({ error: 'Document indexing failed. Check the file and try again.' }, { status: 500 })
  }
}

/** Remove a document, its passages and the stored file. */
async function handleDELETE(request: Request) {
  const userId = await getUserId(request)
  if (!userId) return apiAuthError(request)
  const id = new URL(request.url).searchParams.get('id') ?? ''
  if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: 'Document not found.' }, { status: 404 })
  const removed = await db.transaction(async (tx) => {
    const [document] = await tx.delete(ragDocuments).where(and(eq(ragDocuments.id, id), eq(ragDocuments.userId, userId))).returning({ blobPathname: ragDocuments.blobPathname })
    if (!document) return null
    await tx.delete(ragDocumentChunks).where(and(eq(ragDocumentChunks.documentId, id), eq(ragDocumentChunks.userId, userId)))
    return document
  })
  if (!removed) return NextResponse.json({ error: 'Document not found.' }, { status: 404 })
  await del(removed.blobPathname).catch(() => undefined)
  return NextResponse.json({ deleted: true })
}

// Each request runs in its own organisation context (see lib/db/tenant-context.ts).
export const DELETE = withTenant(handleDELETE)
export const GET = withTenant(handleGET)
export const POST = withTenant(handlePOST)
