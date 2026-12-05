-- Historic numeric values remain intact. Provenance is recorded only when supplied.
ALTER TABLE measurements ALTER COLUMN val DROP NOT NULL;
ALTER TABLE measurements ADD COLUMN provenance JSONB;

ALTER TABLE report_sources ADD COLUMN file_fingerprint TEXT;
UPDATE report_sources SET file_fingerprint = encode(sha256(original_file), 'hex')
  WHERE original_file IS NOT NULL;
CREATE INDEX idx_report_sources_fingerprint ON report_sources(file_fingerprint)
  WHERE file_fingerprint IS NOT NULL;

CREATE TABLE report_drafts (
  id UUID PRIMARY KEY,
  user_id VARCHAR(64) NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  report_data JSONB NOT NULL,
  filename TEXT,
  mime_type TEXT,
  original_file BYTEA,
  extracted_text TEXT NOT NULL DEFAULT '',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  expires_at TIMESTAMPTZ NOT NULL DEFAULT (CURRENT_TIMESTAMP + INTERVAL '14 days')
);
CREATE INDEX idx_report_drafts_owner ON report_drafts(user_id, updated_at DESC);
CREATE INDEX idx_report_drafts_expiry ON report_drafts(expires_at);


-- Older chunks stay stored until the new worker replaces them.
ALTER TABLE reports ADD COLUMN index_format INTEGER NOT NULL DEFAULT 0;
