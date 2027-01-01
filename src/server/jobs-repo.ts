import "server-only";
import { sql } from "./pg";
import { interviewStages, stageEvent } from "./recruitment";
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

export async function jobExists(j: { url: string; dedupeKey: string; source: string; externalId?: string | null }): Promise<boolean> {
  const row = await sql`
    SELECT id FROM jobs WHERE user_id = current_user_id() AND (url = ${j.url} OR dedupe_key = ${j.dedupeKey} OR (source = ${j.source} AND external_id IS NOT NULL AND external_id = ${j.externalId ?? null})) LIMIT 1
  `;
  return row.length > 0;
}

/** Returns the new id, or null if the database rejected it as a duplicate. */
export async function insertJob(j: {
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
  publishedAt?: string | null;
}): Promise<number | null> {
  try {
    const rows = await sql`
      INSERT INTO jobs (user_id, source, external_id, url, company, title, location, employment_type, description, status, discovered_at, dedupe_key, run_id, published_at)
      VALUES (current_user_id(), ${j.source}, ${j.externalId ?? null}, ${j.url}, ${j.company}, ${j.title}, ${j.location ?? null}, ${j.employmentType ?? null}, ${j.description ?? null}, 'new', ${now()}, ${j.dedupeKey}, ${j.runId ?? null},
        CASE WHEN ${/(?:Z|[+-]\d{2}:\d{2})$/.test(j.publishedAt ?? "")} THEN ${j.publishedAt ?? null}::timestamptz
        ELSE ${j.publishedAt ?? null}::timestamp AT TIME ZONE 'Europe/Stockholm' END)
      RETURNING id
    `;
    return rows[0].id;
  } catch (e) {
    if (e instanceof Error && /unique/i.test(e.message)) return null;
    throw e;
  }
}

export async function updateJobEvaluation(id: number, e: { score: number; status: JobStatus; reasons: string[]; breakdown: ScoreComponent[] }) {
  await sql`
    UPDATE jobs SET match_score = ${e.score}, status = ${e.status}, decision_reasons = ${JSON.stringify(e.reasons)}, score_breakdown = ${JSON.stringify(e.breakdown)}, evaluated_at = ${now()} WHERE user_id = current_user_id() AND id = ${id}
  `;
}

/** Sweden first, then best score, then newest. Sorted in code so the rule lives in one place (region.ts). */
export async function listJobs(limit = 200, status?: JobStatus): Promise<JobRecord[]> {
  const rows = status
    ? await sql<JobRow[]>`SELECT * FROM jobs WHERE user_id = current_user_id() AND status = ${status}
      AND NOT EXISTS (SELECT FROM settings WHERE user_id=current_user_id() AND key='saved_job:' || jobs.id AND value='false')
      ORDER BY id DESC LIMIT 5000`
    : await sql<JobRow[]>`SELECT * FROM jobs WHERE user_id = current_user_id() ORDER BY id DESC LIMIT 5000`;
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

export async function getSentApplications(): Promise<SentApplication[]> {
  const rows = await sql<{
    company: string;
    title: string;
    url: string;
    source: string;
    job_external_id: string | null;
    submitted_at: string | null;
  }[]>`
    SELECT company, title, url, source, job_external_id, submitted_at FROM applications WHERE user_id = current_user_id() AND status = ANY(${SENT_STATUSES})
  `;
  return rows.map((r) => ({
    company: r.company,
    title: r.title,
    url: r.url,
    source: r.source,
    jobExternalId: r.job_external_id,
    submittedAt: r.submitted_at,
  }));
}

export async function getJobById(id: number): Promise<JobRecord | null> {
  const rows = await sql<JobRow[]>`SELECT * FROM jobs WHERE user_id = current_user_id() AND id = ${id}`;
  return rows[0] ? toJob(rows[0]) : null;
}

// ---------- runs ----------

export async function startRun(id: string, trigger: string) {
  await sql`INSERT INTO runs (user_id, id, trigger, started_at, status) VALUES (current_user_id(), ${id}, ${trigger}, ${now()}, 'running')`;
}

export async function finishRun(id: string, status: "completed" | "cancelled" | "failed", stats: unknown) {
  await sql`UPDATE runs SET finished_at = ${now()}, status = ${status}, stats_json = ${JSON.stringify(stats)} WHERE user_id = current_user_id() AND id = ${id}`;
}
/** Leave applications and in-progress human reviews intact. Page by ID to avoid a silent row limit. */
export async function listRescorableJobs(after: number) {
  const rows = await sql<JobRow[]>`
    SELECT j.* FROM jobs j
    WHERE j.user_id = current_user_id() AND j.id > ${after} AND j.status IN ('qualified','skipped')
      AND NOT EXISTS (SELECT 1 FROM applications a WHERE a.user_id = j.user_id AND a.job_id = j.id)
    ORDER BY j.id LIMIT 250
  `;
  return rows.map(toJob);
}

export type JobSearch = { query: string; status: string; source: string; saved: boolean; page: number; jobId?:number; recommended?:boolean; run?:string };
export const PAGE_SIZE = 20;

export async function searchJobs(filters: JobSearch) {
  const { query, status, source, saved, page, recommended = false } = filters;
  const run = filters.run ?? "";
  // Only rank qualified results. Limit the effect of feedback to six points and
  // leave the underlying match score, qualification rules and application data intact.
  const rows = await sql<(JobRow & { saved: boolean; dismissed: boolean; total: number; adjustment:number })[]>`
    WITH signals AS (
      SELECT lower(j.title) AS role, CASE WHEN s.value='true' THEN 2 ELSE -2 END AS weight
      FROM settings s JOIN jobs j ON s.user_id=j.user_id AND s.key='saved_job:' || j.id
      WHERE ${recommended} AND s.user_id=current_user_id()
      UNION ALL
      SELECT lower(a.title), 4 FROM applications a
      WHERE ${recommended} AND a.user_id=current_user_id() AND a.status='applied'
        AND EXISTS (SELECT FROM audit_log e WHERE e.user_id=a.user_id AND e.application_id=a.id
          AND e.action=${stageEvent} AND e.detail = ANY(${interviewStages}))
    ), preferences AS (
      SELECT role, greatest(-6,least(6,sum(weight)))::int AS boost FROM signals GROUP BY role
    )
    SELECT j.*, coalesce(s.value='true',false) AS saved, coalesce(s.value='false',false) AS dismissed,
      coalesce(p.boost,0) AS adjustment, count(*) OVER() AS total
    FROM jobs j LEFT JOIN settings s ON s.user_id = j.user_id AND s.key = 'saved_job:' || j.id
    LEFT JOIN preferences p ON p.role=lower(j.title)
    WHERE j.user_id = current_user_id()
      AND (${filters.jobId ?? 0}::bigint = 0 OR j.id=${filters.jobId ?? 0})
      AND (${status} = '' OR j.status = ${status})
      AND (${source} = '' OR j.source = ${source})
      AND (NOT ${saved} OR s.value='true')
      AND (${run} = '' OR j.run_id=${run})
      AND (NOT ${recommended} OR (j.status='qualified' AND s.value IS DISTINCT FROM 'false' AND NOT EXISTS
        (SELECT FROM applications a WHERE a.user_id=j.user_id AND a.job_id=j.id)))
      AND (${query} = '' OR strpos(lower(concat_ws(' ', j.title, j.company, j.location, j.description)), lower(${query})) > 0)
    ORDER BY (j.status = 'qualified') DESC, (j.match_score + coalesce(p.boost,0)) DESC NULLS LAST, (${recommended} AND coalesce(s.value='true',false)) DESC, j.id DESC
    LIMIT ${PAGE_SIZE} OFFSET ${(page - 1) * PAGE_SIZE}`;
  return { jobs: rows.map(row => ({ ...toJob(row), saved: row.saved, dismissed: row.dismissed, adjustment:row.adjustment })), total: rows[0]?.total ?? 0 };
}

export async function setJobSaved(id: number, saved: boolean | "dismiss") {
  if (!Number.isSafeInteger(id) || (typeof saved !== "boolean" && saved !== "dismiss")) return;
  if (saved) {
    await sql`INSERT INTO settings (user_id, key, value)
      SELECT user_id, 'saved_job:' || id, ${saved === true ? 'true' : 'false'} FROM jobs WHERE user_id = current_user_id() AND id = ${id}
      ON CONFLICT (user_id, key) DO UPDATE SET value=excluded.value, updated_at=now()`;
  } else {
    await sql`DELETE FROM settings WHERE user_id = current_user_id() AND key = ${"saved_job:" + id}`;
  }
}
