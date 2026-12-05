CREATE TABLE follow_up_reminders (
  id UUID PRIMARY KEY,
  user_id VARCHAR(64) NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  vault_id VARCHAR(64) NOT NULL REFERENCES vaults(id) ON DELETE CASCADE,
  report_id VARCHAR(64) REFERENCES reports(id) ON DELETE SET NULL,
  kind TEXT NOT NULL CHECK (kind IN ('repeat_test','upload_result','prepare_appointment')),
  local_date DATE NOT NULL,
  local_time VARCHAR(5) NOT NULL CHECK (local_time ~ '^[0-9]{2}:[0-9]{2}$'),
  time_zone VARCHAR(100) NOT NULL,
  recurrence TEXT NOT NULL CHECK (recurrence IN ('once','daily','weekly','monthly')),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','completed','cancelled')),
  next_index INTEGER NOT NULL DEFAULT 0 CHECK (next_index >= 0),
  revision INTEGER NOT NULL DEFAULT 1 CHECK (revision > 0),
  last_completed_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX idx_follow_up_user_vault ON follow_up_reminders(user_id, vault_id, status, updated_at DESC);
CREATE INDEX idx_follow_up_report ON follow_up_reminders(report_id) WHERE report_id IS NOT NULL;
