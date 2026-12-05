CREATE TABLE vaults (
  id VARCHAR(64) PRIMARY KEY,
  owner_user_id VARCHAR(64) NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('personal', 'family')),
  name VARCHAR(120) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE UNIQUE INDEX idx_vaults_personal_owner ON vaults(owner_user_id) WHERE kind = 'personal';

INSERT INTO vaults (id, owner_user_id, kind, name)
SELECT id, id, 'personal', 'Personal Vault' FROM users;

CREATE FUNCTION medivault_create_personal_vault() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO vaults (id, owner_user_id, kind, name)
  VALUES (NEW.id, NEW.id, 'personal', 'Personal Vault');
  RETURN NEW;
END;
$$;

CREATE TRIGGER medivault_create_personal_vault_after_insert
AFTER INSERT ON users FOR EACH ROW EXECUTE FUNCTION medivault_create_personal_vault();

CREATE TABLE vault_memberships (
  vault_id VARCHAR(64) NOT NULL REFERENCES vaults(id) ON DELETE CASCADE,
  user_id VARCHAR(64) NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('manager', 'caregiver')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (vault_id, user_id)
);
CREATE INDEX idx_vault_memberships_user ON vault_memberships(user_id);

CREATE TABLE vault_invitations (
  id UUID PRIMARY KEY,
  vault_id VARCHAR(64) NOT NULL REFERENCES vaults(id) ON DELETE CASCADE,
  invited_by VARCHAR(64) REFERENCES users(id) ON DELETE SET NULL,
  email VARCHAR(255) NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('manager', 'caregiver', 'owner')),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'declined', 'revoked')),
  expires_at TIMESTAMPTZ NOT NULL DEFAULT (CURRENT_TIMESTAMP + INTERVAL '7 days'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX idx_vault_invitations_email ON vault_invitations(email) WHERE status = 'pending';

CREATE TABLE vault_audit_events (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  vault_id VARCHAR(64) NOT NULL REFERENCES vaults(id) ON DELETE CASCADE,
  actor_user_id VARCHAR(64) REFERENCES users(id) ON DELETE SET NULL,
  action TEXT NOT NULL,
  target_id TEXT,
  outcome TEXT NOT NULL CHECK (outcome IN ('success', 'denied')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX idx_vault_audit_events_vault ON vault_audit_events(vault_id, id DESC);

ALTER TABLE reports ADD COLUMN vault_id VARCHAR(64) REFERENCES vaults(id) ON DELETE CASCADE;
UPDATE reports SET vault_id = user_id;
ALTER TABLE reports ALTER COLUMN vault_id SET NOT NULL;
ALTER TABLE reports ALTER COLUMN user_id DROP NOT NULL;
ALTER TABLE reports DROP CONSTRAINT IF EXISTS reports_user_id_fkey;
ALTER TABLE reports ADD CONSTRAINT reports_user_id_fkey FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL;
CREATE INDEX idx_reports_vault_date ON reports(vault_id, date_collected_epoch_ms DESC);

ALTER TABLE document_chunks ALTER COLUMN user_id DROP NOT NULL;
ALTER TABLE document_chunks DROP CONSTRAINT IF EXISTS document_chunks_user_id_fkey;
ALTER TABLE document_chunks ADD CONSTRAINT document_chunks_user_id_fkey
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL;

ALTER TABLE report_drafts ADD COLUMN vault_id VARCHAR(64) REFERENCES vaults(id) ON DELETE CASCADE;
UPDATE report_drafts SET vault_id = user_id;
ALTER TABLE report_drafts ALTER COLUMN vault_id SET NOT NULL;
CREATE INDEX idx_report_drafts_vault_user ON report_drafts(vault_id, user_id, updated_at DESC);

ALTER TABLE clinician_grants ADD COLUMN vault_id VARCHAR(64) REFERENCES vaults(id) ON DELETE CASCADE;
UPDATE clinician_grants SET vault_id = patient_id;
ALTER TABLE clinician_grants ALTER COLUMN vault_id SET NOT NULL;
ALTER TABLE clinician_grants DROP CONSTRAINT IF EXISTS clinician_grants_patient_id_clinician_email_key;
ALTER TABLE clinician_grants ADD CONSTRAINT clinician_grants_vault_email_key UNIQUE (vault_id, clinician_email);
ALTER TABLE clinician_grants DROP CONSTRAINT IF EXISTS clinician_grants_check;
ALTER TABLE clinician_grants ADD CONSTRAINT clinician_grants_different_recipient
  CHECK (patient_id IS NULL OR clinician_id IS NULL OR patient_id <> clinician_id);
ALTER TABLE clinician_grants ALTER COLUMN patient_id DROP NOT NULL;
ALTER TABLE clinician_grants DROP CONSTRAINT IF EXISTS clinician_grants_patient_id_fkey;
ALTER TABLE clinician_grants ADD CONSTRAINT clinician_grants_patient_id_fkey FOREIGN KEY (patient_id) REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE clinician_grants ADD COLUMN scope TEXT NOT NULL DEFAULT 'all' CHECK (scope IN ('all', 'reports', 'dates'));
ALTER TABLE clinician_grants ADD COLUMN report_ids TEXT[] NOT NULL DEFAULT '{}';
ALTER TABLE clinician_grants ADD COLUMN date_from DATE;
ALTER TABLE clinician_grants ADD COLUMN date_to DATE;
ALTER TABLE clinician_grants ADD COLUMN include_future BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE clinician_grants ADD COLUMN scope_set_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP;
ALTER TABLE clinician_grants ADD COLUMN access_ends_at TIMESTAMPTZ;
ALTER TABLE clinician_grants ADD COLUMN revision INTEGER NOT NULL DEFAULT 1;
