import "server-only";
import { randomUUID } from "node:crypto";
import { buildReportText, type AgentReport } from "@/lib/automation/report";
import type { BrowserAutomation } from "@/lib/automation/types";
import { canTransition } from "@/lib/status";
import { runDiscovery, type RunStats } from "./discovery";
import { finishRun, startRun } from "./jobs-repo";
import { prepareQualified } from "./prepare";
import { getAutomationSettings, appendAudit, getAgentControl, checkSubmissionGate, updateAgentControl } from "./repo";
import { submitApplication } from "./submit";
import { listReviewSince, listSubmitRows, listSubmittedSince, recoverStaleSubmissions, setApplicationStatus } from "./submit-repo";

export type AgentRunResult = { ok: boolean; message: string; report?: AgentReport; text?: string };

const g = globalThis as unknown as { __jobpilotAgentRunning?: boolean };

const shouldStop = () => {
  const c = getAgentControl();
  return c.cancelRequested || c.status === "paused";
};

/** One full autonomous cycle: discover → prepare → (submit | queue for approval) → verify → report. */
export async function runAgent(opts: { trigger: "manual" | "schedule"; automation?: BrowserAutomation | null }): Promise<AgentRunResult> {
  if (g.__jobpilotAgentRunning) return { ok: false, message: "The agent is already running." };
  if (getAgentControl().status === "paused") return { ok: false, message: "The agent is paused. Resume it first." };

  g.__jobpilotAgentRunning = true;
  const runId = randomUUID();
  const startedAt = new Date().toISOString();
  const notes: string[] = [];
  let discovery: RunStats | null = null;
  let cancelled = false;
  const log = (action: string, detail?: string) => appendAudit({ action, detail, actor: "agent", runId });

  try {
    startRun(runId, `agent:${opts.trigger}`);
    updateAgentControl({ status: "running", cancelRequested: false });
    log("Agent started", `trigger=${opts.trigger}`);
    const stale = recoverStaleSubmissions();
    if (stale) notes.push(`${stale} interrupted submission(s) marked "verification uncertain"; they will not be retried.`);

    const d = await runDiscovery({ trigger: opts.trigger, embedded: true });
    if (!d.ok) {
      notes.push(d.message);
    } else {
      discovery = d.stats ?? null;
      notes.push(...d.errors);
      if (!shouldStop()) await prepareQualified();

      const mode = getAutomationSettings().mode;
      const prepared = listSubmitRows("prepared");
      if (mode === "manual") {
        notes.push(`Manual mode: ${prepared.length} application(s) prepared, nothing submitted.`);
      } else if (mode === "approval") {
        for (const a of prepared) if (canTransition(a.status, "awaiting_approval")) setApplicationStatus(a.id, "awaiting_approval", null);
        if (prepared.length) log("Applications awaiting approval", String(prepared.length));
        notes.push(`Approval mode: ${prepared.length} application(s) waiting for your approval.`);
      } else if (!opts.automation) {
        notes.push(`Browser submission is disabled (set ENABLE_BROWSER_SUBMISSION=true); ${prepared.length} application(s) prepared but not submitted.`);
      } else {
        for (const a of prepared) {
          if (shouldStop()) {
            cancelled = true;
            break;
          }
          const gate = checkSubmissionGate();
          if (!gate.allowed) {
            notes.push(`Stopped submitting: ${gate.reason}.`);
            break;
          }
          const r = await submitApplication(a.id, { automation: opts.automation, runId });
          if (r.outcome === "blocked") notes.push(`${a.company}: ${r.detail}`);
        }
      }
    }
    cancelled = cancelled || (discovery?.cancelled ?? false) || getAgentControl().cancelRequested;

    const report: AgentReport = {
      runId,
      trigger: opts.trigger,
      startedAt,
      finishedAt: new Date().toISOString(),
      discovered: discovery?.discovered ?? 0,
      newJobs: discovery?.newJobs ?? 0,
      strongMatches: discovery?.qualified ?? 0,
      skipped: discovery?.skipped ?? 0,
      averageScore: discovery?.averageScore ?? null,
      topMatch: discovery?.topMatch ?? null,
      submitted: listSubmittedSince(startedAt),
      manualReview: listReviewSince(startedAt),
      notes,
      cancelled,
    };
    finishRun(runId, cancelled ? "cancelled" : "completed", report);
    log(cancelled ? "Agent run cancelled" : "Daily report generated", `submitted=${report.submitted.length}, review=${report.manualReview.length}`);
    return { ok: true, message: cancelled ? "Run cancelled." : "Run complete.", report, text: buildReportText(report) };
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Unknown error";
    log("Agent run failed", msg);
    try {
      finishRun(runId, "failed", { error: msg });
    } catch {}
    return { ok: false, message: `Agent run failed: ${msg}` };
  } finally {
    const c = getAgentControl();
    updateAgentControl({ status: c.status === "running" ? "idle" : c.status, cancelRequested: false });
    g.__jobpilotAgentRunning = false;
  }
}

/** Submits a single application the user approved (approval mode). */
export async function approveAndSubmit(id: number, automation: BrowserAutomation | null) {
  if (!automation) return { applicationId: id, outcome: "blocked" as const, detail: "Browser submission is disabled (set ENABLE_BROWSER_SUBMISSION=true)" };
  appendAudit({ action: "Application approved by user", actor: "user", applicationId: id });
  return submitApplication(id, { automation, approved: true });
}
