import "server-only";
import { sql } from "./pg";
import { byHomeMarket, isSwedenJob } from "@/lib/engine/region";
import { SENT_STATUSES } from "@/lib/status";
import type { ApplicationStatus } from "@/lib/status";

const db = sql;

export type SubmitRow = {
  id: number;
  jobId: number | null;
  company: string;
  title: string;
  url: string;
  status: ApplicationStatus;
  matchScore: number | null;
  coverLetter: string;
  cvPath: string | null;
  attempts: number;
};

type Raw = {
  id: number;
  job_id: number | null;
  company: string;
  title: string;
  url: string;
  status: ApplicationStatus;
  match_score: number | null;
  cover_letter: string | null;
  documents_json: string | null;
  attempts: number;
};

function cvPathOf(json: string | null): string | null {
  try {
    const docs = JSON.parse(json ?? "[]") as { type?: string; path?: string }[];
    return docs.find((d) => d.type === "cv")?.path ?? null;
  } catch {
    return null;
  }
}

const toRow = (r: Raw): SubmitRow => ({
  id: r.id,
  jobId: r.job_id,
  company: r.company,
  title: r.title,
  url: r.url,
  status: r.status,
  matchScore: r.match_score,
  coverLetter: r.cover_letter ?? "",
  cvPath: cvPathOf(r.documents_json),
  attempts: r.attempts,
});

export async function getSubmitRow(id: number): Promise<SubmitRow | null> {
  const rows = await db<Raw[]>`SELECT * FROM applications WHERE user_id = current_user_id() AND id = ${id}`;
  return rows[0] ? toRow(rows[0]) : null;
}

/** Swedish jobs are submitted first, then by score. */
export async function listSubmitRows(status: ApplicationStatus): Promise<SubmitRow[]> {
  const rows = await db<(Raw & { job_location: string | null; job_source: string | null })[]>`
    SELECT a.*, j.location AS job_location, j.source AS job_source
    FROM applications a LEFT JOIN jobs j ON j.id = a.job_id AND j.user_id = a.user_id
    WHERE a.user_id = current_user_id() AND a.status = ${status}
  `;
  return rows
    .map((r) => ({ row: toRow(r), domestic: isSwedenJob({ source: r.job_source ?? "", location: r.job_location }) }))
    .sort((a, b) => byHomeMarket({ domestic: a.domestic, score: a.row.matchScore, id: -a.row.id }, { domestic: b.domestic, score: b.row.matchScore, id: -b.row.id }))
    .map((x) => x.row);
}

/** Atomic compare-and-set: only one worker can move an application into 'submitting'. */
export async function claimApplication(id: number, expectedCvPath: string | null): Promise<boolean> {
  const res = await db`
    UPDATE applications SET status = 'submitting', attempts = attempts + 1 WHERE user_id = current_user_id() AND id = ${id} AND status IN ('prepared','awaiting_approval')
      AND (documents_json::jsonb -> 0 ->> 'path') IS NOT DISTINCT FROM ${expectedCvPath}::text
  `;
  return res.count > 0;
}

export async function setApplicationStatus(id: number, status: ApplicationStatus, reason: string | null) {
  await db`UPDATE applications SET status = ${status}, status_reason = ${reason} WHERE user_id = current_user_id() AND id = ${id} AND status NOT IN ('applied', 'submitted_uncertain')`;
}

export async function recordSubmission(
  id: number,
  jobId: number | null,
  r: { status: "applied" | "submitted_uncertain"; reason: string | null; confirmationText: string | null; confirmationNumber: string | null },
) {
  await sql.begin(async (tx) => {
    await tx`
      UPDATE applications SET status = ${r.status}, status_reason = ${r.reason}, confirmation_text = ${r.confirmationText},
        confirmation_number = ${r.confirmationNumber}, submitted_at = ${new Date().toISOString()} WHERE user_id = current_user_id() AND id = ${id}
    `;
    if (jobId !== null) await tx`UPDATE jobs SET status = 'applied' WHERE user_id = current_user_id() AND id = ${jobId}`;
  });
}

/** Crash recovery: a row stuck in 'submitting' may or may not have been sent, so it is never retried. */
export async function recoverStaleSubmissions(): Promise<number> {
  const res = await db`
    UPDATE applications SET status = 'submitted_uncertain', submitted_at = ${new Date().toISOString()}, status_reason = 'Interrupted while submitting; verify manually'
    WHERE user_id = current_user_id() AND status = 'submitting'
      AND NOT EXISTS (SELECT FROM settings s CROSS JOIN LATERAL jsonb_array_elements(
        CASE WHEN s.key='assisted_queue_v1' THEN s.value::jsonb ELSE '[]'::jsonb END
      ) task WHERE s.user_id=current_user_id() AND task->>'state'='sending'
        AND task->>'id'=applications.id::text AND (task->>'until')::bigint > ${Date.now()})
  `;
  return res.count;
}

export async function listSubmittedSince(iso: string): Promise<{ company: string; title: string; verified: boolean }[]> {
  const rows = await db<{ company: string; title: string; status: string }[]>`
    SELECT company, title, status FROM applications WHERE user_id = current_user_id() AND status = ANY(${SENT_STATUSES}) AND submitted_at >= ${iso} ORDER BY submitted_at
  `;
  return rows.map((r) => ({ company: r.company, title: r.title, verified: r.status === "applied" }));
}

export async function listReviewSince(iso: string): Promise<{ company: string; reason: string }[]> {
  const rows = await db<{ title: string; reason: string }[]>`
    SELECT title, reason FROM review_queue WHERE user_id = current_user_id() AND created_at >= ${iso} GROUP BY title, reason ORDER BY MIN(id)
  `;
  return rows.map((r) => ({ company: r.title.split(" — ")[0], reason: r.reason }));
}

/** After the user resolves a review item, re-queue its application once no open items remain. */
export async function requeueAfterReview(reviewId: number): Promise<boolean> {
  const itemRows = await db`SELECT application_id, job_id FROM review_queue WHERE user_id = current_user_id() AND id = ${reviewId}`;
  const item = itemRows as unknown as { application_id: number | null; job_id: number | null }[] | undefined;
  if (!item?.[0]?.application_id) return false;
  const openRows = await db`SELECT COUNT(*)::int AS n FROM review_queue WHERE user_id = current_user_id() AND application_id = ${item[0].application_id} AND status = 'open'`;
  const open = openRows as unknown as { n: number }[];
  if ((open[0]?.n ?? 0) > 0) return false;
  const res = await db`
    UPDATE applications SET status = 'prepared', status_reason = NULL, attempts = 0 WHERE user_id = current_user_id() AND id = ${item[0].application_id} AND status = 'skipped_manual_review'
  `;
  if (res.count === 1 && item[0].job_id) await db`UPDATE jobs SET status = 'qualified' WHERE user_id = current_user_id() AND id = ${item[0].job_id}`;
  return res.count === 1;
}

export async function getLatestReport(): Promise<unknown | null> {
  const rows = await db`SELECT stats_json FROM runs WHERE user_id = current_user_id() AND trigger LIKE 'agent:%' AND stats_json IS NOT NULL ORDER BY started_at DESC LIMIT 1`;
  const typedRows = rows as unknown as { stats_json: string }[] | undefined;
  try {
    return typedRows?.[0] ? JSON.parse(typedRows[0].stats_json) : null;
  } catch {
    return null;
  }
}