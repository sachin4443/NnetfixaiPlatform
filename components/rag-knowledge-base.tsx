'use client'

import { Can } from '@/components/permissions-provider'
import { useRef, useState } from 'react'
import useSWR from 'swr'
import { Database, FileText, LoaderCircle, Search, UploadCloud } from 'lucide-react'

type RagDocument = {
  id: string
  title: string
  original_filename: string
  document_type: string
  processing_status: string
  file_size: number
  created_at: string
  chunk_count: number
}

type RagResult = {
  document_id: string
  title: string
  original_filename: string
  chunk_index: number
  section_title: string | null
  chunk_text: string
  similarity: number
}

async function parseApiResponse<T>(response: Response): Promise<T> {
  const body = await response.text()
  let payload: unknown
  try {
    payload = body ? JSON.parse(body) : null
  } catch {
    throw new Error(response.ok ? 'The server returned an invalid response.' : `Request failed (HTTP ${response.status}). Please try again.`)
  }
  if (!response.ok) {
    const message = payload && typeof payload === 'object' && 'error' in payload && typeof payload.error === 'string'
      ? payload.error
      : `Request failed (HTTP ${response.status}). Please try again.`
    throw new Error(message)
  }
  if (payload === null) throw new Error('The server returned an empty response.')
  return payload as T
}

type Listing = { documents: RagDocument[]; chunk_count: number; embedded_count?: number; vector_search?: boolean }

const fetcher = async (url: string) => {
  const response = await fetch(url)
  return parseApiResponse<Listing>(response)
}

function formatBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

export function RagKnowledgeBase() {
  const { data, error, isLoading, mutate } = useSWR<Listing>('/api/rag/documents', fetcher)
  const formRef = useRef<HTMLFormElement>(null)
  const [file, setFile] = useState<File | null>(null)
  const [title, setTitle] = useState('')
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<RagResult[]>([])
  const [busy, setBusy] = useState<'upload' | 'search' | null>(null)
  const [message, setMessage] = useState('')
  const [mode, setMode] = useState<'meaning' | 'keyword' | null>(null)

  async function deleteDocument(document: RagDocument) {
    if (!window.confirm(`Delete “${document.title}” and its ${document.chunk_count} passages from the knowledge base?`)) return
    const response = await fetch(`/api/rag/documents?id=${document.id}`, { method: 'DELETE' })
    try {
      await parseApiResponse<{ deleted: boolean }>(response)
      setResults((current) => current.filter((result) => result.document_id !== document.id))
      await mutate()
      setMessage(`Deleted “${document.title}”.`)
    } catch (cause) {
      setMessage(cause instanceof Error ? cause.message : 'Delete failed. Please try again.')
    }
  }

  async function uploadDocument(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!file) return
    setBusy('upload')
    setMessage('')
    try {
      const form = new FormData()
      form.set('file', file)
      form.set('title', title.trim() || file.name)
      const response = await fetch('/api/rag/documents', { method: 'POST', body: form })
      const payload = await parseApiResponse<{ title: string; chunk_count: number; search?: string; note?: string | null }>(response)
      setFile(null)
      setTitle('')
      formRef.current?.reset()
      await mutate()
      setMessage(`Indexed “${payload.title}” into ${payload.chunk_count} searchable sections${payload.note ? ` (${payload.note})` : ''}.${payload.search === 'keyword' ? ' Found by keyword search (no AI embedding service is set up).' : ''}`)
    } catch (cause) {
      setMessage(cause instanceof Error ? cause.message : 'Upload failed. Please try again.')
    } finally {
      setBusy(null)
    }
  }

  async function searchDocuments(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!query.trim()) return
    setBusy('search')
    setMessage('')
    try {
      const response = await fetch('/api/rag/search', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query: query.trim(), top_k: 8 }),
      })
      const payload = await parseApiResponse<{ results: RagResult[]; mode?: 'meaning' | 'keyword' }>(response)
      setResults(payload.results)
      setMode(payload.mode ?? null)
      if (!payload.results.length) setMessage('No matching passages yet. Upload and index source documents first.')
    } catch (cause) {
      setMessage(cause instanceof Error ? cause.message : 'Search failed. Please try again.')
    } finally {
      setBusy(null)
    }
  }

  return (
    <div className="mx-auto flex max-w-[1500px] flex-col gap-6 px-4 py-7 sm:px-7 lg:px-9">
      <header className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <div className="mb-2 flex items-center gap-2 text-[10px] font-bold uppercase tracking-[0.18em] text-primary"><Database className="size-3.5" />Document intelligence · {data?.vector_search ? 'meaning + keyword search' : 'keyword search'}</div>
          <h1 className="text-balance text-[28px] font-semibold tracking-[-0.04em] text-[#102d4b] sm:text-[32px]">RAG knowledge base<span className="text-cyan-500">.</span></h1>
          <p className="mt-1 max-w-2xl text-[13px] leading-6 text-slate-500">Store source documents, build searchable vector indexes, and retrieve grounded passages from your private workspace.</p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white px-4 py-3 text-xs text-slate-600"><span className="font-semibold text-[#102d4b]">{data?.vector_search ? 'Meaning search (AI) + keyword' : 'Keyword search'}</span><span className="mx-2 text-slate-300">·</span>{data?.chunk_count ?? 0} indexed passages</div>
      </header>

      <div className="grid gap-5 xl:grid-cols-[0.85fr_1.15fr]">
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
          <div className="mb-5 flex items-start gap-3"><div className="flex size-10 items-center justify-center rounded-xl bg-cyan-50 text-primary"><UploadCloud className="size-5" /></div><div><h2 className="text-sm font-bold text-[#102d4b]">Add source document</h2><p className="mt-1 text-xs leading-5 text-slate-500">Files are stored privately and indexed to your account.</p></div></div>
          <form ref={formRef} onSubmit={uploadDocument} className="flex flex-col gap-4">
            <label className="flex flex-col gap-1.5 text-xs font-semibold text-[#173a5b]">Document title<input value={title} onChange={(event) => setTitle(event.target.value)} maxLength={180} placeholder="e.g. FY25 assessment order" className="h-10 rounded-lg border border-slate-200 bg-slate-50 px-3 text-sm font-normal outline-none focus:border-cyan-500 focus:ring-4 focus:ring-cyan-500/10" /></label>
            <label className="flex min-h-32 cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-slate-300 bg-slate-50 px-4 py-6 text-center transition hover:border-cyan-400 hover:bg-cyan-50/40"><FileText className="size-6 text-slate-400" /><span className="text-xs font-semibold text-[#173a5b]">{file?.name ?? 'Choose a file to upload'}</span><span className="text-[11px] text-slate-400">PDF, DOCX, TXT, Markdown or CSV · up to 4 MB</span><input aria-label="Source document file" className="sr-only" type="file" accept=".pdf,.docx,.txt,.md,.csv,application/pdf,text/plain,text/markdown,text/csv,application/vnd.openxmlformats-officedocument.wordprocessingml.document" onChange={(event) => setFile(event.target.files?.[0] ?? null)} /></label>
            <button type="submit" disabled={!file || busy !== null} className="inline-flex h-10 items-center justify-center gap-2 rounded-lg bg-primary px-4 text-xs font-semibold text-primary-foreground transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50">{busy === 'upload' ? <LoaderCircle className="size-4 animate-spin" /> : <UploadCloud className="size-4" />}Upload and index</button>
          </form>
          <p className="mt-4 text-[11px] leading-5 text-slate-400">Text is split into overlapping passages and embedded with AI Gateway. Documents and passages are isolated by signed-in user.</p>
        </section>

        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
          <div className="mb-5"><h2 className="text-sm font-bold text-[#102d4b]">Search across documents</h2><p className="mt-1 text-xs leading-5 text-slate-500">Ask a question or search for a concept to find semantically related passages.</p></div>
          <form onSubmit={searchDocuments} className="flex gap-2"><label className="relative min-w-0 flex-1"><span className="sr-only">Search documents</span><Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder={data?.vector_search ? 'Search documents by meaning…' : 'Search documents by words…'} className="h-11 w-full rounded-lg border border-slate-200 bg-slate-50 pl-10 pr-3 text-sm outline-none focus:border-cyan-500 focus:ring-4 focus:ring-cyan-500/10" /></label><button type="submit" disabled={!query.trim() || busy !== null} className="inline-flex h-11 items-center gap-2 rounded-lg bg-[#08233f] px-4 text-xs font-semibold text-white hover:bg-[#123858] disabled:opacity-50">{busy === 'search' ? <LoaderCircle className="size-4 animate-spin" /> : <Search className="size-4" />}<span className="hidden sm:inline">Search</span></button></form>
          <div className="mt-4 flex flex-col gap-3">
            {results.map((result) => <article key={`${result.document_id}-${result.chunk_index}`} className="rounded-xl border border-slate-200 bg-slate-50/70 p-4"><div className="mb-2 flex flex-wrap items-center gap-2"><span className="text-xs font-bold text-[#173a5b]">{result.title}</span><span className="text-[10px] text-slate-400">Passage {result.chunk_index + 1}</span><span className="ml-auto rounded-full bg-cyan-50 px-2 py-1 text-[10px] font-semibold text-cyan-800">{Math.round(result.similarity * 100)}% {mode === 'keyword' ? 'of words found' : 'match'}</span></div><p className="text-xs leading-5 text-slate-600">{result.chunk_text}</p></article>)}
            {!results.length && !message && <div className="flex min-h-36 flex-col items-center justify-center rounded-xl border border-dashed border-slate-200 px-4 text-center"><Search className="mb-2 size-5 text-slate-300" /><p className="text-xs font-semibold text-slate-500">Search results will appear here</p><p className="mt-1 text-[11px] text-slate-400">Results include source titles and similarity scores.</p></div>}
          </div>
        </section>
      </div>

      {message && <p role="status" className="rounded-lg border border-cyan-100 bg-cyan-50 px-4 py-3 text-xs leading-5 text-cyan-950">{message}</p>}

      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4 sm:px-6"><div><h2 className="text-sm font-bold text-[#102d4b]">Stored documents</h2><p className="mt-1 text-[11px] text-slate-400">Private source files and their indexing status</p></div><span className="text-xs font-medium text-slate-500">{data?.documents.length ?? 0} documents</span></div>
        {error ? <p role="alert" className="p-6 text-xs text-rose-700">Could not load documents. Refresh to try again.</p> : isLoading ? <p className="p-6 text-xs text-slate-500">Loading your documents…</p> : data?.documents.length ? <div className="divide-y divide-slate-100">{data.documents.map((document) => <div key={document.id} className="flex flex-wrap items-center gap-3 px-5 py-4 sm:px-6"><div className="flex size-9 items-center justify-center rounded-lg bg-slate-100 text-slate-500"><FileText className="size-4" /></div><div className="min-w-0 flex-1"><p className="truncate text-xs font-semibold text-[#173a5b]">{document.title}</p><p className="mt-1 truncate text-[10px] text-slate-400">{document.original_filename} · {formatBytes(Number(document.file_size))} · {document.chunk_count} passages</p></div><span className="rounded-full bg-emerald-50 px-2.5 py-1 text-[10px] font-semibold capitalize text-emerald-700">{document.processing_status}</span><span className="text-[10px] text-slate-400">{new Date(document.created_at).toLocaleDateString()}</span><Can surface="Matter documents" action="delete"><button type="button" onClick={() => void deleteDocument(document)} aria-label={`Delete ${document.title}`} className="rounded-lg px-2 py-1 text-[10px] font-semibold text-rose-700 hover:bg-rose-50">Delete</button></Can></div>)}</div> : <div className="px-5 py-10 text-center"><p className="text-xs font-semibold text-slate-500">No source documents yet</p><p className="mt-1 text-[11px] text-slate-400">Upload a PDF, Word document or text file to start building your private knowledge base.</p></div>}
      </section>
    </div>
  )
}
