import "server-only";
import { sql } from "./pg";
import type { Cv } from "@/lib/prep/cv";
import type { ApplicationStatus } from "@/lib/status";

type CvRow = { id: number; name: string; version: number; file_path: string; text: string; is_default: boolean };
const toCv = (r: CvRow): Cv => ({ id: r.id, name: r.name, version: r.version, filePath: r.file_path, text: r.text, isDefault: r.is_default });

export async function listCvs(): Promise<Cv[]> {
  const rows = await sql<CvRow[]>`SELECT * FROM cvs WHERE user_id = current_user_id() ORDER BY name COLLATE "C", version DESC`;
  return rows.map(toCv);
}

export async function saveCv(c: { name: string; version: number; filePath: string; text: string; isDefault: boolean }) {
  await sql.begin(async (tx) => {
    if (c.isDefault) {
      await tx`UPDATE cvs SET is_default = false WHERE user_id = current_user_id()`;
    }
    await tx`
      INSERT INTO cvs (user_id, name, version, file_path, text, is_default, created_at)
      VALUES (current_user_id(), ${c.name}, ${c.version}, ${c.filePath}, ${c.text}, ${c.isDefault}, ${new Date().toISOString()})
      ON CONFLICT (user_id, name, version) DO UPDATE SET file_path = EXCLUDED.file_path, text = EXCLUDED.text, is_default = EXCLUDED.is_default
    `;
  });
}

export async function deleteCv(id: number) {
  await sql`DELETE FROM cvs WHERE user_id = current_user_id() AND id = ${id}`;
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

export async function listApplications(limit = 100, pinned: number[] = []): Promise<ApplicationRecord[]> {
  const rows = await sql<AppRow[]>`SELECT * FROM applications WHERE user_id = current_user_id() ORDER BY (id = ANY(${pinned}::bigint[])) DESC, id DESC LIMIT ${limit}`;
  return rows.map(toApp);
}

export async function getApplicationByJob(jobId: number): Promise<ApplicationRecord | null> {
  const rows = await sql<AppRow[]>`SELECT * FROM applications WHERE user_id = current_user_id() AND job_id = ${jobId}`;
  return rows[0] ? toApp(rows[0]) : null;
}

export async function setJobStatus(id: number, status: string) {
  await sql`UPDATE jobs SET status = ${status} WHERE user_id = current_user_id() AND id = ${id}`;
}