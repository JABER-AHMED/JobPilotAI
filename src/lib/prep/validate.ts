import { z } from "zod";
import type { ApplicationProfile } from "@/lib/schemas";
import { checkGenerated } from "./guard";
import type { AnswerResult, Question } from "./answers";

export type Verdict = { decision: "SUBMIT" | "MANUAL_REVIEW"; problems: string[] };

const email = z.string().email();

/** Final deterministic gate. Anything not provably valid goes to manual review. */
export function validateApplication(a: {
  profile: ApplicationProfile;
  job: { title: string; company: string };
  hasCv: boolean;
  cvFileExists: boolean;
  coverLetter: string | null;
  coverLetterRequired?: boolean;
  questions: Question[];
  answers: AnswerResult[];
}): Verdict {
  const p: string[] = [];
  const pr = a.profile;
  if (!pr.fullName) p.push("Name is missing");
  if (!email.safeParse(pr.email).success) p.push("Email is missing or invalid");
  if (!pr.phone) p.push("Phone is missing");
  if (!pr.location) p.push("Location is missing");
  if (!a.job.title.trim() || !a.job.company.trim()) p.push("Job title or company is missing");
  if (!a.hasCv) p.push("No CV available");
  else if (!a.cvFileExists) p.push("Selected CV file was not found on disk");

  if (a.coverLetter === null) {
    if (a.coverLetterRequired) p.push("Cover letter is required but missing");
  } else {
    const problem = checkGenerated(a.coverLetter, pr);
    if (problem) p.push(`Cover letter invalid: ${problem}`);
  }

  const byId = new Map(a.answers.map((r) => [r.questionId, r]));
  for (const q of a.questions) {
    const r = byId.get(q.id);
    if (!r) p.push(`No answer produced for "${q.text}"`);
    else if (r.status === "needs_ai") p.push(`Answer still pending for "${q.text}"`);
    else if (r.status === "unresolved") p.push(`"${q.text}": ${r.reason}`);
  }
  return { decision: p.length ? "MANUAL_REVIEW" : "SUBMIT", problems: p };
}
