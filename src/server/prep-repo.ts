import "server-only";
import { db } from "./db";
import type { Cv } from "@/lib/prep/cv";
import type { ApplicationStatus } from "@/lib/status";

type CvRow = { id: number; name: string; version: number; file_path: string; text: string; is_default: number };
const toCv = (r: CvRow): Cv => ({ id: r.id, name: r.name, version: r.version, filePath: r.file_path, text: r.text, isDefault: r.is_default === 1 });

export function listCvs(): Cv[] {
  return (db().prepare("SELECT * FROM cvs ORDER BY name COLLATE NOCASE, version DESC").all() as CvRow[]).map(toCv);
}

export function saveCv(c: { name: string; version: number; filePath: string; text: string; isDefault: boolean }) {
  const d = db();
  d.exec("BEGIN IMMEDIATE");
  try {
    if (c.isDefault) d.exec("UPDATE cvs SET is_default = 0");
    d.prepare(
      `INSERT INTO cvs (name, version, file_path, text, is_default, created_at) VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(name, version) DO UPDATE SET file_path = excluded.file_path, text = excluded.text, is_default = excluded.is_default`,
    ).run(c.name, c.version, c.filePath, c.text, c.isDefault ? 1 : 0, new Date().toISOString());
    d.exec("COMMIT");
  } catch (e) {
    d.exec("ROLLBACK");
    throw e;
  }
}

export function deleteCv(id: number) {
  db().prepare("DELETE FROM cvs WHERE id = ?").run(id);
}

export type ApplicationRecord = {
  id: number;
  jobId: number | null;
  company: string;
  title: string;
  url: string;
  status: ApplicationStatus;
  statusReason: string | null;
  matchScore: number | null;
  cvVersion: string | null;
  coverLetter: string | null;
  answers: unknown[];
  submittedAt: string | null;
  createdAt: string;
};

type AppRow = {
  id: number;
  job_id: number | null;
  company: string;
  title: string;
  url: string;
  status: ApplicationStatus;
  status_reason: string | null;
  match_score: number | null;
  cv_version: string | null;
  cover_letter: string | null;
  answers_json: string | null;
  submitted_at: string | null;
  created_at: string;
};

function toApp(r: AppRow): ApplicationRecord {
  let answers: unknown[] = [];
  try {
    answers = r.answers_json ? (JSON.parse(r.answers_json) as unknown[]) : [];
  } catch {}
  return {
    id: r.id,
    jobId: r.job_id,
    company: r.company,
    title: r.title,
    url: r.url,
    status: r.status,
    statusReason: r.status_reason,
    matchScore: r.match_score,
    cvVersion: r.cv_version,
    coverLetter: r.cover_letter,
    answers,
    submittedAt: r.submitted_at,
    createdAt: r.created_at,
  };
}

export function listApplications(limit = 100): ApplicationRecord[] {
  return (db().prepare("SELECT * FROM applications ORDER BY id DESC LIMIT ?").all(limit) as AppRow[]).map(toApp);
}

export function getApplicationByJob(jobId: number): ApplicationRecord | null {
  const r = db().prepare("SELECT * FROM applications WHERE job_id = ?").get(jobId) as AppRow | undefined;
  return r ? toApp(r) : null;
}

export function setJobStatus(id: number, status: string) {
  db().prepare("UPDATE jobs SET status = ? WHERE id = ?").run(status, id);
}
