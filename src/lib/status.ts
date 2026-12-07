export type AgentStatus = "idle" | "running" | "paused";

export const APPLICATION_STATUSES = [
  "prepared",
  "awaiting_approval",
  "submitting",
  "applied",
  "submitted_uncertain",
  "skipped_manual_review",
  "failed",
] as const;
export type ApplicationStatus = (typeof APPLICATION_STATUSES)[number];

export const APPLICATION_STATUS_LABEL: Record<ApplicationStatus, string> = {
  prepared: "Prepared",
  awaiting_approval: "Awaiting approval",
  submitting: "Submitting",
  applied: "Applied",
  submitted_uncertain: "Submitted — Verification Uncertain",
  skipped_manual_review: "Skipped — Requires Manual Review",
  failed: "Failed",
};

/** Statuses that mean an application was (or may have been) sent: never submit again. */
export const SENT_STATUSES: ApplicationStatus[] = ["applied", "submitted_uncertain"];

export type ReviewStatus = "open" | "resolved" | "dismissed";

/** Explicit application state machine; callers must check before changing status. */
export const TRANSITIONS: Record<ApplicationStatus, ApplicationStatus[]> = {
  prepared: ["awaiting_approval", "submitting", "applied", "submitted_uncertain", "failed", "skipped_manual_review"],
  awaiting_approval: ["submitting", "applied", "submitted_uncertain", "failed", "skipped_manual_review"],
  /** A crash while submitting is recovered to submitted_uncertain: never blindly resubmit. */
  submitting: ["applied", "submitted_uncertain", "failed", "skipped_manual_review", "prepared"],
  applied: [],
  submitted_uncertain: ["applied"],
  skipped_manual_review: ["prepared"],
  failed: ["prepared"],
};

export const canTransition = (from: ApplicationStatus, to: ApplicationStatus) => TRANSITIONS[from].includes(to);
