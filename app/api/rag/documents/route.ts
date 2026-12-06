import { embedMany } from 'ai'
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
const MODEL = 'openai/text-embedding-3-small'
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
    try {
      const result = await parser.getText()
      return result.text
    } finally {
      await parser.destroy()
    }
  }
  if (name.endsWith('.docx')) {
    const result = await mammoth.extractRawText({ buffer })
    return result.value
  }
  if (/\.(txt|md|csv)$/.test(name)) return buffer.toString('utf8')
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
    .where(and(eq(ragDocumentChunks.userId, userId), isNotNull(ragDocumentChunks.embedding)))
  return NextResponse.json({ documents: result, chunk_count: counts?.chunk_count ?? 0 })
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
    const extractedText = await extractText(file, buffer)
    if (!extractedText.trim()) return NextResponse.json({ error: 'No text could be extracted from this file. Scanned PDFs need OCR before indexing.' }, { status: 422 })
    const chunks = splitIntoChunks(extractedText)
    if (!chunks.length) return NextResponse.json({ error: 'No searchable text was found.' }, { status: 422 })
    const { embeddings } = await embedMany({ model: MODEL, values: chunks })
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
          processingStatus: 'indexed',
        })
        .returning({ id: ragDocuments.id, title: ragDocuments.title })
      await tx.insert(ragDocumentChunks).values(chunks.map((chunkText, chunkIndex) => ({
        documentId: insertedDocument.id,
        userId,
        chunkIndex,
        chunkText,
        embedding: embeddings[chunkIndex],
      })))
      return insertedDocument
    })
    return NextResponse.json({ id: document.id, title: document.title, chunk_count: chunks.length }, { status: 201 })
  } catch (error) {
    if (blobUrl) await del(blobUrl).catch(() => undefined)
    console.error('[v0] RAG ingestion failed:', error)
    const message = error instanceof Error ? error.message : 'Document indexing failed.'
    // Only the known user-facing parse error is echoed back; database, storage
    // and provider internals stay in the server log.
    if (message.startsWith('Unsupported file type')) {
      return NextResponse.json({ error: message }, { status: 422 })
    }
    const embeddingIssue = message.includes('model') || message.includes('embedding')
    return NextResponse.json({
      error: embeddingIssue
        ? 'Embedding service is temporarily unavailable. Try again shortly.'
        : 'Document indexing failed. Check the file and try again.',
    }, { status: 500 })
  }
}

// Each request runs in its own organisation context (see lib/db/tenant-context.ts).
export const GET = withTenant(handleGET)
export const POST = withTenant(handlePOST)
