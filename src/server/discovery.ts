import { requireUserId, sql } from "./pg";
import "server-only";
import { randomUUID } from "node:crypto";
import { dedupeKey, isHttpUrl, normalizeUrl, splitList } from "@/lib/engine/normalize";
import { buildLimitState, configWarnings, evaluateJob, selectWithinLimits } from "@/lib/engine/rules";
import { isSwedenJob } from "@/lib/engine/region";
import { scoreJob } from "@/lib/engine/scoring";
import type { JobStatus, RawJob } from "@/lib/engine/types";
import type { ApplicationProfile, AutomationSettings } from "@/lib/schemas";
import { boards } from "./network";
import { boardSource } from "@/lib/sources/boards";
import { SOURCES } from "@/lib/sources";
import type { SourceAdapter } from "@/lib/sources/types";
import { finishRun, getSentApplications, insertJob, jobExists, listJobs, listRescorableJobs, startRun, updateJobEvaluation } from "./jobs-repo";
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

async function makeContext(runId?: string): Promise<Ctx> {
  const sent: SentIndex = { urls: new Set(), keys: new Set(), ext: new Set() };
  for (const a of await getSentApplications()) {
    sent.urls.add(normalizeUrl(a.url));
    sent.keys.add(dedupeKey(a.company, a.title));
    if (a.jobExternalId) sent.ext.add(`${a.source}:${a.jobExternalId}`);
  }
  return { profile: await getApplicationProfile(), settings: await getAutomationSettings(), sent, runId };
}

export type IngestOutcome =
  | { kind: "invalid"; message: string }
  | { kind: "duplicate"; message: string }
  | { kind: "evaluated"; id: number; status: JobStatus; score: number; message: string };

async function ingestJob(raw: RawJob, ctx: Ctx): Promise<IngestOutcome> {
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
  if (await jobExists({ url, dedupeKey: key, source: raw.source, externalId })) return { kind: "duplicate", message: "Job already known" };

  const job = {
    source: raw.source,
    publishedAt: raw.publishedAt,
    externalId,
    url,
    company,
    title,
    location: raw.location?.trim() || null,
    employmentType: raw.employmentType?.trim() || null,
    description: raw.description ? raw.description.slice(0, MAX_DESCRIPTION) : null,
  };
  const id = await insertJob({ ...job, dedupeKey: key, runId: ctx.runId });
  if (id === null) return { kind: "duplicate", message: "Job already known" };
  await audit("Agent discovered job", `${title} — ${company} (${raw.source})`, id);

  const score = scoreJob(
    job,
    ctx.profile,
    {
      targetRoles: splitList(ctx.settings.targetRoles),
      allowedLocations: splitList(ctx.settings.allowedLocations),
      allowedEmploymentTypes: splitList(ctx.settings.allowedEmploymentTypes),
    },
  );
  await audit(`Match score calculated: ${score.score}`, undefined, id);

  const evaluation = evaluateJob({ job, score, profile: ctx.profile, settings: ctx.settings });
  const status: JobStatus = evaluation.outcome;
  await updateJobEvaluation(id, { score: score.score, status, reasons: evaluation.reasons, breakdown: score.components });

  if (status === "review") {
    for (const f of evaluation.reviewFlags)
      await addReviewItem({ title: `${company} — ${title}`, reason: f.title, detail: `${f.reason} ${url}`, jobId: id });
    await audit("Skipped — Requires Manual Review", evaluation.reviewFlags.map((f) => f.title).join("; "), id);
  } else if (status === "skipped") {
    await audit("Job skipped", evaluation.reasons.join("; "), id);
  } else {
    await audit("Job qualified", evaluation.reasons[0], id);
  }
  return { kind: "evaluated", id, status, score: score.score, message: evaluation.reasons.join("; ") };
}

/** Adds one job by hand (e.g. from a site without an API) and runs it through the same pipeline. */
export async function ingestManualJob(raw: Omit<RawJob, "source">): Promise<IngestOutcome> {
  return ingestJob({ ...raw, source: "manual" }, await makeContext());
}

export async function refreshMatches(preview = false) {
  const ctx = await makeContext();
  const criteria = {
    targetRoles: splitList(ctx.settings.targetRoles),
    allowedLocations: splitList(ctx.settings.allowedLocations),
    allowedEmploymentTypes: splitList(ctx.settings.allowedEmploymentTypes),
  };
  const result = { checked: 0, promoted: 0, removed: 0, toReview: 0, changed: 0 };
  let after = 0;
  while (true) {
    const batch = await listRescorableJobs(after);
    if (!batch.length) break;
    for (const job of batch) {
      after = job.id;
      if (ctx.sent.urls.has(normalizeUrl(job.url)) || ctx.sent.keys.has(dedupeKey(job.company, job.title))) continue;
      result.checked++;
      const score = scoreJob(job, ctx.profile, criteria);
      const { outcome, reasons, reviewFlags } = evaluateJob({ job, score, profile: ctx.profile, settings: ctx.settings });
      if (job.status === outcome && job.matchScore === score.score &&
          JSON.stringify(job.reasons) === JSON.stringify(reasons) && JSON.stringify(job.breakdown) === JSON.stringify(score.components)) continue;
      if (!preview) {
        const updated = await sql.begin(async tx => {
          const locked = await tx`SELECT id FROM jobs WHERE user_id = current_user_id() AND id = ${job.id}
            AND status = ${job.status} FOR UPDATE`;
          if (!locked.length) return false;
          const app = await tx`SELECT id FROM applications WHERE user_id = current_user_id() AND job_id = ${job.id}`;
          if (app.length) return false;
          await updateJobEvaluation(job.id, { status: outcome, reasons, score: score.score, breakdown: score.components });
          for (const flag of reviewFlags) {
            await addReviewItem({ title: `${job.company} — ${job.title}`, reason: flag.title, detail: flag.reason, jobId: job.id });
          }
          return true;
        });
        if (!updated) continue;
      }
      result.changed++;
      if (job.status !== outcome) {
        if (outcome === "qualified") result.promoted++;
        if (outcome === "review") result.toReview++;
        if (job.status === "qualified") result.removed++;
      }
    }
  }
  if (!preview && result.changed) await appendAudit({ action: "Job scores refreshed", detail: JSON.stringify(result) });
  return result;
}

export function searchTerms(roles: string[], source: string) {
  const queries = new Set(roles);
  if (source === "jobtech") {
    for (const role of roles) {
      if (/full[ -]?stack/i.test(role)) queries.add("Fullstackutvecklare");
      if (/software (engineer|developer)/i.test(role)) {
        queries.add("Systemutvecklare");
        queries.add("Mjukvaruutvecklare");
      }
      if (/front[ -]?end/i.test(role)) queries.add("Frontendutvecklare");
      if (/back[ -]?end/i.test(role)) queries.add("Backendutvecklare");
    }
  }
  return [...queries];
}

/** Qualified jobs that fit within every configured limit, best score first. Used by the application stage. */
export async function selectJobsForApplication() {
  const settings = await getAutomationSettings();
  const qualified = await listJobs(1000, "qualified");
  const state = buildLimitState(
    await getSentApplications(),
    await getUsage(),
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

const g = globalThis as unknown as { __jobpilotDiscoveryRunning?: Set<string> };

async function shouldStop(): Promise<boolean> {
  const c = await getAgentControl();
  return c.cancelRequested || c.status === "paused";
}

function rotate<T>(items: T[], offset: number) {
  const start = offset % Math.max(items.length, 1);
  return [...items.slice(start), ...items.slice(0, start)];
}

export async function runDiscovery(opts: { trigger?: "manual" | "schedule"; sources?: SourceAdapter[]; now?: () => number; embedded?: boolean; bounded?: boolean } = {}): Promise<DiscoveryResult> {
  const clock = opts.now ?? Date.now;
  const bounded = opts.bounded || process.env.VERCEL === "1";
  const started = clock();
  const userId = await requireUserId();
  const running = g.__jobpilotDiscoveryRunning ??= new Set<string>();
  const agentCtrl = await getAgentControl();
  if (agentCtrl.status === "paused") return { ok: false, message: "The agent is paused. Resume it to run discovery.", errors: [] };

  const profile = await getApplicationProfile();
  const settings = await getAutomationSettings();
  const warnings = configWarnings(profile, settings);
  if (warnings.length) return { ok: false, message: `Configuration incomplete: ${warnings.join(" ")}`, errors: [] };

  if (running.has(userId)) return { ok: false, message: "Run already in progress.", errors: [] };
  running.add(userId);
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
    await startRun(runId, opts.trigger ?? "manual");
    if (!opts.embedded) await updateAgentControl({ status: "running", cancelRequested: false });
    await appendAudit({ action: "Discovery run started", actor: "agent", runId, detail: `trigger=${opts.trigger ?? "manual"}` });

    const roles = splitList(settings.targetRoles);
    const raws: RawJob[] = [];
    const enabled = (opts.sources ?? [...SOURCES, ...(await boards()).map(b => boardSource(b))])
      .filter(source => !settings.disabledSources.some(id => id === source.id));
    const offset = bounded ? await getSetting<number>("discovery_source_index") ?? 0 : 0;
    const sources = bounded ? rotate(enabled, offset).slice(0, 4) : enabled;
    let visited = 0;
    for (const source of sources) {
      if (await shouldStop()) break;
      if (bounded && clock() - started >= 90_000) break;
      visited++;
      const key = `source_last_fetch:${source.id}`;
      const last = await getSetting<number>(key);
      if (last && clock() - last < source.minIntervalMs) {
        const mins = Math.ceil((source.minIntervalMs - (clock() - last)) / 60000);
        const msg = `${source.name}: fetched recently, skipped to respect rate limits (next allowed in ~${mins} min)`;
        errors.push(msg);
        await appendAudit({ action: "Source skipped", actor: "agent", runId, detail: msg });
        continue;
      }
      try {
        const cursorKey = `source_cursor:${source.id}`;
        const terms = searchTerms(roles, source.id);
        const offset = (await getSetting<number>(cursorKey) ?? 0) % terms.length;
        const queries = [...terms.slice(offset), ...terms.slice(0, offset)].slice(0, 3);
        await putSetting(key, clock());
        const jobs = await source.fetch({ queries });
        await putSetting(cursorKey, (offset + queries.length) % terms.length);
        if (bounded) {
          const batchKey = "discovery_batch:" + source.id;
          const start = await getSetting<number>(batchKey) ?? 0;
          const batch = rotate(jobs, start).slice(0, 12);
          await putSetting(batchKey, (start + batch.length) % Math.max(1, jobs.length));
          raws.push(...batch);
          if (batch.length < jobs.length) errors.push(`${source.name}: sampled ${batch.length} of ${jobs.length} jobs this run.`);
        } else raws.push(...jobs);
        await appendAudit({ action: "Source fetched", actor: "agent", runId, detail: `${source.name}: ${jobs.length} jobs` });
      } catch (e) {
        const msg = `${source.name}: ${e instanceof Error ? e.message : "fetch failed"}`;
        errors.push(msg);
        await appendAudit({ action: "Source failed", actor: "agent", runId, detail: msg });
      }
    }
    if (bounded && visited < enabled.length) {
      await putSetting("discovery_source_index", (offset + visited) % enabled.length);
      errors.push(`Checked ${visited} of ${enabled.length} sources. The next run rotates to the remaining sources.`);
    }

    const ctx = await makeContext(runId);
    let scoreSum = 0;
    for (const raw of raws) {
      if (bounded && clock() - started >= 225_000) {
        errors.push("Stopped early to stay within the hosting time limit.");
        break;
      }
      if (await shouldStop()) {
        stats.cancelled = true;
        break;
      }
      const out = await ingestJob(raw, ctx);
      stats.discovered++;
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
    stats.readyToApply = (await selectJobsForApplication()).selected.length;

    await appendAudit({
      action: stats.cancelled ? "Discovery run cancelled" : "Discovery run finished",
      actor: "agent",
      runId,
      detail: `discovered=${stats.discovered}, new=${stats.newJobs}, duplicates=${stats.duplicates}, qualified=${stats.qualified}, skipped=${stats.skipped}, review=${stats.review}` +
        (bounded && errors.length ? " " + errors.join(" ").slice(0, 600) : ""),
    });
    await finishRun(runId, stats.cancelled ? "cancelled" : "completed", stats);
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
    await appendAudit({ action: "Discovery run failed", actor: "agent", runId, detail: msg });
    try {
      await finishRun(runId, "failed", { error: msg });
    } catch {}
    return { ok: false, runId, message: `Discovery failed: ${msg}`, errors: [...errors, msg] };
  } finally {
    try {
      if (!opts.embedded) {
        const c = await getAgentControl();
        await updateAgentControl({ status: c.status === "running" ? "idle" : c.status, cancelRequested: false });
      }
    } finally {
      running.delete(userId);
    }
  }
}
