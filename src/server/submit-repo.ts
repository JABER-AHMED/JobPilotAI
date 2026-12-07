import "server-only";
import { db } from "./db";
import { byHomeMarket, isSwedenJob } from "@/lib/engine/region";
import type { ApplicationStatus } from "@/lib/status";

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

export function getSubmitRow(id: number): SubmitRow | null {
  const r = db().prepare("SELECT * FROM applications WHERE id = ?").get(id) as Raw | undefined;
  return r ? toRow(r) : null;
}

/** Swedish jobs are submitted first, then by score. */
export function listSubmitRows(status: ApplicationStatus): SubmitRow[] {
  const rows = db()
    .prepare("SELECT a.*, j.location AS job_location, j.source AS job_source FROM applications a LEFT JOIN jobs j ON j.id = a.job_id WHERE a.status = ?")
    .all(status) as (Raw & { job_location: string | null; job_source: string | null })[];
  return rows
    .map((r) => ({ row: toRow(r), domestic: isSwedenJob({ source: r.job_source ?? "", location: r.job_location }) }))
    .sort((a, b) => byHomeMarket({ domestic: a.domestic, score: a.row.matchScore, id: -a.row.id }, { domestic: b.domestic, score: b.row.matchScore, id: -b.row.id }))
    .map((x) => x.row);
}

/** Atomic compare-and-set: only one worker can move an application into 'submitting'. */
export function claimApplication(id: number): boolean {
  const res = db()
    .prepare("UPDATE applications SET status = 'submitting', attempts = attempts + 1 WHERE id = ? AND status IN ('prepared','awaiting_approval')")
    .run(id);
  return Number(res.changes) === 1;
}

export function setApplicationStatus(id: number, status: ApplicationStatus, reason: string | null) {
  db().prepare("UPDATE applications SET status = ?, status_reason = ? WHERE id = ?").run(status, reason, id);
}

export function recordSubmission(
  id: number,
  jobId: number | null,
  r: { status: "applied" | "submitted_uncertain"; reason: string | null; confirmationText: string | null; confirmationNumber: string | null },
) {
  const d = db();
  d.exec("BEGIN IMMEDIATE");
  try {
    d.prepare(
      "UPDATE applications SET status = ?, status_reason = ?, confirmation_text = ?, confirmation_number = ?, submitted_at = ? WHERE id = ?",
    ).run(r.status, r.reason, r.confirmationText, r.confirmationNumber, new Date().toISOString(), id);
    if (jobId !== null) d.prepare("UPDATE jobs SET status = 'applied' WHERE id = ?").run(jobId);
    d.exec("COMMIT");
  } catch (e) {
    d.exec("ROLLBACK");
    throw e;
  }
}

/** Crash recovery: a row stuck in 'submitting' may or may not have been sent, so it is never retried. */
export function recoverStaleSubmissions(): number {
  const res = db()
    .prepare(
      `UPDATE applications SET status = 'submitted_uncertain', submitted_at = ?, status_reason = 'Interrupted while submitting; verify manually'
       WHERE status = 'submitting'`,
    )
    .run(new Date().toISOString());
  return Number(res.changes);
}

export function listSubmittedSince(iso: string): { company: string; title: string; verified: boolean }[] {
  const rows = db()
    .prepare("SELECT company, title, status FROM applications WHERE status IN ('applied','submitted_uncertain') AND submitted_at >= ? ORDER BY submitted_at")
    .all(iso) as { company: string; title: string; status: string }[];
  return rows.map((r) => ({ company: r.company, title: r.title, verified: r.status === "applied" }));
}

export function listReviewSince(iso: string): { company: string; reason: string }[] {
  const rows = db()
    .prepare("SELECT DISTINCT title, reason FROM review_queue WHERE created_at >= ? ORDER BY id")
    .all(iso) as { title: string; reason: string }[];
  return rows.map((r) => ({ company: r.title.split(" — ")[0], reason: r.reason }));
}

/** After the user resolves a review item, re-queue its application once no open items remain. */
export function requeueAfterReview(reviewId: number): boolean {
  const d = db();
  const item = d.prepare("SELECT application_id, job_id FROM review_queue WHERE id = ?").get(reviewId) as
    | { application_id: number | null; job_id: number | null }
    | undefined;
  if (!item?.application_id) return false;
  const open = d.prepare("SELECT COUNT(*) AS n FROM review_queue WHERE application_id = ? AND status = 'open'").get(item.application_id) as { n: number };
  if (open.n > 0) return false;
  const res = d
    .prepare("UPDATE applications SET status = 'prepared', status_reason = NULL, attempts = 0 WHERE id = ? AND status = 'skipped_manual_review'")
    .run(item.application_id);
  if (Number(res.changes) === 1 && item.job_id) d.prepare("UPDATE jobs SET status = 'qualified' WHERE id = ?").run(item.job_id);
  return Number(res.changes) === 1;
}

export function getLatestReport(): unknown | null {
  const r = db().prepare("SELECT stats_json FROM runs WHERE trigger LIKE 'agent:%' AND stats_json IS NOT NULL ORDER BY started_at DESC LIMIT 1").get() as
    | { stats_json: string }
    | undefined;
  try {
    return r ? JSON.parse(r.stats_json) : null;
  } catch {
    return null;
  }
}
