ALTER TABLE account_challenges DROP CONSTRAINT account_challenges_purpose_check;
ALTER TABLE account_challenges ADD CONSTRAINT account_challenges_purpose_check
  CHECK (purpose IN ('reset', 'export', 'delete', 'web-delete'));

CREATE TABLE chat_reply_reports (
  id UUID PRIMARY KEY,
  user_id VARCHAR(64) NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  reason TEXT NOT NULL CHECK (reason IN ('incorrect', 'unsafe', 'offensive', 'other')),
  reply TEXT NOT NULL CHECK (char_length(reply) BETWEEN 1 AND 16000),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_chat_reply_reports_created ON chat_reply_reports(created_at);
