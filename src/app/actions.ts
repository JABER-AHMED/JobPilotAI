"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { confirmApplied, recordStage, selectApplicationCv } from "@/server/recruitment";
import { setJobSaved, getJobById } from "@/server/jobs-repo";
import { tailorCv } from "@/lib/cv/tailor";
import { saveCvPdf } from "@/server/cv-storage";
import { z } from "zod";
import { emptyCv, cvDataSchema } from "@/lib/cv/schema";
import { TEMPLATE_IDS } from "@/lib/cv/templates";
import { createCvDoc, deleteCvDoc, getCvDoc, updateCvDoc } from "@/server/cv-docs-repo";
import { publishCv } from "@/server/cv-pdf";
import { isHttpUrl } from "@/lib/engine/normalize";
import { refreshMatches, ingestManualJob, runDiscovery, type DiscoveryResult } from "@/server/discovery";
import { deleteCv } from "@/server/prep-repo";
import { prepareApplication, prepareQualified } from "@/server/prepare";
import { approveAndSubmit, runAgent, type AgentRunResult } from "@/server/agent";
import { getAutomation } from "@/server/automation";
import { requeueAfterReview } from "@/server/submit-repo";
import {
  applicationProfileSchema,
  automationSettingsSchema,
  reusableAnswerSchema,
} from "@/lib/schemas";
import type { FormState } from "@/lib/form-state";
import {
  appendAudit,
  putSetting,
  createAnswer,
  deleteAnswer,
  resolveReviewItem,
  saveApplicationProfile,
  saveAutomationSettings,
  setAnswerApproved,
  updateAgentControl,
  updateAnswer,
  getAgentControl,
  getApplicationProfile,
  getAutomationSettings,
} from "@/server/repo";


const refresh = () => revalidatePath("/", "layout");

function fieldErrors(issues: { path: PropertyKey[]; message: string }[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const i of issues) out[String(i.path[0] ?? "form")] ??= i.message;
  return out;
}

function formToObject(fd: FormData): Record<string, FormDataEntryValue> {
  return Object.fromEntries(fd.entries());
}

export async function saveProfileAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const parsed = applicationProfileSchema.safeParse(formToObject(fd));
  if (!parsed.success) return { ok: false, errors: fieldErrors(parsed.error.issues), message: "Please fix the highlighted fields." };
  await saveApplicationProfile(parsed.data);
  await appendAudit({ action: "Application profile updated" });
  return refreshAfterSave("Profile saved.");
}

export async function saveAutomationAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const raw = formToObject(fd);
  const parsed = automationSettingsSchema.safeParse({
    ...raw,
    disabledSources: ["jobtech", "arbeitnow", "remotive"].filter(id => !fd.getAll("sources").includes(id)),
    scheduleEnabled: fd.get("scheduleEnabled") === "on",
    weekdaysOnly: fd.get("weekdaysOnly") === "on",
  });
  if (!parsed.success) return { ok: false, errors: fieldErrors(parsed.error.issues), message: "Please fix the highlighted fields." };
  if (parsed.data.maxPerDay > parsed.data.maxPerWeek)
    return { ok: false, errors: { maxPerDay: "Daily limit cannot exceed the weekly limit" }, message: "Please fix the highlighted fields." };
  await saveAutomationSettings(parsed.data);
  await appendAudit({
    action: "Automation settings updated",
    detail: `mode=${parsed.data.mode}, day=${parsed.data.maxPerDay}, week=${parsed.data.maxPerWeek}, minScore=${parsed.data.minMatchScore}`,
  });
  return refreshAfterSave("Settings saved.");
}

export async function setModeAction(mode: string): Promise<void> {
  if (process.env.VERCEL === "1") return;
  const current = await getAutomationSettings();
  const parsed = automationSettingsSchema.safeParse({ ...current, mode });
  if (!parsed.success || current.mode === parsed.data.mode) return;
  await saveAutomationSettings(parsed.data);
  await appendAudit({ action: "Automation mode changed", detail: `${current.mode} → ${parsed.data.mode}` });
  refresh();
}

export async function agentControlAction(command: "pause_all" | "resume_all" | "pause" | "resume" | "cancel"): Promise<void> {
  switch (command) {
    case "pause_all":
      await updateAgentControl({ allPaused: true });
      await appendAudit({ action: "PAUSE ALL APPLICATIONS engaged" });
      break;
    case "resume_all":
      await updateAgentControl({ allPaused: false });
      await appendAudit({ action: "Pause-all released" });
      break;
    case "pause":
      await updateAgentControl({ status: "paused" });
      await appendAudit({ action: "Agent paused" });
      break;
    case "resume":
      await updateAgentControl({ status: "idle", cancelRequested: false });
      await appendAudit({ action: "Agent resumed" });
      break;
    case "cancel":
      const ctrl = await getAgentControl();
      await updateAgentControl({ cancelRequested: true, status: ctrl.status === "paused" ? "paused" : "idle" });
      await appendAudit({ action: "Current run cancelled" });
      break;
  }
  refresh();
}

export async function saveAnswerAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const parsed = reusableAnswerSchema.safeParse(formToObject(fd));
  if (!parsed.success) return { ok: false, errors: fieldErrors(parsed.error.issues), message: "Please fix the highlighted fields." };
  const id = Number(fd.get("id") || 0);
  if (id) await updateAnswer(id, parsed.data);
  else await createAnswer(parsed.data);
  await appendAudit({ action: id ? "Reusable answer updated" : "Reusable answer created", detail: parsed.data.question });
  refresh();
  return { ok: true, message: "Answer saved." };
}

export async function deleteAnswerAction(id: number): Promise<void> {
  await deleteAnswer(id);
  await appendAudit({ action: "Reusable answer deleted", detail: `id=${id}` });
  refresh();
}

export async function toggleAnswerApprovalAction(id: number, approved: boolean): Promise<void> {
  await setAnswerApproved(id, approved);
  await appendAudit({ action: approved ? "Reusable answer approved" : "Reusable answer approval revoked", detail: `id=${id}` });
  refresh();
}

export async function resolveReviewAction(id: number, status: "resolved" | "dismissed"): Promise<void> {
  await resolveReviewItem(id, status);
  await appendAudit({ action: `Review item ${status}`, detail: `id=${id}` });
  if (status === "resolved" && await requeueAfterReview(id)) await appendAudit({ action: "Application re-queued after manual review", detail: `review=${id}` });
  refresh();
}

async function refreshAfterSave(message: string) {
  const result = await refreshMatches();
  refresh();
  return { ok: true, message: `${message} ${result.checked} jobs checked · ${result.promoted} newly qualified · ${result.removed} no longer qualified.` };
}

export async function refreshMatchesAction(preview: boolean) {
  const result = await refreshMatches(preview !== false);
  if (preview === false) refresh();
  return result;
}

export async function runDiscoveryAction(): Promise<DiscoveryResult> {
  const result = await runDiscovery({ trigger: "manual" });
  refresh();
  return result;
}

const manualJobSchema = z.object({
  url: z.string().trim().refine(isHttpUrl, "Enter a valid http(s) URL"),
  company: z.string().trim().min(1, "Company is required").max(200),
  title: z.string().trim().min(1, "Title is required").max(300),
  location: z.string().trim().max(200).default(""),
  employmentType: z.string().trim().max(100).default(""),
  description: z.string().trim().min(1, "Paste the full job description").max(50000),
});

export async function addManualJobAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const parsed = manualJobSchema.safeParse(formToObject(fd));
  if (!parsed.success) return { ok: false, errors: fieldErrors(parsed.error.issues), message: "Please fix the highlighted fields." };
  const out = await ingestManualJob(parsed.data);
  refresh();
  if (out.kind === "invalid") return { ok: false, message: out.message };
  if (out.kind === "duplicate") return { ok: false, message: `Not added: ${out.message}.` };
  return { ok: true, message: `Added — score ${out.score}, status: ${out.status}.` };
}

const cvSchema = z.object({
  name: z.string().trim().min(1, "Name is required").max(100),
  version: z.coerce.number().int().min(1).max(999),
  text: z.string().trim().max(50000).default(""),
});

export async function saveCvAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const parsed = cvSchema.safeParse(formToObject(fd));
  if (!parsed.success) return { ok: false, errors: fieldErrors(parsed.error.issues), message: "Please fix the highlighted fields." };
  const file = fd.get("file");
  const maxMB = process.env.VERCEL === "1" ? 4 : 5;
  if (!(file instanceof File) || !file.size || file.size > maxMB * 1024 * 1024)
    return { ok: false, message: `Choose a PDF up to ${maxMB} MB.` };
  const pdf = Buffer.from(await file.arrayBuffer());
  if (pdf.subarray(0, 5).toString() !== "%PDF-") return { ok: false, message: "Choose a valid PDF." };
  await saveCvPdf(pdf, { ...parsed.data, isDefault: fd.get("isDefault") === "on" });
  await appendAudit({ action: "CV saved", detail: `${parsed.data.name} v${parsed.data.version}` });
  refresh();
  return { ok: true, message: "CV saved." };
}

export async function deleteCvAction(id: number): Promise<void> {
  await deleteCv(id);
  await appendAudit({ action: "CV deleted", detail: `id=${id}` });
  refresh();
}

export async function prepareApplicationsAction(): Promise<{ prepared: number; review: number; existing: number }> {
  const res = await prepareQualified();
  refresh();
  return {
    prepared: res.filter((r) => !r.existing && r.status === "prepared").length,
    review: res.filter((r) => !r.existing && r.status === "skipped_manual_review").length,
    existing: res.filter((r) => r.existing).length,
  };
}

export async function runAgentAction(): Promise<AgentRunResult> {
  const res = await runAgent({ trigger: "manual", automation: getAutomation() });
  refresh();
  return res;
}

// ---- CV builder ----

const cvDocSchema = z.object({
  name: z.string().trim().min(1, "Give the CV a name").max(80),
  template: z.enum(TEMPLATE_IDS),
  data: cvDataSchema,
});

/** Creates a CV pre-filled from the application profile, then opens the editor. */
export async function createCvDocAction(fd: FormData): Promise<void> {
  const parsed = z
    .object({ name: z.string().trim().min(1).max(80).catch("My CV"), template: z.enum(TEMPLATE_IDS).catch("modern") })
    .parse({ name: fd.get("name"), template: fd.get("template") });
  const p = await getApplicationProfile();
  const data = emptyCv();
  data.basics = {
    ...data.basics,
    fullName: p.fullName ?? "",
    email: p.email ?? "",
    phone: p.phone ?? "",
    location: p.location ?? "",
    links: [
      { label: "LinkedIn", url: p.linkedin ?? "" },
      { label: "GitHub", url: p.github ?? "" },
      { label: "Portfolio", url: p.portfolio ?? "" },
    ].filter((l) => l.url),
  };
  if (p.skills) data.skills = [{ group: "Skills", items: p.skills.replace(/\n/g, ", ") }];
  const id = await createCvDoc(parsed.name, parsed.template, data);
  await appendAudit({ action: "CV document created", detail: parsed.name });
  refresh();
  redirect(`/cv-builder/${id}`);
}

export async function duplicateCvDocAction(id: number): Promise<void> {
  const doc = await getCvDoc(id);
  if (!doc) return;
  const newId = await createCvDoc(`${doc.name} (copy)`.slice(0, 80), doc.template, doc.data);
  refresh();
  redirect(`/cv-builder/${newId}`);
}

export async function deleteCvDocAction(id: number): Promise<void> {
  await deleteCvDoc(id);
  await appendAudit({ action: "CV document deleted", detail: `id=${id}` });
  refresh();
}

export async function saveCvDocAction(id: number, input: unknown): Promise<{ ok: boolean; message: string }> {
  const parsed = cvDocSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? "Invalid CV data." };
  if (!await updateCvDoc(id, parsed.data)) return { ok: false, message: "This CV no longer exists." };
  refresh();
  return { ok: true, message: "Saved." };
}

/** Generates the PDF and registers it in Settings → CVs so the agent can attach it to applications. */
export async function publishCvDocAction(id: number, makeDefault: boolean): Promise<{ ok: boolean; message: string }> {
  const doc = await getCvDoc(id);
  if (!doc) return { ok: false, message: "This CV no longer exists." };
  try {
    const { version } = await publishCv(doc, makeDefault);
    await appendAudit({ action: "CV published", detail: `${doc.name} v${version}${makeDefault ? " (default)" : ""}` });
    refresh();
    return { ok: true, message: `Published as "${doc.name}" v${version}. The agent can now attach it.` };
  } catch (e) {
    return { ok: false, message: `Could not generate the PDF: ${e instanceof Error ? e.message.split("\n")[0] : "unknown error"}` };
  }
}

export async function approveApplicationAction(id: number): Promise<{ ok: boolean; message: string }> {
  const r = await approveAndSubmit(id, getAutomation());
  refresh();
  return { ok: r.outcome === "applied" || r.outcome === "uncertain", message: `${r.outcome}: ${r.detail}` };
}
export async function saveJobAction(id: number, saved: boolean | "dismiss") {
  await setJobSaved(id, saved);
  revalidatePath("/jobs");
}

export async function tailorCvAction(jobId: number, fd: FormData) {
  const [job, master] = await Promise.all([getJobById(jobId), getCvDoc(Number(fd.get("doc")))]);
  if (!job || !master) return;
  const { data } = tailorCv(master.data, job.title + "\n" + (job.description ?? ""));
  const name = `${job.company} · ${job.title}`.slice(0, 80);
  const id = await createCvDoc(name, master.template, data);
  await putSetting(`tailored_job:${id}`, job.id);
  await appendAudit({ action: "Tailored CV draft created", jobId, detail: `${master.name} → ${name}` });
  refresh();
  redirect(`/cv-builder/${id}?job=${job.id}`);
}

export async function recordStageAction(id: number, fd: FormData) {
  await recordStage(id, fd.get("stage"));
  refresh();
}

export async function confirmAppliedAction(id: number, fd: FormData) {
  if (fd.get("confirmed") === "on") await confirmApplied(id);
  refresh();
}

export async function selectApplicationCvAction(id: number, fd: FormData) {
  const cvId = Number(fd.get("cv"));
  if (Number.isSafeInteger(cvId) && cvId > 0) await selectApplicationCv(id, cvId);
  refresh();
}

export async function prepareJobAction(jobId: number) {
  const result = await prepareApplication(jobId);
  refresh();
  redirect(`/applications#app-${result.applicationId}`);
}
