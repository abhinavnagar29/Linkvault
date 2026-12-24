CREATE EXTENSION IF NOT EXISTS vector;

ALTER TABLE links ADD COLUMN searchable BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE links ADD COLUMN index_status VARCHAR(12) NOT NULL DEFAULT 'none'
    CHECK (index_status IN ('none', 'pending', 'processing', 'ready', 'failed'));
ALTER TABLE links ADD COLUMN index_error TEXT;
ALTER TABLE links ADD COLUMN index_attempts INTEGER NOT NULL DEFAULT 0;
ALTER TABLE links ADD COLUMN index_run_after TIMESTAMPTZ NOT NULL DEFAULT now();
ALTER TABLE links ADD COLUMN index_locked_at TIMESTAMPTZ;

-- Protected content must never reach the AI provider, whatever the application code does.
ALTER TABLE links ADD CONSTRAINT searchable_only_if_unprotected CHECK (
    NOT searchable OR (user_id IS NOT NULL AND password_hash IS NULL AND is_one_time IS NOT TRUE));

CREATE INDEX idx_links_index_queue ON links(index_run_after) WHERE index_status IN ('pending', 'processing');

-- No HNSW index on purpose. Every search is limited to one user's documents (at most a few thousand
-- chunks), where an exact scan is fast. An approximate index filters after searching, so it could
-- miss a small user's best matches.
CREATE TABLE document_chunks (
    id BIGSERIAL PRIMARY KEY,
    link_id INTEGER NOT NULL REFERENCES links(id) ON DELETE CASCADE,
    ordinal INTEGER NOT NULL,
    page INTEGER,
    content TEXT NOT NULL,
    embedding vector(768) NOT NULL,
    tsv tsvector GENERATED ALWAYS AS (to_tsvector('english', content)) STORED,
    UNIQUE (link_id, ordinal)
);
CREATE INDEX idx_chunks_tsv ON document_chunks USING gin(tsv);
