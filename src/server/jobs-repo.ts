import "server-only";
import { db } from "./db";
import { SENT_STATUSES } from "@/lib/status";
import { byHomeMarket, isSwedenJob } from "@/lib/engine/region";
import type { JobStatus, ScoreComponent } from "@/lib/engine/types";

const now = () => new Date().toISOString();

export type JobRecord = {
  id: number;
  source: string;
  externalId: string | null;
  url: string;
  company: string;
  title: string;
  location: string | null;
  employmentType: string | null;
  description: string | null;
  matchScore: number | null;
  status: JobStatus;
  reasons: string[];
  breakdown: ScoreComponent[];
  discoveredAt: string;
};

type JobRow = {
  id: number;
  source: string;
  external_id: string | null;
  url: string;
  company: string;
  title: string;
  location: string | null;
  employment_type: string | null;
  description: string | null;
  match_score: number | null;
  status: JobStatus;
  decision_reasons: string | null;
  score_breakdown: string | null;
  discovered_at: string;
};

function parseJson<T>(s: string | null, fallback: T): T {
  if (!s) return fallback;
  try {
    return JSON.parse(s) as T;
  } catch {
    return fallback;
  }
}

const toJob = (r: JobRow): JobRecord => ({
  id: r.id,
  source: r.source,
  externalId: r.external_id,
  url: r.url,
  company: r.company,
  title: r.title,
  location: r.location,
  employmentType: r.employment_type,
  description: r.description,
  matchScore: r.match_score,
  status: r.status,
  reasons: parseJson<string[]>(r.decision_reasons, []),
  breakdown: parseJson<ScoreComponent[]>(r.score_breakdown, []),
  discoveredAt: r.discovered_at,
});

export function jobExists(j: { url: string; dedupeKey: string; source: string; externalId?: string | null }): boolean {
  const row = db()
    .prepare(
      `SELECT id FROM jobs WHERE url = ? OR dedupe_key = ? OR (source = ? AND external_id IS NOT NULL AND external_id = ?) LIMIT 1`,
    )
    .get(j.url, j.dedupeKey, j.source, j.externalId ?? null);
  return !!row;
}

/** Returns the new id, or null if the database rejected it as a duplicate. */
export function insertJob(j: {
  source: string;
  externalId?: string | null;
  url: string;
  company: string;
  title: string;
  location?: string | null;
  employmentType?: string | null;
  description?: string | null;
  dedupeKey: string;
  runId?: string;
}): number | null {
  try {
    const res = db()
      .prepare(
        `INSERT INTO jobs (source, external_id, url, company, title, location, employment_type, description, status, discovered_at, dedupe_key, run_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'new', ?, ?, ?)`,
      )
      .run(
        j.source,
        j.externalId ?? null,
        j.url,
        j.company,
        j.title,
        j.location ?? null,
        j.employmentType ?? null,
        j.description ?? null,
        now(),
        j.dedupeKey,
        j.runId ?? null,
      );
    return Number(res.lastInsertRowid);
  } catch (e) {
    if (e instanceof Error && /UNIQUE/i.test(e.message)) return null;
    throw e;
  }
}

export function updateJobEvaluation(id: number, e: { score: number; status: JobStatus; reasons: string[]; breakdown: ScoreComponent[] }) {
  db()
    .prepare(`UPDATE jobs SET match_score = ?, status = ?, decision_reasons = ?, score_breakdown = ?, evaluated_at = ? WHERE id = ?`)
    .run(e.score, e.status, JSON.stringify(e.reasons), JSON.stringify(e.breakdown), now(), id);
}

/** Sweden first, then best score, then newest. Sorted in code so the rule lives in one place (region.ts). */
export function listJobs(limit = 200, status?: JobStatus): JobRecord[] {
  const rows = (
    status
      ? db().prepare("SELECT * FROM jobs WHERE status = ? ORDER BY id DESC LIMIT 5000").all(status)
      : db().prepare("SELECT * FROM jobs ORDER BY id DESC LIMIT 5000").all()
  ) as JobRow[];
  return rows
    .map(toJob)
    .sort((a, b) => byHomeMarket({ domestic: isSwedenJob(a), score: a.matchScore, id: a.id }, { domestic: isSwedenJob(b), score: b.matchScore, id: b.id }))
    .slice(0, limit);
}

export type SentApplication = {
  company: string;
  title: string;
  url: string;
  source: string;
  jobExternalId: string | null;
  submittedAt: string | null;
};

export function getSentApplications(): SentApplication[] {
  const ph = SENT_STATUSES.map(() => "?").join(",");
  const rows = db()
    .prepare(`SELECT company, title, url, source, job_external_id, submitted_at FROM applications WHERE status IN (${ph})`)
    .all(...SENT_STATUSES) as {
    company: string;
    title: string;
    url: string;
    source: string;
    job_external_id: string | null;
    submitted_at: string | null;
  }[];
  return rows.map((r) => ({
    company: r.company,
    title: r.title,
    url: r.url,
    source: r.source,
    jobExternalId: r.job_external_id,
    submittedAt: r.submitted_at,
  }));
}

export function getJobById(id: number): JobRecord | null {
  const r = db().prepare("SELECT * FROM jobs WHERE id = ?").get(id) as JobRow | undefined;
  return r ? toJob(r) : null;
}

// ---------- runs ----------

export function startRun(id: string, trigger: string) {
  db().prepare("INSERT INTO runs (id, trigger, started_at, status) VALUES (?, ?, ?, 'running')").run(id, trigger, now());
}

export function finishRun(id: string, status: "completed" | "cancelled" | "failed", stats: unknown) {
  db().prepare("UPDATE runs SET finished_at = ?, status = ?, stats_json = ? WHERE id = ?").run(now(), status, JSON.stringify(stats), id);
}
