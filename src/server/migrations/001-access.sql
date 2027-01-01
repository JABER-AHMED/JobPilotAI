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
