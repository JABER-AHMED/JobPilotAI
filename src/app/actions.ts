"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { emptyCv, cvDataSchema } from "@/lib/cv/schema";
import { TEMPLATE_IDS } from "@/lib/cv/templates";
import { createCvDoc, deleteCvDoc, getCvDoc, updateCvDoc } from "@/server/cv-docs-repo";
import { publishCv } from "@/server/cv-pdf";
import { isHttpUrl } from "@/lib/engine/normalize";
import { ingestManualJob, runDiscovery, type DiscoveryResult } from "@/server/discovery";
import { deleteCv, saveCv } from "@/server/prep-repo";
import { prepareQualified } from "@/server/prepare";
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

// NOTE: single-user personal installation: there is no authentication layer yet.
// Add an auth check here before exposing this app beyond localhost.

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
  saveApplicationProfile(parsed.data);
  appendAudit({ action: "Application profile updated" });
  refresh();
  return { ok: true, message: "Profile saved." };
}

export async function saveAutomationAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const raw = formToObject(fd);
  const parsed = automationSettingsSchema.safeParse({
    ...raw,
    scheduleEnabled: fd.get("scheduleEnabled") === "on",
    weekdaysOnly: fd.get("weekdaysOnly") === "on",
  });
  if (!parsed.success) return { ok: false, errors: fieldErrors(parsed.error.issues), message: "Please fix the highlighted fields." };
  if (parsed.data.maxPerDay > parsed.data.maxPerWeek)
    return { ok: false, errors: { maxPerDay: "Daily limit cannot exceed the weekly limit" }, message: "Please fix the highlighted fields." };
  saveAutomationSettings(parsed.data);
  appendAudit({
    action: "Automation settings updated",
    detail: `mode=${parsed.data.mode}, day=${parsed.data.maxPerDay}, week=${parsed.data.maxPerWeek}, minScore=${parsed.data.minMatchScore}`,
  });
  refresh();
  return { ok: true, message: "Settings saved." };
}

export async function setModeAction(mode: string): Promise<void> {
  const current = getAutomationSettings();
  const parsed = automationSettingsSchema.safeParse({ ...current, mode });
  if (!parsed.success || current.mode === parsed.data.mode) return;
  saveAutomationSettings(parsed.data);
  appendAudit({ action: "Automation mode changed", detail: `${current.mode} → ${parsed.data.mode}` });
  refresh();
}

export async function agentControlAction(command: "pause_all" | "resume_all" | "pause" | "resume" | "cancel"): Promise<void> {
  switch (command) {
    case "pause_all":
      updateAgentControl({ allPaused: true });
      appendAudit({ action: "PAUSE ALL APPLICATIONS engaged" });
      break;
    case "resume_all":
      updateAgentControl({ allPaused: false });
      appendAudit({ action: "Pause-all released" });
      break;
    case "pause":
      updateAgentControl({ status: "paused" });
      appendAudit({ action: "Agent paused" });
      break;
    case "resume":
      updateAgentControl({ status: "idle", cancelRequested: false });
      appendAudit({ action: "Agent resumed" });
      break;
    case "cancel":
      updateAgentControl({ cancelRequested: true, status: getAgentControl().status === "paused" ? "paused" : "idle" });
      appendAudit({ action: "Current run cancelled" });
      break;
  }
  refresh();
}

export async function saveAnswerAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const parsed = reusableAnswerSchema.safeParse(formToObject(fd));
  if (!parsed.success) return { ok: false, errors: fieldErrors(parsed.error.issues), message: "Please fix the highlighted fields." };
  const id = Number(fd.get("id") || 0);
  if (id) updateAnswer(id, parsed.data);
  else createAnswer(parsed.data);
  appendAudit({ action: id ? "Reusable answer updated" : "Reusable answer created", detail: parsed.data.question });
  refresh();
  return { ok: true, message: "Answer saved." };
}

export async function deleteAnswerAction(id: number): Promise<void> {
  deleteAnswer(id);
  appendAudit({ action: "Reusable answer deleted", detail: `id=${id}` });
  refresh();
}

export async function toggleAnswerApprovalAction(id: number, approved: boolean): Promise<void> {
  setAnswerApproved(id, approved);
  appendAudit({ action: approved ? "Reusable answer approved" : "Reusable answer approval revoked", detail: `id=${id}` });
  refresh();
}

export async function resolveReviewAction(id: number, status: "resolved" | "dismissed"): Promise<void> {
  resolveReviewItem(id, status);
  appendAudit({ action: `Review item ${status}`, detail: `id=${id}` });
  if (status === "resolved" && requeueAfterReview(id)) appendAudit({ action: "Application re-queued after manual review", detail: `review=${id}` });
  refresh();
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
  const out = ingestManualJob(parsed.data);
  refresh();
  if (out.kind === "invalid") return { ok: false, message: out.message };
  if (out.kind === "duplicate") return { ok: false, message: `Not added: ${out.message}.` };
  return { ok: true, message: `Added — score ${out.score}, status: ${out.status}.` };
}

const cvSchema = z.object({
  name: z.string().trim().min(1, "Name is required").max(100),
  version: z.coerce.number().int().min(1).max(999),
  filePath: z.string().trim().regex(/^\/.+\.(pdf|docx?)$/i, "Absolute path to a .pdf/.doc/.docx file"),
  text: z.string().trim().max(50000).default(""),
});

export async function saveCvAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const parsed = cvSchema.safeParse(formToObject(fd));
  if (!parsed.success) return { ok: false, errors: fieldErrors(parsed.error.issues), message: "Please fix the highlighted fields." };
  saveCv({ ...parsed.data, isDefault: fd.get("isDefault") === "on" });
  appendAudit({ action: "CV saved", detail: `${parsed.data.name} v${parsed.data.version}` });
  refresh();
  return { ok: true, message: "CV saved." };
}

export async function deleteCvAction(id: number): Promise<void> {
  deleteCv(id);
  appendAudit({ action: "CV deleted", detail: `id=${id}` });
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
  const p = getApplicationProfile();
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
  const id = createCvDoc(parsed.name, parsed.template, data);
  appendAudit({ action: "CV document created", detail: parsed.name });
  refresh();
  redirect(`/cv-builder/${id}`);
}

export async function duplicateCvDocAction(id: number): Promise<void> {
  const doc = getCvDoc(id);
  if (!doc) return;
  const newId = createCvDoc(`${doc.name} (copy)`.slice(0, 80), doc.template, doc.data);
  refresh();
  redirect(`/cv-builder/${newId}`);
}

export async function deleteCvDocAction(id: number): Promise<void> {
  deleteCvDoc(id);
  appendAudit({ action: "CV document deleted", detail: `id=${id}` });
  refresh();
}

export async function saveCvDocAction(id: number, input: unknown): Promise<{ ok: boolean; message: string }> {
  const parsed = cvDocSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? "Invalid CV data." };
  if (!updateCvDoc(id, parsed.data)) return { ok: false, message: "This CV no longer exists." };
  refresh();
  return { ok: true, message: "Saved." };
}

/** Generates the PDF and registers it in Settings → CVs so the agent can attach it to applications. */
export async function publishCvDocAction(id: number, makeDefault: boolean): Promise<{ ok: boolean; message: string }> {
  const doc = getCvDoc(id);
  if (!doc) return { ok: false, message: "This CV no longer exists." };
  try {
    const { version } = await publishCv(doc, makeDefault);
    appendAudit({ action: "CV published", detail: `${doc.name} v${version}${makeDefault ? " (default)" : ""}` });
    refresh();
    return { ok: true, message: `Published as “${doc.name}” v${version}. The agent can now attach it.` };
  } catch (e) {
    return { ok: false, message: `Could not generate the PDF: ${e instanceof Error ? e.message.split("\n")[0] : "unknown error"}` };
  }
}

export async function approveApplicationAction(id: number): Promise<{ ok: boolean; message: string }> {
  const r = await approveAndSubmit(id, getAutomation());
  refresh();
  return { ok: r.outcome === "applied" || r.outcome === "uncertain", message: `${r.outcome}: ${r.detail}` };
}
