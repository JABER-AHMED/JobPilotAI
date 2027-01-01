import "server-only";
import { resolveCvPdf } from "./cv-storage";
import type { AIProvider } from "@/lib/ai/provider";
import { splitList } from "@/lib/engine/normalize";
import { resolveAnswers, type Question } from "@/lib/prep/answers";
import { generateCoverLetter } from "@/lib/prep/cover-letter";
import { selectCv } from "@/lib/prep/cv";
import { validateApplication } from "@/lib/prep/validate";
import type { ApplicationStatus } from "@/lib/status";
import { getAIProvider } from "./ai";
import { sql } from "./pg";
import { getJobById } from "./jobs-repo";
import { selectJobsForApplication } from "./discovery";
import { getApplicationByJob, listCvs, setJobStatus } from "./prep-repo";
import { addReviewItem, appendAudit, getApplicationProfile, listAnswers } from "./repo";


export type PrepareOutcome = { jobId: number; applicationId: number; status: ApplicationStatus; problems: string[]; existing: boolean };

/**
 * Prepares (never submits) one application. Idempotent: a job has at most one application row.
 * AI output is validated deterministically; any doubt ends in the manual review queue.
 */
export async function prepareApplication(jobId: number, questions: Question[] = [], ai?: AIProvider | null, tailored?: {name:string;filePath:string;text:string}): Promise<PrepareOutcome> {
  const existing = await getApplicationByJob(jobId);
  if (existing) return { jobId, applicationId: existing.id, status: existing.status, problems: [], existing: true };

  const job = await getJobById(jobId);
  if (!job) throw new Error(`Job ${jobId} not found`);
  if (job.status !== "qualified") throw new Error(`Job ${jobId} is not qualified (status: ${job.status})`);

  const profile = await getApplicationProfile();
  const library = (await listAnswers()).filter((a) => a.approved);
  const sel = tailored ? {cv:{...tailored,version:1},reason:"Tailored from your selected master"} : selectCv(await listCvs(), `${job.title}\n${job.description ?? ""}`, splitList(profile.skills));
  if (ai === undefined) ai = process.env.AI_AUTO_DRAFTS === "true" ? await getAIProvider() : null;
  const letter = await generateCoverLetter(ai, job, profile);
  const answers = await resolveAnswers(questions, { profile, library, ai, job });
  const verdict = validateApplication({
    profile,
    job,
    hasCv: !!sel,
    cvFileExists: !!sel && !!(await resolveCvPdf(sel.cv.filePath)),
    coverLetter: letter.text,
    questions,
    answers,
  });

  const status: ApplicationStatus = verdict.decision === "SUBMIT" ? "prepared" : "skipped_manual_review";
  const cvLabel = sel ? `${sel.cv.name} v${sel.cv.version}` : null;
  try {
    const applicationId = await sql.begin(async (tx) => {
      const locked = await tx`SELECT id FROM jobs WHERE user_id = current_user_id() AND id = ${job.id} AND status = 'qualified' FOR UPDATE`;
      if (!locked.length) throw new Error("Job eligibility changed while preparing");
      const rows = await tx`
        INSERT INTO applications (user_id, job_id, company, title, url, source, job_external_id, status, status_reason, match_score,
           cv_version, cover_letter, answers_json, documents_json, created_at)
        VALUES (current_user_id(), ${job.id}, ${job.company}, ${job.title}, ${job.url}, ${job.source}, ${job.externalId}, ${status}, ${verdict.problems.join("; ") || null}, ${job.matchScore},
           ${cvLabel}, ${letter.text}, ${JSON.stringify(questions.map((q) => ({ question: q.text, result: answers.find((a) => a.questionId === q.id) })))}, ${JSON.stringify(sel ? [{ type: "cv", path: sel.cv.filePath, text: sel.cv.text }] : [])}, ${new Date().toISOString()})
        RETURNING id
      `;
      const id = rows[0].id;
      const log = (action: string, detail?: string) => appendAudit({ action, detail, actor: "agent", jobId: job.id, applicationId: id });
      if (sel) await log(`Selected CV ${cvLabel}`, sel.reason);
      await log("Generated cover letter", letter.source === "ai" ? `${letter.model} ${letter.prompt}` : "deterministic template");
      if (verdict.decision === "SUBMIT") await log("Validation passed", "Ready for submission");
      else {
        await log("Validation failed — manual review", verdict.problems.join("; "));
        await setJobStatus(job.id, "review");
        for (const p of verdict.problems) await addReviewItem({ title: `${job.company} — ${job.title}`, reason: p, detail: job.url, jobId: job.id, applicationId: id });
      }
      return id;
    });
    return { jobId, applicationId, status, problems: verdict.problems, existing: false };
  } catch (e) {
    const again = await getApplicationByJob(jobId);
    if (again && e instanceof Error && /UNIQUE/i.test(e.message)) return { jobId, applicationId: again.id, status: again.status, problems: [], existing: true };
    throw e;
  }
}

/** Prepares every qualified job that fits within the configured limits. */
export async function prepareQualified(questions: Question[] = []): Promise<PrepareOutcome[]> {
  const out: PrepareOutcome[] = [];
  for (const job of (await selectJobsForApplication()).selected) out.push(await prepareApplication(job.id, questions));
  return out;
}
