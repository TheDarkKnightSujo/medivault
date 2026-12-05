ALTER TABLE reports ADD COLUMN archive_record_id VARCHAR(64);
CREATE UNIQUE INDEX idx_reports_archive_identity ON reports(vault_id, COALESCE(archive_record_id, id));

CREATE TABLE account_challenges (
  user_id VARCHAR(64) NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  purpose TEXT NOT NULL CHECK (purpose IN ('reset', 'export', 'delete')),
  session_id VARCHAR(128) NOT NULL DEFAULT '',
  digest CHAR(64) NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, purpose)
);

CREATE TABLE account_export_tickets (
  digest CHAR(64) PRIMARY KEY,
  user_id VARCHAR(64) NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  session_id VARCHAR(128) NOT NULL REFERENCES sessions(jti) ON DELETE CASCADE,
  expires_at TIMESTAMPTZ NOT NULL
);

CREATE INDEX idx_account_challenges_expiry ON account_challenges(expires_at);
CREATE INDEX idx_account_export_tickets_expiry ON account_export_tickets(expires_at);
