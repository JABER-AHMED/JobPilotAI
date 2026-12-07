import "server-only";
import fs from "node:fs";
import type { AIProvider } from "@/lib/ai/provider";
import { checkUrl } from "@/lib/automation/url-guard";
import { planApplication } from "@/lib/automation/plan";
import { AutomationError, type ApplicationSession, type BrowserAutomation } from "@/lib/automation/types";
import { verifyOutcome } from "@/lib/automation/verify";
import { dedupeKey, normalizeUrl } from "@/lib/engine/normalize";
import { buildLimitState, selectWithinLimits } from "@/lib/engine/rules";
import { validateApplication } from "@/lib/prep/validate";
import { canTransition } from "@/lib/status";
import { getSentApplications } from "./jobs-repo";
import { claimApplication, getSubmitRow, recordSubmission, setApplicationStatus, type SubmitRow } from "./submit-repo";
import { setJobStatus } from "./prep-repo";
import { addReviewItem, appendAudit, checkSubmissionGate, getApplicationProfile, getAutomationSettings, getUsage, listAnswers, startOfLocalWeek } from "./repo";

export type SubmitOutcome = "applied" | "uncertain" | "review" | "blocked" | "retry" | "duplicate" | "claimed";
export type SubmitResult = { applicationId: number; outcome: SubmitOutcome; detail: string };

const MAX_ATTEMPTS = 3;
const BLOCKER_REASON = {
  captcha: "CAPTCHA encountered",
  login: "Login required (authentication is never bypassed)",
  blocked: "Website blocks automation",
  payment: "Payment appears to be required",
  unusual: "Unusual or unsupported application",
} as const;

function isDuplicate(app: SubmitRow): boolean {
  const url = normalizeUrl(app.url);
  const key = dedupeKey(app.company, app.title);
  return getSentApplications().some((s) => normalizeUrl(s.url) === url || dedupeKey(s.company, s.title) === key);
}

/**
 * The privileged operation. Re-checks every rule immediately before clicking submit, claims the application
 * atomically, and never resubmits: any doubt after the click is recorded as "verification uncertain".
 */
export async function submitApplication(
  id: number,
  ctx: { automation: BrowserAutomation; approved?: boolean; ai?: AIProvider | null; runId?: string },
): Promise<SubmitResult> {
  const app = getSubmitRow(id);
  if (!app) throw new Error(`Application ${id} not found`);
  const log = (action: string, detail?: string) =>
    appendAudit({ action, detail, actor: "agent", runId: ctx.runId, jobId: app.jobId ?? undefined, applicationId: id });
  const result = (outcome: SubmitOutcome, detail: string): SubmitResult => ({ applicationId: id, outcome, detail });

  const toReview = (problems: string[]): SubmitResult => {
    setApplicationStatus(id, "skipped_manual_review", problems.join("; "));
    if (app.jobId !== null) setJobStatus(app.jobId, "review");
    for (const p of problems) addReviewItem({ title: `${app.company} — ${app.title}`, reason: p, detail: app.url, jobId: app.jobId ?? undefined, applicationId: id });
    log("Skipped — Requires Manual Review", problems.join("; "));
    return result("review", problems.join("; "));
  };

  if (!canTransition(app.status, "submitting")) return result("claimed", `Status is ${app.status}`);

  const gate = checkSubmissionGate({ approved: ctx.approved });
  if (!gate.allowed) {
    log("Submission blocked", gate.reason);
    return result("blocked", gate.reason);
  }
  const urlProblem = checkUrl(app.url, process.env.JOBPILOT_ALLOW_PRIVATE_URLS === "1");
  if (urlProblem) return toReview([`Unsafe application URL: ${urlProblem}`]);
  if (isDuplicate(app)) {
    setApplicationStatus(id, "failed", "Duplicate of an already submitted application");
    log("Duplicate detected — not submitted");
    return result("duplicate", "Duplicate of an already submitted application");
  }
  const { deferred } = selectWithinLimits(
    [{ id, company: app.company, title: app.title, score: app.matchScore ?? 0 }],
    buildLimitState(getSentApplications(), getUsage(), startOfLocalWeek()),
    getAutomationSettings(),
  );
  if (deferred.length) {
    log("Submission blocked", deferred[0].reason);
    return result("blocked", deferred[0].reason);
  }
  if (!claimApplication(id)) return result("claimed", "Another worker already claimed this application");

  let session: ApplicationSession | null = null;
  let clicked = false;
  try {
    session = await ctx.automation.open(app.url);
    const inspection = await session.inspect();
    log("Opened application", inspection.title);
    if (inspection.blockers.length) return toReview(inspection.blockers.map((b) => `${BLOCKER_REASON[b.type]}: ${b.detail}`));

    const profile = getApplicationProfile();
    const plan = await planApplication({
      fields: inspection.fields,
      profile,
      library: listAnswers().filter((a) => a.approved),
      ai: ctx.ai ?? null,
      job: { title: app.title, company: app.company },
      cvPath: app.cvPath,
      coverLetter: app.coverLetter,
    });
    const verdict = validateApplication({
      profile,
      job: { title: app.title, company: app.company },
      hasCv: !!app.cvPath,
      cvFileExists: !!app.cvPath && fs.existsSync(app.cvPath),
      coverLetter: app.coverLetter || null,
      questions: plan.questions,
      answers: plan.answers,
    });
    const problems = [...plan.problems, ...verdict.problems];
    if (problems.length) return toReview(problems);
    log("Validation passed", `${plan.actions.length} fields`);

    await session.apply(plan.actions);
    log("Filled application");

    const final = checkSubmissionGate({ approved: ctx.approved });
    if (!final.allowed) {
      setApplicationStatus(id, "prepared", `Not submitted: ${final.reason}`);
      log("Submission blocked before click", final.reason);
      return result("blocked", final.reason);
    }
    log("Submitting application");
    clicked = true;
    await session.submit();
    const page = await session.readPage().catch(() => ({ url: "", text: "" }));
    const outcome = verifyOutcome(page.text);
    const confirmed = outcome.status === "confirmed";
    recordSubmission(id, app.jobId, {
      status: confirmed ? "applied" : "submitted_uncertain",
      reason: confirmed ? null : "Submitted but no clear confirmation was found; verify manually",
      confirmationText: outcome.confirmationText,
      confirmationNumber: outcome.confirmationNumber,
    });
    log(confirmed ? "Submission confirmed" : "Submitted — Verification Uncertain", outcome.confirmationNumber ? `confirmation ${outcome.confirmationNumber}` : undefined);
    log("Application saved");
    return result(confirmed ? "applied" : "uncertain", outcome.confirmationNumber ?? outcome.confirmationText ?? "");
  } catch (e) {
    const message = e instanceof Error ? e.message : "Unknown error";
    if (clicked) {
      // The click may have gone through: record as uncertain and never retry.
      recordSubmission(id, app.jobId, { status: "submitted_uncertain", reason: `Error after submitting: ${message}`, confirmationText: null, confirmationNumber: null });
      log("Submitted — Verification Uncertain", message);
      return result("uncertain", message);
    }
    if (e instanceof AutomationError && e.retryable && app.attempts + 1 < MAX_ATTEMPTS) {
      setApplicationStatus(id, "prepared", `Temporary error, will retry: ${message}`);
      log("Temporary automation error", message);
      return result("retry", message);
    }
    return toReview([e instanceof AutomationError && e.retryable ? `Repeated temporary errors: ${message}` : `Automation error: ${message}`]);
  } finally {
    await session?.close().catch(() => undefined);
  }
}
