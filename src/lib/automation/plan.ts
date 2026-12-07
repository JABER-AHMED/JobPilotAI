import type { AIProvider } from "@/lib/ai/provider";
import { resolveAnswers, type AnswerResult, type LibraryAnswer, type Question } from "@/lib/prep/answers";
import type { ApplicationProfile } from "@/lib/schemas";
import type { FieldAction, FormField } from "./types";

export type Plan = { actions: FieldAction[]; questions: Question[]; answers: AnswerResult[]; problems: string[] };

const COVER = /cover letter|letter of motivation|motivation letter/i;
const CV = /\b(cv|resume|résumé|curriculum)\b/i;
const FIRST = /^(first|given) name/i;
const LAST = /^(last|family) name|^surname/i;
const NAME = /^\s*(full )?name\s*\*?\s*$/i;

/**
 * Deterministic mapping of detected form fields to values. Questions are resolved by the answer policy
 * (profile / approved library only). Anything not safely answerable surfaces as a problem, never a guess.
 */
export async function planApplication(input: {
  fields: FormField[];
  profile: ApplicationProfile;
  library: LibraryAnswer[];
  ai: AIProvider | null;
  job: { title: string; company: string; description?: string | null };
  cvPath: string | null;
  coverLetter: string;
}): Promise<Plan> {
  const { fields, profile } = input;
  const actions: FieldAction[] = [];
  const questions: Question[] = [];
  const problems: string[] = [];
  const parts = profile.fullName.trim().split(/\s+/);

  for (const f of fields) {
    const label = f.label.trim();
    if (f.kind === "file") {
      if (CV.test(label) && !COVER.test(label)) {
        if (input.cvPath) actions.push({ fieldId: f.id, kind: "upload", value: input.cvPath });
        else if (f.required) problems.push("CV upload required but no CV file is available");
      } else if (f.required) problems.push(`Required document upload "${label}" cannot be provided automatically`);
      continue;
    }
    if (f.kind === "checkbox") {
      if (f.required) problems.push(`Required checkbox "${label}" (consent/declaration) needs manual review`);
      continue;
    }
    if (COVER.test(label) && (f.kind === "text" || f.kind === "textarea")) {
      actions.push({ fieldId: f.id, kind: "fill", value: input.coverLetter });
      continue;
    }
    const nameValue = FIRST.test(label) ? parts[0] : LAST.test(label) ? parts.slice(1).join(" ") : NAME.test(label) ? profile.fullName : null;
    if (nameValue !== null) {
      if (nameValue) actions.push({ fieldId: f.id, kind: "fill", value: nameValue });
      else if (f.required) problems.push(`Name field "${label}" cannot be filled from the profile`);
      continue;
    }
    questions.push({ id: f.id, text: label, required: f.required, options: f.options });
  }

  const answers = await resolveAnswers(questions, { profile, library: input.library, ai: input.ai, job: input.job });
  const kindOf = new Map(fields.map((f) => [f.id, f.kind]));
  for (const a of answers) {
    if (a.status !== "answered") continue;
    const k = kindOf.get(a.questionId);
    actions.push({ fieldId: a.questionId, kind: k === "select" || k === "radio" ? "select" : "fill", value: a.answer });
  }
  return { actions, questions, answers, problems };
}
