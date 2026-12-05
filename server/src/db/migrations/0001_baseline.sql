-- Baseline for empty databases and installations formerly initialized by schema.sql.

CREATE TABLE IF NOT EXISTS users (
  id VARCHAR(64) PRIMARY KEY,
  name VARCHAR(255) DEFAULT '',
  age INTEGER DEFAULT 0,
  is_male BOOLEAN DEFAULT true,
  blood_group VARCHAR(10) DEFAULT '',
  height_cm NUMERIC(5, 2) DEFAULT 0,
  weight_kg NUMERIC(5, 2) DEFAULT 0,
  medical_notes TEXT DEFAULT '',
  photo_uri TEXT,
  emergency_contact VARCHAR(50) DEFAULT '',
  email VARCHAR(255) DEFAULT '',
  google_uid VARCHAR(128) DEFAULT '',
  password_hash VARCHAR(255) DEFAULT '',
  is_email_verified BOOLEAN DEFAULT false,
  password_email_verified BOOLEAN NOT NULL DEFAULT false,
  phone VARCHAR(50) DEFAULT '',
  theme_mode VARCHAR(20) DEFAULT 'LIGHT',
  is_logged_in BOOLEAN DEFAULT false,
  last_drive_sync_epoch_ms BIGINT DEFAULT 0,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

ALTER TABLE users ADD COLUMN IF NOT EXISTS password_email_verified BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS clinician_grants (
  id UUID PRIMARY KEY,
  patient_id VARCHAR(64) NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  clinician_email VARCHAR(255) NOT NULL,
  clinician_id VARCHAR(64) REFERENCES users(id) ON DELETE CASCADE,
  allow_chat BOOLEAN NOT NULL DEFAULT false,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'active', 'declined', 'revoked')),
  expires_at TIMESTAMPTZ NOT NULL DEFAULT (CURRENT_TIMESTAMP + INTERVAL '7 days'),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (patient_id, clinician_email),
  CHECK (patient_id IS DISTINCT FROM clinician_id),
  CHECK (status <> 'active' OR clinician_id IS NOT NULL)
);

CREATE INDEX IF NOT EXISTS idx_clinician_invite_email ON clinician_grants(clinician_email) WHERE status = 'pending';
CREATE INDEX IF NOT EXISTS idx_clinician_active_user ON clinician_grants(clinician_id) WHERE status = 'active';

CREATE TABLE IF NOT EXISTS reports (
  id VARCHAR(64) PRIMARY KEY,
  user_id VARCHAR(64) REFERENCES users(id) ON DELETE CASCADE,
  title VARCHAR(255) NOT NULL,
  lab_name VARCHAR(255) NOT NULL,
  date_collected_epoch_ms BIGINT NOT NULL,
  notes TEXT DEFAULT '',
  created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

ALTER TABLE reports ADD COLUMN IF NOT EXISTS index_revision INTEGER NOT NULL DEFAULT 1;
ALTER TABLE reports ADD COLUMN IF NOT EXISTS index_provider TEXT;
ALTER TABLE reports ADD COLUMN IF NOT EXISTS indexed_revision INTEGER NOT NULL DEFAULT 0;
ALTER TABLE reports ADD COLUMN IF NOT EXISTS next_index_attempt_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP;
CREATE INDEX IF NOT EXISTS idx_reports_pending_index ON reports(next_index_attempt_at) WHERE indexed_revision < index_revision;

CREATE TABLE IF NOT EXISTS report_sources (
  report_id VARCHAR(64) PRIMARY KEY REFERENCES reports(id) ON DELETE CASCADE,
  filename TEXT,
  mime_type TEXT,
  original_file BYTEA,
  extracted_text TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS measurements (
  id VARCHAR(64) PRIMARY KEY,
  report_id VARCHAR(64) REFERENCES reports(id) ON DELETE CASCADE,
  biomarker_id VARCHAR(100) NOT NULL,
  val NUMERIC(10, 3) NOT NULL,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS email_verifications (
  email VARCHAR(255) PRIMARY KEY,
  code VARCHAR(10) NOT NULL,
  expires_at BIGINT DEFAULT 0,
  is_verified BOOLEAN DEFAULT false,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- Performance Indexes
ALTER TABLE users ADD COLUMN IF NOT EXISTS google_uid VARCHAR(128) DEFAULT '';
ALTER TABLE email_verifications ADD COLUMN IF NOT EXISTS expires_at BIGINT DEFAULT 0;

CREATE INDEX IF NOT EXISTS idx_users_email ON users(email);
CREATE INDEX IF NOT EXISTS idx_users_google_uid ON users(google_uid);
CREATE INDEX IF NOT EXISTS idx_reports_user_id ON reports(user_id);
CREATE INDEX IF NOT EXISTS idx_reports_date ON reports(date_collected_epoch_ms DESC);
CREATE INDEX IF NOT EXISTS idx_measurements_report_id ON measurements(report_id);
CREATE INDEX IF NOT EXISTS idx_measurements_biomarker_id ON measurements(biomarker_id);

-- Sessions table for server-side session management (jti-based)
CREATE TABLE IF NOT EXISTS sessions (
  jti VARCHAR(128) PRIMARY KEY,
  user_id VARCHAR(64) REFERENCES users(id) ON DELETE CASCADE,
  expires_at BIGINT NOT NULL,
  revoked BOOLEAN DEFAULT false,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- Legacy sessions without a jti cannot authenticate in current versions.
ALTER TABLE sessions ADD COLUMN IF NOT EXISTS jti VARCHAR(128);
CREATE UNIQUE INDEX IF NOT EXISTS idx_sessions_jti ON sessions(jti);
CREATE INDEX IF NOT EXISTS idx_sessions_user_id ON sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_sessions_expires_at ON sessions(expires_at);

-- Vector Extension for RAG & Clinical Semantic Search (Pillar 3)
CREATE EXTENSION IF NOT EXISTS vector;

-- Document Chunks for Medical History RAG Engine
CREATE TABLE IF NOT EXISTS document_chunks (
  id VARCHAR(64) PRIMARY KEY,
  user_id VARCHAR(64) REFERENCES users(id) ON DELETE CASCADE,
  report_id VARCHAR(64) REFERENCES reports(id) ON DELETE CASCADE,
  chunk_text TEXT NOT NULL,
  metadata JSONB DEFAULT '{}',
  embedding vector(1536),
  created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

ALTER TABLE document_chunks ADD COLUMN IF NOT EXISTS metadata JSONB DEFAULT '{}';

CREATE INDEX IF NOT EXISTS idx_document_chunks_user_id ON document_chunks(user_id);
CREATE INDEX IF NOT EXISTS idx_document_chunks_report_id ON document_chunks(report_id);

-- Existing installations may require a name without a column default.
INSERT INTO users (id, name) VALUES ('primary_user', '') ON CONFLICT (id) DO NOTHING;
