import "server-only";
import { DatabaseSync } from "node:sqlite";
import fs from "node:fs";
import path from "node:path";

const SCHEMA = `
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS reusable_answers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  question TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('static','profile_field','ai_template')),
  answer TEXT NOT NULL DEFAULT '',
  profile_field TEXT NOT NULL DEFAULT '',
  approved INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS jobs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  source TEXT NOT NULL,
  external_id TEXT,
  url TEXT NOT NULL UNIQUE,
  company TEXT NOT NULL,
  title TEXT NOT NULL,
  location TEXT,
  employment_type TEXT,
  description TEXT,
  match_score INTEGER,
  status TEXT NOT NULL DEFAULT 'new',
  discovered_at TEXT NOT NULL,
  dedupe_key TEXT,
  score_breakdown TEXT,
  decision_reasons TEXT,
  evaluated_at TEXT,
  run_id TEXT
);
CREATE INDEX IF NOT EXISTS idx_jobs_company_title ON jobs (company COLLATE NOCASE, title COLLATE NOCASE);

CREATE TABLE IF NOT EXISTS runs (
  id TEXT PRIMARY KEY,
  trigger TEXT NOT NULL,
  started_at TEXT NOT NULL,
  finished_at TEXT,
  status TEXT NOT NULL,
  stats_json TEXT
);

CREATE TABLE IF NOT EXISTS applications (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  job_id INTEGER REFERENCES jobs(id),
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
  submitted_at TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_applications_submitted ON applications (submitted_at);
-- Duplicate protection enforced by the database as a last line of defence.
CREATE UNIQUE INDEX IF NOT EXISTS uq_applications_sent_url
  ON applications (url) WHERE status IN ('applied','submitted_uncertain');

CREATE TABLE IF NOT EXISTS cvs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  file_path TEXT NOT NULL,
  text TEXT NOT NULL DEFAULT '',
  is_default INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  UNIQUE (name, version)
);

CREATE TABLE IF NOT EXISTS review_queue (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  job_id INTEGER REFERENCES jobs(id),
  application_id INTEGER REFERENCES applications(id),
  title TEXT NOT NULL,
  reason TEXT NOT NULL,
  detail TEXT,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','resolved','dismissed')),
  created_at TEXT NOT NULL,
  resolved_at TEXT
);

CREATE TABLE IF NOT EXISTS audit_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  run_id TEXT,
  ts TEXT NOT NULL,
  actor TEXT NOT NULL DEFAULT 'user',
  action TEXT NOT NULL,
  detail TEXT,
  job_id INTEGER,
  application_id INTEGER
);
CREATE INDEX IF NOT EXISTS idx_audit_ts ON audit_log (ts DESC);

CREATE TABLE IF NOT EXISTS cv_documents (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  template TEXT NOT NULL DEFAULT 'modern',
  data TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
`;

const g = globalThis as unknown as { __jobpilotDb?: DatabaseSync; __jobpilotSchema?: string };

function ensureColumn(conn: DatabaseSync, table: string, column: string, ddl: string) {
  const cols = conn.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[];
  if (!cols.some((c) => c.name === column)) conn.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${ddl}`);
}

function migrate(conn: DatabaseSync) {
  ensureColumn(conn, "jobs", "dedupe_key", "TEXT");
  ensureColumn(conn, "jobs", "score_breakdown", "TEXT");
  ensureColumn(conn, "jobs", "decision_reasons", "TEXT");
  ensureColumn(conn, "jobs", "evaluated_at", "TEXT");
  ensureColumn(conn, "jobs", "run_id", "TEXT");
  ensureColumn(conn, "applications", "attempts", "INTEGER NOT NULL DEFAULT 0");
  conn.exec("CREATE UNIQUE INDEX IF NOT EXISTS uq_jobs_dedupe_key ON jobs (dedupe_key)");
  // One application per job: prevents two workflows preparing/submitting the same job.
  conn.exec("CREATE UNIQUE INDEX IF NOT EXISTS uq_applications_job ON applications (job_id) WHERE job_id IS NOT NULL");
}

export const databasePath = () => process.env.DATABASE_PATH ?? path.join(process.cwd(), "data", "jobpilot.db");

export function db(): DatabaseSync {
  if (!g.__jobpilotDb) {
    const file = databasePath();
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const conn = new DatabaseSync(file);
    conn.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;");
    g.__jobpilotDb = conn;
  }
  // The connection survives hot reloads in dev, so re-apply the (idempotent) schema when its text changes.
  if (g.__jobpilotSchema !== SCHEMA) {
    g.__jobpilotDb.exec(SCHEMA);
    migrate(g.__jobpilotDb);
    g.__jobpilotSchema = SCHEMA;
  }
  return g.__jobpilotDb;
}

/** Runs fn atomically; related writes succeed or fail together. */
export function tx<T>(fn: () => T): T {
  const c = db();
  c.exec("BEGIN IMMEDIATE");
  try {
    const r = fn();
    c.exec("COMMIT");
    return r;
  } catch (e) {
    c.exec("ROLLBACK");
    throw e;
  }
}
