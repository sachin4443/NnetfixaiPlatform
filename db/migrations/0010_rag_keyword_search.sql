-- RAG knowledge base without an AI service: passages are also found by
-- Postgres full-text search (words and their forms), so upload and search work
-- on a server with no embedding key. Vector search is used when a key is set.
CREATE INDEX IF NOT EXISTS rag_document_chunks_text_idx
  ON rag_document_chunks USING gin (to_tsvector('english', chunk_text));
