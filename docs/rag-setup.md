# RAG knowledge base — how it works

Menu: **RAG workspace → RAG knowledge base**. Upload source documents and search
them. Each organisation's documents stay in its own database.

## Works on any server (no AI key needed)

| | Without an AI key (default on IIS / own server) | With an AI key |
| --- | --- | --- |
| Upload PDF, Word (.docx), text, Markdown, CSV (up to 4 MB) | Yes | Yes |
| Scanned (image) PDF | Read with OCR inside the portal (Tesseract, English, first 40 pages) | Same |
| Search | **Keyword search**: Postgres full-text search, word forms match (appeal / appeals, file / filing); score = share of the question's words found | **Meaning search** (pgvector), keyword search when nothing is found that way |
| Delete a document | Yes (Delete right on Matter documents) | Yes |

The AI key is `AI_GATEWAY_API_KEY` (Vercel AI Gateway, model
`openai/text-embedding-3-small`, 1536 dimensions) set in the server's
environment. Without it, or when the service fails, nothing breaks: documents
are indexed with `processing_status = 'indexed (keyword search)'` and found by
words. Set `RAG_EMBEDDINGS=off` to keep keyword search even with a key.
Documents uploaded without a key are not embedded later; upload them again
after adding a key if meaning search is wanted for them.

## What happens on upload

```
file → text (PDF text layer, or OCR for a scanned PDF; Word; text)
     → passages of about 1200 characters (150 overlap)
     → embeddings when an AI key is set (else none)
     → file kept in the portal's private storage
     → rag_documents + rag_document_chunks in one transaction
```

Full-text index: migration `0010_rag_keyword_search.sql`
(`gin (to_tsvector('english', chunk_text))`), applied automatically.

## Security

- Every endpoint needs a sign-in (401 without one) and the Matter documents
  right; members work on their organisation's documents only.
- The search text is passed to Postgres as a parameter, never as SQL.
- Errors from storage, database or the AI service stay in the server log.

## Email RAG

Email Intelligence keeps its own passages (`email_knowledge_chunks`) from
connected mailboxes. Writing an answer ("Ask") needs the AI key.

## Tests

`scripts/tests/rag.test.mjs` (16 checks): text, text PDF and scanned PDF
upload, unsupported file refused, keyword search, word forms, no match, SQL
text, empty question, delete and clean-up.

## Troubleshooting

| Symptom | Cause |
| --- | --- |
| "No text could be read from this file, even with OCR" | Unclear, rotated or password-protected scan |
| Header says "keyword search" | No AI key set (normal on your own server) |
| Search finds nothing | None of the question's words appear in the documents; try other words |
