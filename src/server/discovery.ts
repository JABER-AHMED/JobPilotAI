import "server-only";
import { randomUUID } from "node:crypto";
import { dedupeKey, isHttpUrl, normalizeUrl, splitList } from "@/lib/engine/normalize";
import { buildLimitState, configWarnings, evaluateJob, selectWithinLimits } from "@/lib/engine/rules";
import { isSwedenJob } from "@/lib/engine/region";
import { scoreJob } from "@/lib/engine/scoring";
import type { JobStatus, RawJob } from "@/lib/engine/types";
import type { ApplicationProfile, AutomationSettings } from "@/lib/schemas";
import { SOURCES } from "@/lib/sources";
import type { SourceAdapter } from "@/lib/sources/types";
import { finishRun, getSentApplications, insertJob, jobExists, listJobs, startRun, updateJobEvaluation } from "./jobs-repo";
import {
  addReviewItem,
  appendAudit,
  getAgentControl,
  getApplicationProfile,
  getAutomationSettings,
  getSetting,
  getUsage,
  putSetting,
  startOfLocalWeek,
  updateAgentControl,
} from "./repo";

const MAX_DESCRIPTION = 20_000;

export type RunStats = {
  discovered: number;
  newJobs: number;
  duplicates: number;
  invalid: number;
  qualified: number;
  skipped: number;
  review: number;
  readyToApply: number;
  averageScore: number | null;
  topMatch: { title: string; company: string; score: number } | null;
  cancelled: boolean;
};

export type DiscoveryResult = { ok: boolean; message: string; runId?: string; stats?: RunStats; errors: string[] };

type SentIndex = { urls: Set<string>; keys: Set<string>; ext: Set<string> };

type Ctx = {
  profile: ApplicationProfile;
  settings: AutomationSettings;
  sent: SentIndex;
  runId?: string;
};

function makeContext(runId?: string): Ctx {
  const sent: SentIndex = { urls: new Set(), keys: new Set(), ext: new Set() };
  for (const a of getSentApplications()) {
    sent.urls.add(normalizeUrl(a.url));
    sent.keys.add(dedupeKey(a.company, a.title));
    if (a.jobExternalId) sent.ext.add(`${a.source}:${a.jobExternalId}`);
  }
  return { profile: getApplicationProfile(), settings: getAutomationSettings(), sent, runId };
}

export type IngestOutcome =
  | { kind: "invalid"; message: string }
  | { kind: "duplicate"; message: string }
  | { kind: "evaluated"; id: number; status: JobStatus; score: number; message: string };

function ingestJob(raw: RawJob, ctx: Ctx): IngestOutcome {
  const company = raw.company?.trim();
  const title = raw.title?.trim();
  if (!company || !title || !raw.url || !isHttpUrl(raw.url)) return { kind: "invalid", message: "Missing company, title or a valid http(s) URL" };

  const url = normalizeUrl(raw.url);
  const key = dedupeKey(company, title);
  const externalId = raw.externalId ? String(raw.externalId) : null;
  const audit = (action: string, detail?: string, jobId?: number) =>
    appendAudit({ action, detail, actor: "agent", runId: ctx.runId, jobId });

  if (ctx.sent.urls.has(url) || ctx.sent.keys.has(key) || (externalId && ctx.sent.ext.has(`${raw.source}:${externalId}`)))
    return { kind: "duplicate", message: "Already applied to this job" };
  if (jobExists({ url, dedupeKey: key, source: raw.source, externalId })) return { kind: "duplicate", message: "Job already known" };

  const job = {
    source: raw.source,
    externalId,
    url,
    company,
    title,
    location: raw.location?.trim() || null,
    employmentType: raw.employmentType?.trim() || null,
    description: raw.description ? raw.description.slice(0, MAX_DESCRIPTION) : null,
  };
  const id = insertJob({ ...job, dedupeKey: key, runId: ctx.runId });
  if (id === null) return { kind: "duplicate", message: "Job already known" };
  audit("Agent discovered job", `${title} — ${company} (${raw.source})`, id);

  const score = scoreJob(
    job,
    ctx.profile,
    {
      targetRoles: splitList(ctx.settings.targetRoles),
      allowedLocations: splitList(ctx.settings.allowedLocations),
      allowedEmploymentTypes: splitList(ctx.settings.allowedEmploymentTypes),
    },
  );
  audit(`Match score calculated: ${score.score}`, undefined, id);

  const evaluation = evaluateJob({ job, score, profile: ctx.profile, settings: ctx.settings });
  const status: JobStatus = evaluation.outcome;
  updateJobEvaluation(id, { score: score.score, status, reasons: evaluation.reasons, breakdown: score.components });

  if (status === "review") {
    for (const f of evaluation.reviewFlags)
      addReviewItem({ title: `${company} — ${title}`, reason: f.title, detail: `${f.reason} ${url}`, jobId: id });
    audit("Skipped — Requires Manual Review", evaluation.reviewFlags.map((f) => f.title).join("; "), id);
  } else if (status === "skipped") {
    audit("Job skipped", evaluation.reasons.join("; "), id);
  } else {
    audit("Job qualified", evaluation.reasons[0], id);
  }
  return { kind: "evaluated", id, status, score: score.score, message: evaluation.reasons.join("; ") };
}

/** Adds one job by hand (e.g. from a site without an API) and runs it through the same pipeline. */
export function ingestManualJob(raw: Omit<RawJob, "source">): IngestOutcome {
  return ingestJob({ ...raw, source: "manual" }, makeContext());
}

/** Qualified jobs that fit within every configured limit, best score first. Used by the application stage. */
export function selectJobsForApplication() {
  const settings = getAutomationSettings();
  const qualified = listJobs(1000, "qualified");
  const state = buildLimitState(
    getSentApplications(),
    getUsage(),
    startOfLocalWeek(),
  );
  const { selected, deferred } = selectWithinLimits(
    qualified.map((j) => ({ id: j.id, company: j.company, title: j.title, score: j.matchScore ?? 0, domestic: isSwedenJob(j) })),
    state,
    settings,
  );
  const byId = new Map(qualified.map((j) => [j.id, j]));
  return {
    selected: selected.map((c) => byId.get(c.id)!),
    deferred: deferred.map((d) => ({ job: byId.get(d.job.id)!, reason: d.reason })),
  };
}

const g = globalThis as unknown as { __jobpilotDiscoveryRunning?: boolean };

function shouldStop(): boolean {
  const c = getAgentControl();
  return c.cancelRequested || c.status === "paused";
}

export async function runDiscovery(opts: { trigger?: "manual" | "schedule"; sources?: SourceAdapter[]; now?: () => number; embedded?: boolean } = {}): Promise<DiscoveryResult> {
  const clock = opts.now ?? Date.now;
  if (g.__jobpilotDiscoveryRunning) return { ok: false, message: "A discovery run is already in progress.", errors: [] };
  if (getAgentControl().status === "paused") return { ok: false, message: "The agent is paused. Resume it to run discovery.", errors: [] };

  const profile = getApplicationProfile();
  const settings = getAutomationSettings();
  const warnings = configWarnings(profile, settings);
  if (warnings.length) return { ok: false, message: `Configuration incomplete: ${warnings.join(" ")}`, errors: [] };

  g.__jobpilotDiscoveryRunning = true;
  const runId = randomUUID();
  const errors: string[] = [];
  const stats: RunStats = {
    discovered: 0,
    newJobs: 0,
    duplicates: 0,
    invalid: 0,
    qualified: 0,
    skipped: 0,
    review: 0,
    readyToApply: 0,
    averageScore: null,
    topMatch: null,
    cancelled: false,
  };

  try {
    startRun(runId, opts.trigger ?? "manual");
    if (!opts.embedded) updateAgentControl({ status: "running", cancelRequested: false });
    appendAudit({ action: "Discovery run started", actor: "agent", runId, detail: `trigger=${opts.trigger ?? "manual"}` });

    const queries = splitList(settings.targetRoles).slice(0, 3);
    const raws: RawJob[] = [];
    for (const source of opts.sources ?? SOURCES) {
      if (shouldStop()) break;
      const key = `source_last_fetch:${source.id}`;
      const last = getSetting<number>(key);
      if (last && clock() - last < source.minIntervalMs) {
        const mins = Math.ceil((source.minIntervalMs - (clock() - last)) / 60000);
        const msg = `${source.name}: fetched recently, skipped to respect rate limits (next allowed in ~${mins} min)`;
        errors.push(msg);
        appendAudit({ action: "Source skipped", actor: "agent", runId, detail: msg });
        continue;
      }
      try {
        putSetting(key, clock());
        const jobs = await source.fetch({ queries });
        raws.push(...jobs);
        appendAudit({ action: "Source fetched", actor: "agent", runId, detail: `${source.name}: ${jobs.length} jobs` });
      } catch (e) {
        const msg = `${source.name}: ${e instanceof Error ? e.message : "fetch failed"}`;
        errors.push(msg);
        appendAudit({ action: "Source failed", actor: "agent", runId, detail: msg });
      }
    }
    stats.discovered = raws.length;

    const ctx = makeContext(runId);
    let scoreSum = 0;
    for (const raw of raws) {
      if (shouldStop()) {
        stats.cancelled = true;
        break;
      }
      const out = ingestJob(raw, ctx);
      if (out.kind === "invalid") stats.invalid++;
      else if (out.kind === "duplicate") stats.duplicates++;
      else {
        stats.newJobs++;
        scoreSum += out.score;
        if (out.status === "qualified") stats.qualified++;
        else if (out.status === "review") stats.review++;
        else stats.skipped++;
        if (!stats.topMatch || out.score > stats.topMatch.score) stats.topMatch = { title: raw.title, company: raw.company, score: out.score };
      }
    }
    if (stats.newJobs) stats.averageScore = Math.round(scoreSum / stats.newJobs);
    stats.readyToApply = selectJobsForApplication().selected.length;

    appendAudit({
      action: stats.cancelled ? "Discovery run cancelled" : "Discovery run finished",
      actor: "agent",
      runId,
      detail: `discovered=${stats.discovered}, new=${stats.newJobs}, duplicates=${stats.duplicates}, qualified=${stats.qualified}, skipped=${stats.skipped}, review=${stats.review}`,
    });
    finishRun(runId, stats.cancelled ? "cancelled" : "completed", stats);
    return {
      ok: true,
      runId,
      stats,
      errors,
      message: stats.cancelled
        ? "Run cancelled."
        : `Found ${stats.discovered} jobs: ${stats.newJobs} new, ${stats.duplicates} duplicates, ${stats.qualified} qualified, ${stats.review} need review.`,
    };
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Unknown error";
    appendAudit({ action: "Discovery run failed", actor: "agent", runId, detail: msg });
    try {
      finishRun(runId, "failed", { error: msg });
    } catch {}
    return { ok: false, runId, message: `Discovery failed: ${msg}`, errors: [...errors, msg] };
  } finally {
    if (!opts.embedded) {
      const c = getAgentControl();
      updateAgentControl({ status: c.status === "running" ? "idle" : c.status, cancelRequested: false });
    }
    g.__jobpilotDiscoveryRunning = false;
  }
}
