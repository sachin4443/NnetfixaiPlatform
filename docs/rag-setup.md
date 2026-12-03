# RAG in NETFIX — setup and integration

**There is nothing to set up.** RAG is already built, wired into the UI, and
verified against your live database. No new integration, no environment
variables, no migration to run.

This guide covers what exists, how to use it, what was verified, and the one
real gap.

---

## What was verified on 2026-11-22

Checked directly against your Neon instance and the running app:

| Check | Result |
| --- | --- |
| `pgvector` extension | **installed**, `vector@0.8.7` |
| `rag_documents`, `rag_document_chunks` | **exist**; `embedding` column is the pgvector `vector` type |
| `email_knowledge_chunks` + 16 other `email_*` tables | **exist** |
| Embedding model `openai/text-embedding-3-small` | **valid** in the live AI Gateway model list; 1536 dims, matching `vector(1536)` |
| `/api/rag/documents`, `/api/rag/search` | **live**, return 401 without a session (correctly guarded) |
| `/api/email-intelligence/knowledge`, `/ask` | **live**, correctly guarded |
| `npx tsc --noEmit` | **clean**, exit 0 |
| Row counts | `rag_documents` 0, `email_knowledge_chunks` 0, `email_accounts` 0 |

The zero row counts are the whole story: the machinery is ready and idle
because **no documents have been uploaded and no mailbox has been connected**.

## You have two separate RAG systems

| | Document RAG | Email RAG |
| --- | --- | --- |
| Tables | `rag_documents`, `rag_document_chunks` | `email_knowledge_chunks` |
| Source | You upload files manually | Automatic, from IMAP sync |
| UI | Nav → **RAG knowledge base** | Email Intelligence views |
| Endpoints | `/api/rag/documents`, `/api/rag/search` | `/api/email-intelligence/{knowledge,search,ask,reply}` |
| Ready now? | **Yes — use it immediately** | Yes, but needs a mailbox connected first |
| Answer generation | **No** — returns ranked passages only | **Yes** — `/ask` writes an answer from retrieved context |

---

## Using Document RAG (works right now)

1. Sign in to NETFIX.
2. Left nav → **RAG knowledge base**.
3. In **Add source document**:
   - **Document title** — e.g. `FY25 assessment order`
   - **Choose a file** — PDF, DOCX, TXT, Markdown or CSV, up to **4 MB**
   - Press **Upload and index**
4. In **Search across documents**, type a question in plain language —
   *Search documents by meaning...* — and press search. You get the top 8
   passages with source title and a similarity score.

### What happens on upload

```
file → extract text → chunk (1200 chars, 150 overlap)
     → embed each chunk (AI Gateway, text-embedding-3-small)
     → original file to Vercel Blob (private)
     → text + chunks + vectors to Neon, in one transaction
```

Extraction is real, not a stub: `pdf-parse` for PDF, `mammoth` for DOCX, plain
UTF-8 for TXT/MD/CSV.

### Security properties already in place

- Every query is scoped by `userId` from the Better Auth session — both the
  search and the document list. One user can never retrieve another's chunks.
- Files go to Blob with `access: 'private'`, under `rag/{userId}/{uuid}/{name}`.
- If embedding or the DB write fails after the Blob upload, the orphaned file is
  deleted (`del(blobUrl)` in the catch block).
- Provider and database internals are never echoed to the client; only the
  known parse errors are.

### The one limitation

A **scanned** PDF is rejected with:

> `No text could be extracted from this file. Scanned PDFs need OCR before indexing.`

This is the same text-layer limitation as the n8n extractor — `pdf-parse` reads
an existing text layer, it does not OCR. If you need scanned documents in RAG,
that is the point where the PaddleOCR stack in `ocr/` earns its keep: OCR the
file, then index the resulting text.

---

## Using Email RAG

This one is automatic but needs a mailbox first, because `email_accounts` is
empty.

1. Email Intelligence → connect an IMAP account (host, port, username, and an
   app password — sealed into the Blob credential vault, never stored in plain
   text).
2. Run a sync. Messages land in `email_messages`.
3. The pipeline classifies, summarises and then calls `indexEmailKnowledge`,
   which embeds four labelled sections per email — `header`, `summary`, `body`,
   `attachment` — so a hit tells you which part of the email it came from.
4. Ask questions via `/api/email-intelligence/ask`, which retrieves and then
   generates a grounded answer.

Email RAG inherits the email access rules: `accessibleCategories(role)` filters
retrieval by role, so a semantic query can never surface a Restricted or Legally
privileged email to a role that may not read it. Re-indexing replaces the
previous chunks for a message, so the index never accumulates duplicates.

---

## The gap worth closing

**Document RAG retrieves but does not answer.** `/api/rag/search` returns ranked
passages; there is no generation step, so the UI shows you chunks to read rather
than an answer to your question.

Email RAG already has this — `/api/email-intelligence/ask` retrieves and then
generates. Adding the same to Document RAG means:

- a new `/api/rag/ask` route: embed the question, retrieve top-k, pass the
  passages to `generateText` with a citation-grounded prompt, return the answer
  plus the sources it used
- an answer panel in `components/rag-knowledge-base.tsx` above the passage list

It reuses the embedding model, the pgvector query and the auth scoping that
already exist, so it is a small addition rather than new infrastructure. Say the
word and I will build it.

## If you want RAG over something else

The same pattern extends to any corpus — the finance OCR statement lines, the
organisation master, or matter files. Each needs a chunks table with a
`vector(1536)` column, an indexing function, and a permission-scoped search.
`lib/email-intelligence/rag-index.ts` is the reference implementation to copy.

## Troubleshooting

| Symptom | Cause and fix |
| --- | --- |
| `Embedding service is temporarily unavailable.` | AI Gateway call failed. It is zero-config in v0 previews and Vercel deployments — no key to set. Retry; if it persists, check the deployment's Gateway access. |
| `No text could be extracted from this file.` | Scanned PDF or image-only document. Needs OCR first. |
| `Unsupported file type.` | Only PDF, DOCX, TXT, MD, CSV are accepted. |
| `Files must be between 1 byte and 4 MB.` | Hard cap in `/api/rag/documents`. |
| `No matching passages yet.` | Nothing indexed for your user. Upload a document first. |
| `Vector search is temporarily unavailable.` | The pgvector query threw. `vector@0.8.7` is confirmed installed, so check the server log for the real error. |
| 401 on every call | No Better Auth session. Sign in. |
| Documents list is empty but you uploaded | RAG is per-user. Confirm you are signed in as the same account that uploaded. |
