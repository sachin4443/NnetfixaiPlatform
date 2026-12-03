import { createReadStream } from 'node:fs'
import { mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { createHash, randomBytes } from 'node:crypto'
import path from 'node:path'
import { Readable } from 'node:stream'

/**
 * Local-disk file store. Drop-in replacement for the subset of `@vercel/blob`
 * this app used (put / get / del), so files live on the server's own disk
 * instead of a cloud bucket.
 *
 * Files are kept under STORAGE_DIR (default: ./storage in the project root),
 * at the same pathname the app stores in the database. A small sidecar
 * `<file>.meta.json` keeps the content type and etag.
 *
 * Old Vercel Blob URLs (https://<id>.private.blob.vercel-storage.com/<path>)
 * are accepted everywhere and mapped to their pathname, so rows migrated from
 * Neon keep working once the files are copied into STORAGE_DIR
 * (see scripts/download-blob-files.mjs).
 */

export type PutBody = string | Buffer | Uint8Array | ArrayBuffer | Blob

export type PutOptions = {
  access?: 'private' | 'public'
  contentType?: string
  addRandomSuffix?: boolean
  allowOverwrite?: boolean
}

export type PutResult = {
  /** Same value as pathname; kept so callers that stored `.url` still work. */
  url: string
  pathname: string
  contentType: string
  size: number
}

export type StoredBlobInfo = {
  pathname: string
  contentType: string
  size: number
  etag: string
  uploadedAt: Date
}

export type GetResult = {
  statusCode: 200 | 304
  stream: ReadableStream<Uint8Array> | null
  blob: StoredBlobInfo
}

type Meta = { contentType: string; etag: string; size: number; uploadedAt: string }

export function storageRoot(): string {
  return path.resolve(/*turbopackIgnore: true*/ process.env.STORAGE_DIR?.trim() || path.join(process.cwd(), 'storage'))
}

/** Accepts a pathname or a legacy Vercel Blob URL and returns the normalized pathname. */
export function toPathname(urlOrPathname: string): string {
  let value = String(urlOrPathname ?? '').trim()
  if (/^https?:\/\//i.test(value)) {
    try {
      value = decodeURIComponent(new URL(value).pathname)
    } catch {
      // fall through with the raw value
    }
  }
  value = value.replace(/\\/g, '/').replace(/^\/+/, '')
  if (!value) throw new Error('A storage pathname is required.')
  return value
}

function resolveSafe(pathname: string): string {
  const root = storageRoot()
  const full = path.resolve(/*turbopackIgnore: true*/ root, pathname)
  if (full !== root && !full.startsWith(root + path.sep)) throw new Error('Invalid storage pathname.')
  if (full.endsWith('.meta.json')) throw new Error('Invalid storage pathname.')
  return full
}

function withRandomSuffix(pathname: string): string {
  const suffix = randomBytes(12).toString('base64url').replace(/[^a-zA-Z0-9]/g, '').slice(0, 21)
  const dir = path.posix.dirname(pathname)
  const base = path.posix.basename(pathname)
  const dot = base.lastIndexOf('.')
  const named = dot > 0 ? `${base.slice(0, dot)}-${suffix}${base.slice(dot)}` : `${base}-${suffix}`
  return dir === '.' ? named : `${dir}/${named}`
}

async function toBuffer(body: PutBody): Promise<Buffer> {
  if (typeof body === 'string') return Buffer.from(body, 'utf8')
  if (Buffer.isBuffer(body)) return body
  if (body instanceof Uint8Array) return Buffer.from(body.buffer, body.byteOffset, body.byteLength)
  if (body instanceof ArrayBuffer) return Buffer.from(body)
  return Buffer.from(await body.arrayBuffer())
}

async function exists(file: string): Promise<boolean> {
  try {
    await stat(/*turbopackIgnore: true*/ file)
    return true
  } catch {
    return false
  }
}

async function readMeta(file: string): Promise<Meta | null> {
  try {
    return JSON.parse(await readFile(/*turbopackIgnore: true*/ `${file}.meta.json`, 'utf8')) as Meta
  } catch {
    return null
  }
}

export async function put(pathname: string, body: PutBody, options: PutOptions = {}): Promise<PutResult> {
  const finalPathname = options.addRandomSuffix ? withRandomSuffix(toPathname(pathname)) : toPathname(pathname)
  const file = resolveSafe(finalPathname)
  if (!options.allowOverwrite && !options.addRandomSuffix && (await exists(file))) {
    throw new Error(`A file already exists at ${finalPathname}.`)
  }
  const buffer = await toBuffer(body)
  const contentType =
    options.contentType || (typeof body === 'object' && 'type' in body && (body as Blob).type) || 'application/octet-stream'
  await mkdir(/*turbopackIgnore: true*/ path.dirname(file), { recursive: true })
  await writeFile(/*turbopackIgnore: true*/ file, buffer)
  const meta: Meta = {
    contentType,
    etag: `"${createHash('sha256').update(buffer).digest('hex').slice(0, 32)}"`,
    size: buffer.length,
    uploadedAt: new Date().toISOString(),
  }
  await writeFile(/*turbopackIgnore: true*/ `${file}.meta.json`, JSON.stringify(meta))
  return { url: finalPathname, pathname: finalPathname, contentType, size: buffer.length }
}

export async function head(urlOrPathname: string): Promise<StoredBlobInfo | null> {
  const pathname = toPathname(urlOrPathname)
  const file = resolveSafe(pathname)
  let info
  try {
    info = await stat(/*turbopackIgnore: true*/ file)
  } catch {
    return null
  }
  if (!info.isFile()) return null
  const meta = await readMeta(file)
  return {
    pathname,
    contentType: meta?.contentType || 'application/octet-stream',
    size: info.size,
    etag: meta?.etag || `"${info.size.toString(16)}-${info.mtimeMs.toString(16)}"`,
    uploadedAt: meta?.uploadedAt ? new Date(meta.uploadedAt) : info.mtime,
  }
}

/** Returns null when the file does not exist (same contract as @vercel/blob `get`). */
export async function get(
  urlOrPathname: string,
  options: { access?: 'private' | 'public'; ifNoneMatch?: string } = {},
): Promise<GetResult | null> {
  const blob = await head(urlOrPathname)
  if (!blob) return null
  if (options.ifNoneMatch && options.ifNoneMatch === blob.etag) {
    return { statusCode: 304, stream: null, blob }
  }
  const nodeStream = createReadStream(/*turbopackIgnore: true*/ resolveSafe(blob.pathname))
  return { statusCode: 200, stream: Readable.toWeb(nodeStream) as ReadableStream<Uint8Array>, blob }
}

/** Reads a stored file fully into memory; null when it does not exist. */
export async function readBuffer(urlOrPathname: string): Promise<Buffer | null> {
  try {
    return await readFile(/*turbopackIgnore: true*/ resolveSafe(toPathname(urlOrPathname)))
  } catch {
    return null
  }
}

export async function readText(urlOrPathname: string): Promise<string | null> {
  const buffer = await readBuffer(urlOrPathname)
  return buffer ? buffer.toString('utf8') : null
}

/** Deletes one or more files. Missing files are ignored. */
export async function del(urlOrPathname: string | string[]): Promise<void> {
  const items = Array.isArray(urlOrPathname) ? urlOrPathname : [urlOrPathname]
  for (const item of items) {
    const file = resolveSafe(toPathname(item))
    await rm(/*turbopackIgnore: true*/ file, { force: true })
    await rm(/*turbopackIgnore: true*/ `${file}.meta.json`, { force: true })
  }
}
