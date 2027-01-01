-- PostgreSQL schema for JobPilot AI with multi-tenant support (RLS)
-- Run this script against a fresh PostgreSQL database

-- ============================================
-- USERS TABLE
-- ============================================
CREATE TABLE users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  name TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_users_email ON users(email);

-- ============================================
-- SETTINGS TABLE (per-user key/value store)
-- ============================================
CREATE TABLE settings (
  id BIGSERIAL PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  key TEXT NOT NULL,
  value TEXT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, key)
);

CREATE INDEX idx_settings_user ON settings(user_id);

-- ============================================
-- REUSABLE ANSWERS TABLE
-- ============================================
CREATE TABLE reusable_answers (
  id BIGSERIAL PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  question TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('static','profile_field','ai_template')),
  answer TEXT NOT NULL DEFAULT '',
  profile_field TEXT NOT NULL DEFAULT '',
  approved BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_reusable_answers_user ON reusable_answers(user_id);
CREATE INDEX idx_reusable_answers_question ON reusable_answers(user_id, question COLLATE "C");

-- ============================================
-- JOBS TABLE
-- ============================================
CREATE TABLE jobs (
  id BIGSERIAL PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  source TEXT NOT NULL,
  external_id TEXT,
  url TEXT NOT NULL,
  company TEXT NOT NULL,
  title TEXT NOT NULL,
  location TEXT,
  employment_type TEXT,
  description TEXT,
  match_score INTEGER,
  status TEXT NOT NULL DEFAULT 'new',
  discovered_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  dedupe_key TEXT,
  score_breakdown TEXT,
  decision_reasons TEXT,
  evaluated_at TIMESTAMPTZ,
  run_id TEXT
);

CREATE INDEX idx_jobs_user ON jobs(user_id);
CREATE INDEX idx_jobs_company_title ON jobs(user_id, company COLLATE "C", title COLLATE "C");
CREATE INDEX idx_jobs_dedupe_key ON jobs(user_id, dedupe_key);
CREATE INDEX idx_jobs_status ON jobs(user_id, status);
CREATE UNIQUE INDEX uq_jobs_user_url ON jobs(user_id, url);

-- ============================================
-- RUNS TABLE
-- ============================================
CREATE TABLE runs (
  id TEXT PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  trigger TEXT NOT NULL,
  started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  finished_at TIMESTAMPTZ,
  status TEXT NOT NULL,
  stats_json TEXT
);

CREATE INDEX idx_runs_user ON runs(user_id);
CREATE INDEX idx_runs_started ON runs(user_id, started_at DESC);

-- ============================================
-- APPLICATIONS TABLE
-- ============================================
CREATE TABLE applications (
  id BIGSERIAL PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  job_id BIGINT REFERENCES jobs(id) ON DELETE SET NULL,
  company TEXT NOT NULL,
  title TEXT NOT NULL,
  url TEXT NOT NULL,
  source TEXT NOT NULL,
  job_external_id TEXT,
  application_external_id TEXT,
  status TEXT NOT NULL,
  status_reason TEXT,
  match_score INTEGER,
  cv_version TEXT,
  cover_letter TEXT,
  answers_json TEXT,
  documents_json TEXT,
  confirmation_text TEXT,
  confirmation_number TEXT,
  submitted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  attempts INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX idx_applications_user ON applications(user_id);
CREATE INDEX idx_applications_submitted ON applications(user_id, submitted_at DESC);
CREATE INDEX idx_applications_job ON applications(user_id, job_id) WHERE job_id IS NOT NULL;
CREATE INDEX idx_applications_status ON applications(user_id, status);
-- Duplicate protection: one applied/submitted_uncertain per user per URL
CREATE UNIQUE INDEX uq_applications_user_sent_url
  ON applications (user_id, url)
  WHERE status IN ('applied','submitted_uncertain');
-- One application per job per user
CREATE UNIQUE INDEX uq_applications_user_job
  ON applications (user_id, job_id)
  WHERE job_id IS NOT NULL;

-- ============================================
-- CVS TABLE
-- ============================================
CREATE TABLE cvs (
  id BIGSERIAL PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  file_path TEXT NOT NULL,
  text TEXT NOT NULL DEFAULT '',
  is_default BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, name, version)
);

CREATE INDEX idx_cvs_user ON cvs(user_id);

-- ============================================
-- REVIEW QUEUE TABLE
-- ============================================
CREATE TABLE review_queue (
  id BIGSERIAL PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  job_id BIGINT REFERENCES jobs(id) ON DELETE SET NULL,
  application_id BIGINT REFERENCES applications(id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  reason TEXT NOT NULL,
  detail TEXT,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','resolved','dismissed')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  resolved_at TIMESTAMPTZ
);

CREATE INDEX idx_review_queue_user ON review_queue(user_id);
CREATE INDEX idx_review_queue_status ON review_queue(user_id, status);

-- ============================================
-- AUDIT LOG TABLE
-- ============================================
CREATE TABLE audit_log (
  id BIGSERIAL PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  run_id TEXT,
  ts TIMESTAMPTZ NOT NULL DEFAULT now(),
  actor TEXT NOT NULL DEFAULT 'user',
  action TEXT NOT NULL,
  detail TEXT,
  job_id BIGINT,
  application_id BIGINT
);

CREATE INDEX idx_audit_log_user ON audit_log(user_id);
CREATE INDEX idx_audit_log_ts ON audit_log(user_id, ts DESC);

-- ============================================
-- CV DOCUMENTS TABLE (CV Builder)
-- ============================================
CREATE TABLE cv_documents (
  id BIGSERIAL PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  template TEXT NOT NULL DEFAULT 'modern',
  data TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_cv_documents_user ON cv_documents(user_id);

-- ============================================
-- ROW LEVEL SECURITY (RLS)
-- ============================================

-- Enable RLS on all tables
ALTER TABLE settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE reusable_answers ENABLE ROW LEVEL SECURITY;
ALTER TABLE jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE applications ENABLE ROW LEVEL SECURITY;
ALTER TABLE cvs ENABLE ROW LEVEL SECURITY;
ALTER TABLE review_queue ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_log ENABLE ROW LEVEL SECURITY;
ALTER TABLE cv_documents ENABLE ROW LEVEL SECURITY;

-- Function to get current user_id from session context
-- This is set by middleware via SET LOCAL app.current_user_id = $1
CREATE OR REPLACE FUNCTION current_user_id() RETURNS UUID AS $$
  SELECT NULLIF(current_setting('app.current_user_id', true), '')::UUID;
$$ LANGUAGE sql STABLE;

-- RLS Policies: users can only see/modify their own data
CREATE POLICY settings_user_isolation ON settings
  USING (user_id = current_user_id())
  WITH CHECK (user_id = current_user_id());

CREATE POLICY reusable_answers_user_isolation ON reusable_answers
  USING (user_id = current_user_id())
  WITH CHECK (user_id = current_user_id());

CREATE POLICY jobs_user_isolation ON jobs
  USING (user_id = current_user_id())
  WITH CHECK (user_id = current_user_id());

CREATE POLICY runs_user_isolation ON runs
  USING (user_id = current_user_id())
  WITH CHECK (user_id = current_user_id());

CREATE POLICY applications_user_isolation ON applications
  USING (user_id = current_user_id())
  WITH CHECK (user_id = current_user_id());

CREATE POLICY cvs_user_isolation ON cvs
  USING (user_id = current_user_id())
  WITH CHECK (user_id = current_user_id());

CREATE POLICY review_queue_user_isolation ON review_queue
  USING (user_id = current_user_id())
  WITH CHECK (user_id = current_user_id());

CREATE POLICY audit_log_user_isolation ON audit_log
  USING (user_id = current_user_id())
  WITH CHECK (user_id = current_user_id());

CREATE POLICY cv_documents_user_isolation ON cv_documents
  USING (user_id = current_user_id())
  WITH CHECK (user_id = current_user_id());

-- ============================================
-- HELPER FUNCTIONS
-- ============================================

-- Function to safely get current user_id (returns NULL if not set)
CREATE OR REPLACE FUNCTION try_current_user_id() RETURNS UUID AS $$
BEGIN
  RETURN NULLIF(current_setting('app.current_user_id', true), '')::UUID;
EXCEPTION WHEN OTHERS THEN
  RETURN NULL;
END;
$$ LANGUAGE plpgsql STABLE;

-- Trigger function to update updated_at timestamps
CREATE OR REPLACE FUNCTION update_updated_at_column()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- Apply updated_at triggers
CREATE TRIGGER update_settings_updated_at BEFORE UPDATE ON settings
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

CREATE TRIGGER update_reusable_answers_updated_at BEFORE UPDATE ON reusable_answers
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

CREATE TRIGGER update_cv_documents_updated_at BEFORE UPDATE ON cv_documents
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

CREATE TRIGGER update_users_updated_at BEFORE UPDATE ON users
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

-- These tables are accessed before a user session exists. Only the server and operator need access.
CREATE TABLE IF NOT EXISTS registration_invites (
  email TEXT PRIMARY KEY,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TIMESTAMPTZ NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_registration_invites_expiry ON registration_invites(expires_at);

CREATE TABLE IF NOT EXISTS auth_attempts (
  bucket TEXT PRIMARY KEY,
  attempts INTEGER NOT NULL CHECK (attempts BETWEEN 1 AND 5),
  expires_at TIMESTAMPTZ NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_auth_attempts_expiry ON auth_attempts(expires_at);
CREATE INDEX IF NOT EXISTS idx_audit_log_application ON audit_log(user_id,application_id,action)
  WHERE application_id IS NOT NULL;

-- Private PDF contents shared by CV versions and their application history.
CREATE TABLE IF NOT EXISTS cv_files (
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  file_path text NOT NULL,
  pdf bytea NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, file_path),
  CHECK (file_path = '/app/data/cvs/' || user_id::text || '/' || split_part(file_path, '/', 6)
    AND split_part(file_path, '/', 6) ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.pdf$'),
  CHECK (octet_length(pdf) BETWEEN 5 AND 5242880 AND substring(pdf FROM 1 FOR 5) = decode('255044462d', 'hex'))
);
ALTER TABLE cv_files ENABLE ROW LEVEL SECURITY;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policy WHERE polrelid='cv_files'::regclass AND polname='cv_files_user_isolation') THEN
    CREATE POLICY cv_files_user_isolation ON cv_files
      USING (user_id = current_user_id()) WITH CHECK (user_id = current_user_id());
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='jobpilot_runtime') THEN
    GRANT SELECT, INSERT ON cv_files TO jobpilot_runtime;
  END IF;
END $$;

-- No backfill from discovery time. Only the source can supply a publication date.
ALTER TABLE jobs ADD COLUMN IF NOT EXISTS published_at TIMESTAMPTZ;
