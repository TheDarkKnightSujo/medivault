CREATE TABLE account_notifications (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id VARCHAR(64) NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('clinician_updated', 'clinician_revoked', 'clinician_accepted', 'family_joined', 'family_removed', 'chat_reply', 'clinician_chat_reply')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  read_at TIMESTAMPTZ
);
CREATE INDEX idx_account_notifications_user ON account_notifications(user_id, id DESC);
CREATE INDEX idx_account_notifications_created ON account_notifications(created_at);
