"use server";

import { suggestEdits } from "@/lib/cv/rewrite";
import { prepareInterview } from "@/lib/prep/interview";
import { sql } from "@/server/pg";
import { analyzeMatch } from "@/lib/engine/analysis";
import { getAIProvider } from "@/server/ai";
import { getCvDoc } from "@/server/cv-docs-repo";
import { getJobById } from "@/server/jobs-repo";
import { getApplicationProfile } from "@/server/repo";

export async function analyzeJobAction(jobId: number, docId: number, useAI: boolean) {
  if (!Number.isSafeInteger(jobId) || !Number.isSafeInteger(docId)) return null;
  const [job, cv, profile] = await Promise.all([getJobById(jobId), docId ? getCvDoc(docId) : null, getApplicationProfile()]);
  if (!job || (docId && !cv)) return null;
  return analyzeMatch(job.description ?? "", profile, cv?.data, useAI === true ? await getAIProvider() : null);
}


export async function rewriteAction(jobId: number, id: number, useAI: boolean) {
  if (!Number.isSafeInteger(jobId) || !Number.isSafeInteger(id)) return null;
  const [job, doc] = await Promise.all([getJobById(jobId), getCvDoc(id)]);
  if (!job || !doc) return null;
  return suggestEdits(doc.data, job.description ?? "", useAI === true ? await getAIProvider() : null);
}

export async function interviewAction(id: number, useAI: boolean) {
  if (!Number.isSafeInteger(id)) return null;
  const [app] = await sql<{description:string|null; snapshot:string|null}[]>`
    SELECT j.description, a.documents_json::jsonb -> 0 ->> 'text' AS snapshot
    FROM applications a JOIN jobs j ON j.id = a.job_id AND j.user_id = a.user_id
    WHERE a.user_id = current_user_id() AND a.id = ${id} AND a.status = 'applied'`;
  if (!app?.description || !app.snapshot) return null;
  const profile = await getApplicationProfile();
  const cv = app.snapshot.split(/\r?\n/).filter(line => !profile.fullName || !line.toLowerCase().includes(profile.fullName.toLowerCase())).join("\n");
  return prepareInterview(app.description, cv, useAI === true ? await getAIProvider() : null);
}
