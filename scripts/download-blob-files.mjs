/**
 * ONE-TIME helper: copies every file from your old Vercel Blob store into
 * local storage (STORAGE_DIR, default ./storage), keeping the same pathnames
 * that the database rows already point to.
 *
 *   BLOB_READ_WRITE_TOKEN=vercel_blob_rw_xxx node scripts/download-blob-files.mjs
 *
 * Needs internet access and the old token only while it runs; the app itself
 * never talks to Vercel Blob any more. Already-downloaded files are skipped,
 * so it can be re-run safely.
 */
import { existsSync } from 'node:fs'
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { loadEnv } from './_env.mjs'

loadEnv()
const token = process.env.BLOB_READ_WRITE_TOKEN
if (!token) {
  console.error('Set BLOB_READ_WRITE_TOKEN (from Vercel → Storage → Blob → .env.local) to run this one-time copy.')
  process.exit(1)
}
const root = path.resolve(process.env.STORAGE_DIR?.trim() || path.join(process.cwd(), 'storage'))
const api = 'https://vercel.com/api/blob'
const headers = { authorization: `Bearer ${token}`, 'x-api-version': '13' }

let cursor
let downloaded = 0
let skipped = 0
let failed = 0
do {
  const params = new URLSearchParams({ limit: '1000' })
  if (cursor) params.set('cursor', cursor)
  const response = await fetch(`${api}/?${params}`, { headers })
  if (!response.ok) {
    console.error(`Listing the blob store failed: HTTP ${response.status} ${await response.text()}`)
    process.exit(1)
  }
  const page = await response.json()
  for (const blob of page.blobs ?? []) {
    const target = path.resolve(root, blob.pathname)
    if (!target.startsWith(root + path.sep)) continue
    if (existsSync(target)) {
      skipped += 1
      continue
    }
    try {
      const file = await fetch(blob.url, { headers: { authorization: `Bearer ${token}` } })
      if (!file.ok) throw new Error(`HTTP ${file.status}`)
      const buffer = Buffer.from(await file.arrayBuffer())
      await mkdir(path.dirname(target), { recursive: true })
      await writeFile(target, buffer)
      await writeFile(
        `${target}.meta.json`,
        JSON.stringify({
          contentType: file.headers.get('content-type') || 'application/octet-stream',
          etag: file.headers.get('etag') || `"${blob.size}"`,
          size: buffer.length,
          uploadedAt: blob.uploadedAt,
        }),
      )
      downloaded += 1
      console.log(`✓ ${blob.pathname}`)
    } catch (error) {
      failed += 1
      console.error(`✗ ${blob.pathname}: ${error.message}`)
    }
  }
  cursor = page.hasMore ? page.cursor : undefined
} while (cursor)

console.log(`\nDone. downloaded=${downloaded} skipped=${skipped} failed=${failed} → ${root}`)
