import "server-only";
import { verifiedApproval, previewOf } from "./apply-queue";
import { resolveCvPdf } from "./cv-storage";
import type { AIProvider } from "@/lib/ai/provider";
import { checkUrl } from "@/lib/automation/url-guard";
import { planApplication } from "@/lib/automation/plan";
import { AutomationError, type ApplicationSession, type Inspection, type BrowserAutomation } from "@/lib/automation/types";
import { verifyOutcome } from "@/lib/automation/verify";
import { dedupeKey, normalizeUrl, splitList } from "@/lib/engine/normalize";
import { scoreJob } from "@/lib/engine/scoring";
import { buildLimitState, evaluateJob, selectWithinLimits } from "@/lib/engine/rules";
import { validateApplication } from "@/lib/prep/validate";
import { canTransition } from "@/lib/status";
import { getJobById, getSentApplications } from "./jobs-repo";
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

async function isDuplicate(app: SubmitRow): Promise<boolean> {
  const url = normalizeUrl(app.url);
  const key = dedupeKey(app.company, app.title);
  const sent = await getSentApplications();
  return sent.some((s) => normalizeUrl(s.url) === url || dedupeKey(s.company, s.title) === key);
}

export async function inspectPlan(app: SubmitRow, inspection:Inspection, cvPath:string | null, ai:AIProvider | null = null) {
  const profile = await getApplicationProfile();
  const plan = await planApplication({
    fields:inspection.fields, profile, library:(await listAnswers()).filter(a=>a.approved),
    ai, job:{title:app.title,company:app.company}, cvPath, coverLetter:app.coverLetter,
  });
  const verdict = validateApplication({
    profile, job:{title:app.title,company:app.company}, hasCv:!!app.cvPath, cvFileExists:!!cvPath,
    coverLetter:app.coverLetter || null, questions:plan.questions, answers:plan.answers,
  });
  return { actions:plan.actions, problems:[...plan.problems,...verdict.problems] };
}

/**
 * The privileged operation. Re-checks every rule immediately before clicking submit, claims the application
 * atomically, and never resubmits: any doubt after the click is recorded as "verification uncertain".
 */
export async function submitApplication(
  id: number,
  ctx: { automation: BrowserAutomation; approved?: boolean; ai?: AIProvider | null; runId?: string; workerNonce?:string },
): Promise<SubmitResult> {
  const app = await getSubmitRow(id);
  if (!app) throw new Error(`Application ${id} not found`);
  const log = (action: string, detail?: string) =>
    appendAudit({ action, detail, actor: "agent", runId: ctx.runId, jobId: app.jobId ?? undefined, applicationId: id });
  const result = (outcome: SubmitOutcome, detail: string): SubmitResult => ({ applicationId: id, outcome, detail });

  const toReview = async (problems: string[]): Promise<SubmitResult> => {
    await setApplicationStatus(id, "skipped_manual_review", problems.join("; "));
    if (app.jobId !== null) await setJobStatus(app.jobId, "review");
    for (const p of problems) await addReviewItem({ title: `${app.company} — ${app.title}`, reason: p, detail: app.url, jobId: app.jobId ?? undefined, applicationId: id });
    await log("Skipped — Requires Manual Review", problems.join("; "));
    return result("review", problems.join("; "));
  };

  if (!canTransition(app.status, "submitting")) return result("claimed", `Status is ${app.status}`);

  const review = ctx.workerNonce ? await verifiedApproval(id,ctx.workerNonce) : null;
  if (ctx.workerNonce && !review) return result("blocked","Approval expired. Review again.");
  const permission = { approved: !!review || ctx.approved, reviewedWorker: !!review };
  const gate = await checkSubmissionGate(permission);
  if (!gate.allowed) {
    await log("Submission blocked", gate.reason);
    return result("blocked", gate.reason);
  }
  const urlProblem = checkUrl(app.url, process.env.JOBPILOT_ALLOW_PRIVATE_URLS === "1");
  if (urlProblem) return toReview([`Unsafe application URL: ${urlProblem}`]);
  if (await isDuplicate(app)) {
    await setApplicationStatus(id, "failed", "Duplicate of an already submitted application");
    await log("Duplicate detected — not submitted");
    return result("duplicate", "Duplicate of an already submitted application");
  }
  const settings = await getAutomationSettings();
  const profile = await getApplicationProfile();
  const job = app.jobId === null ? null : await getJobById(app.jobId);
  if (!job) return result("blocked", "The original job is unavailable");
  const score = scoreJob(job, profile, {
    targetRoles: splitList(settings.targetRoles),
    allowedEmploymentTypes: splitList(settings.allowedEmploymentTypes),
    allowedLocations: splitList(settings.allowedLocations),
  });
  const assessment = evaluateJob({ job, score, settings, profile });
  if (assessment.outcome !== "qualified") return toReview(assessment.reasons);

  const { deferred } = selectWithinLimits(
    [{ id, company: app.company, title: app.title, score: app.matchScore ?? 0 }],
    buildLimitState(await getSentApplications(), await getUsage(), startOfLocalWeek()),
    settings,
  );
  if (deferred.length) {
    await log("Submission blocked", deferred[0].reason);
    return result("blocked", deferred[0].reason);
  }
  if (!await claimApplication(id, app.cvPath)) return result("claimed", "Application or CV changed. Refresh before continuing.");

  let session: ApplicationSession | null = null;
  let clicked = false;
  try {
    session = await ctx.automation.open(review?.destination ?? app.url);
    const inspection = await session.inspect();
    await log("Opened application", inspection.title);
    if (inspection.blockers.length) return toReview(inspection.blockers.map((b) => `${BLOCKER_REASON[b.type]}: ${b.detail}`));

    const cvPath = await resolveCvPdf(app.cvPath);
    const plan = await inspectPlan(app,inspection,cvPath,ctx.ai);
    const problems = plan.problems;
    if (review && (previewOf(app,inspection,plan.actions).fingerprint !== review.fingerprint ||
        !(await verifiedApproval(id,ctx.workerNonce!)))) {
      await setApplicationStatus(id,"prepared","Form, answers or CV changed. Review a new preview.");
      return result("blocked","Details changed since approval. Request a new preview.");
    }
    if (problems.length) return toReview(problems);
    await log("Validation passed", `${plan.actions.length} fields`);

    if (review && verifyOutcome((await session.readPage()).text).status === "confirmed") {
      return toReview(["The page already contains a confirmation. Verify your application history."]);
    }
    await session.apply(plan.actions);
    if (review) {
      const current = await session.inspect();
      if (current.blockers.length || !current.hasSubmit ||
          previewOf(app,current,plan.actions).fingerprint !== review.fingerprint) {
        return toReview(["Application form changed while filling. Verify with the employer."]);
      }
    }
    await log("Filled application");

    const final = await checkSubmissionGate(permission);
    if (review && (!(await verifiedApproval(id,ctx.workerNonce!)) ||
        (await getSubmitRow(id))?.status !== "submitting" || await isDuplicate(app))) {
      return toReview(["The approval, status or submission history changed. Check before sending."]);
    }
    if (!final.allowed) {
      await setApplicationStatus(id, "prepared", `Not submitted: ${final.reason}`);
      await log("Submission blocked before click", final.reason);
      return result("blocked", final.reason);
    }
    await log("Submitting application", ctx.workerNonce ? "Mac worker" : "Browser automation");
    clicked = true;
    await session.submit();
    const page = await session.readPage().catch(() => ({ url: "", text: "" }));
    const outcome = verifyOutcome(page.text);
    const confirmed = outcome.status === "confirmed";
    await recordSubmission(id, app.jobId, {
      status: confirmed ? "applied" : "submitted_uncertain",
      reason: confirmed ? null : "Submitted but no clear confirmation was found; verify manually",
      confirmationText: outcome.confirmationText,
      confirmationNumber: outcome.confirmationNumber,
    });
    await log(confirmed ? "Submission confirmed" : "Submitted — Verification Uncertain", outcome.confirmationNumber ? `confirmation ${outcome.confirmationNumber}` : undefined);
    await log("Application saved");
    return result(confirmed ? "applied" : "uncertain", outcome.confirmationNumber ?? outcome.confirmationText ?? "");
  } catch (e) {
    const message = e instanceof Error ? e.message : "Unknown error";
    if (clicked) {
      // The click may have gone through: record as uncertain and never retry.
      await recordSubmission(id, app.jobId, { status: "submitted_uncertain", reason: `Error after submitting: ${message}`, confirmationText: null, confirmationNumber: null });
      await log("Submitted — Verification Uncertain", message);
      return result("uncertain", message);
    }
    if (e instanceof AutomationError && e.retryable && app.attempts + 1 < MAX_ATTEMPTS) {
      await setApplicationStatus(id, "prepared", review ? "Browser interrupted. Request a new preview." : `Temporary error, will retry: ${message}`);
      await log("Temporary automation error", message);
      return result("retry", message);
    }
    return toReview([e instanceof AutomationError && e.retryable ? `Repeated temporary errors: ${message}` : `Automation error: ${message}`]);
  } finally {
    await session?.close().catch(() => undefined);
  }
}