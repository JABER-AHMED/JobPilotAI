import "server-only";
import { db } from "./db";
import {
  applicationProfileSchema,
  automationSettingsSchema,
  DEFAULT_AUTOMATION_SETTINGS,
  type ApplicationProfile,
  type AutomationSettings,
  type ReusableAnswerInput,
} from "@/lib/schemas";
import { SENT_STATUSES, type AgentStatus, type ReviewStatus } from "@/lib/status";

const now = () => new Date().toISOString();

// ---------- generic JSON settings ----------

export function getSetting<T>(key: string): T | null {
  const row = db().prepare("SELECT value FROM settings WHERE key = ?").get(key) as { value: string } | undefined;
  if (!row) return null;
  try {
    return JSON.parse(row.value) as T;
  } catch {
    return null;
  }
}

export function putSetting(key: string, value: unknown) {
  db()
    .prepare(
      `INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
    )
    .run(key, JSON.stringify(value), now());
}

// ---------- application profile ----------

export function getApplicationProfile(): ApplicationProfile {
  return applicationProfileSchema.parse(getSetting("application_profile") ?? {});
}

export function saveApplicationProfile(profile: ApplicationProfile) {
  putSetting("application_profile", profile);
}

// ---------- automation settings ----------

export function getAutomationSettings(): AutomationSettings {
  const stored = getSetting<Partial<AutomationSettings>>("automation_settings") ?? {};
  const envMode = process.env.AUTOMATION_MODE;
  const base = { ...DEFAULT_AUTOMATION_SETTINGS, ...(envMode ? { mode: envMode } : {}), ...stored };
  const parsed = automationSettingsSchema.safeParse(base);
  return parsed.success ? parsed.data : DEFAULT_AUTOMATION_SETTINGS;
}

export function saveAutomationSettings(settings: AutomationSettings) {
  putSetting("automation_settings", settings);
}

// ---------- agent control state ----------

export type AgentControl = {
  status: AgentStatus;
  /** Global kill switch: while true no submission may happen. */
  allPaused: boolean;
  /** Set by "Cancel Current Run"; the runner must check it and clear it on next start. */
  cancelRequested: boolean;
};

export function getAgentControl(): AgentControl {
  return { status: "idle", allPaused: false, cancelRequested: false, ...getSetting<Partial<AgentControl>>("agent_control") };
}

export function updateAgentControl(patch: Partial<AgentControl>) {
  putSetting("agent_control", { ...getAgentControl(), ...patch });
}

// ---------- counts & limits ----------

function startOfLocalDay(d = new Date()) {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

/** Weeks start on Monday (local time). */
export function startOfLocalWeek(d = new Date()) {
  const day = startOfLocalDay(d);
  const offset = (day.getDay() + 6) % 7;
  day.setDate(day.getDate() - offset);
  return day;
}

function countSentSince(since: Date): number {
  const placeholders = SENT_STATUSES.map(() => "?").join(",");
  const row = db()
    .prepare(`SELECT COUNT(*) AS n FROM applications WHERE status IN (${placeholders}) AND submitted_at >= ?`)
    .get(...SENT_STATUSES, since.toISOString()) as { n: number };
  return row.n;
}

export function getUsage() {
  return { today: countSentSince(startOfLocalDay()), week: countSentSince(startOfLocalWeek()) };
}

export type SubmissionGate = { allowed: true } | { allowed: false; reason: string };

/**
 * Single gate every submission path MUST call immediately before submitting.
 * Per-company / per-role limits and duplicate checks are added with the rule engine.
 */
export function checkSubmissionGate(opts: { approved?: boolean } = {}): SubmissionGate {
  const control = getAgentControl();
  const settings = getAutomationSettings();
  const usage = getUsage();
  if (control.allPaused) return { allowed: false, reason: "All applications are paused" };
  if (control.status === "paused") return { allowed: false, reason: "Agent is paused" };
  if (control.cancelRequested) return { allowed: false, reason: "Current run was cancelled" };
  if (settings.mode === "manual") return { allowed: false, reason: "Automation mode is manual" };
  if (settings.mode === "approval" && !opts.approved) return { allowed: false, reason: "Approval mode: waiting for your approval" };
  if (usage.today >= settings.maxPerDay) return { allowed: false, reason: "Daily application limit reached" };
  if (usage.week >= settings.maxPerWeek) return { allowed: false, reason: "Weekly application limit reached" };
  return { allowed: true };
}

// ---------- schedule ----------

export function nextRunLabel(settings: AutomationSettings, from = new Date()): string {
  if (!settings.scheduleEnabled) return "Scheduling disabled";
  const [h, m] = settings.scheduleTime.split(":").map(Number);
  for (let i = 0; i < 8; i++) {
    const d = new Date(from.getFullYear(), from.getMonth(), from.getDate() + i, h, m, 0, 0);
    if (d <= from) continue;
    const dow = d.getDay();
    if (settings.weekdaysOnly && (dow === 0 || dow === 6)) continue;
    const when =
      i === 0 ? "Today" : i === 1 ? "Tomorrow" : d.toLocaleDateString("en-GB", { weekday: "long" });
    return `${when} at ${settings.scheduleTime}`;
  }
  return "Not scheduled";
}

// ---------- reusable answers ----------

export type ReusableAnswer = {
  id: number;
  question: string;
  kind: "static" | "profile_field" | "ai_template";
  answer: string;
  profileField: string;
  approved: boolean;
  updatedAt: string;
};

type AnswerRow = {
  id: number;
  question: string;
  kind: ReusableAnswer["kind"];
  answer: string;
  profile_field: string;
  approved: number;
  updated_at: string;
};

const toAnswer = (r: AnswerRow): ReusableAnswer => ({
  id: r.id,
  question: r.question,
  kind: r.kind,
  answer: r.answer,
  profileField: r.profile_field,
  approved: r.approved === 1,
  updatedAt: r.updated_at,
});

export function listAnswers(): ReusableAnswer[] {
  return (db().prepare("SELECT * FROM reusable_answers ORDER BY question COLLATE NOCASE").all() as AnswerRow[]).map(toAnswer);
}

export function createAnswer(input: ReusableAnswerInput): number {
  const t = now();
  const res = db()
    .prepare(
      `INSERT INTO reusable_answers (question, kind, answer, profile_field, approved, created_at, updated_at)
       VALUES (?, ?, ?, ?, 1, ?, ?)`,
    )
    .run(input.question, input.kind, input.answer, input.profileField, t, t);
  return Number(res.lastInsertRowid);
}

export function updateAnswer(id: number, input: ReusableAnswerInput) {
  db()
    .prepare(
      `UPDATE reusable_answers SET question = ?, kind = ?, answer = ?, profile_field = ?, updated_at = ? WHERE id = ?`,
    )
    .run(input.question, input.kind, input.answer, input.profileField, now(), id);
}

export function setAnswerApproved(id: number, approved: boolean) {
  db().prepare("UPDATE reusable_answers SET approved = ?, updated_at = ? WHERE id = ?").run(approved ? 1 : 0, now(), id);
}

export function deleteAnswer(id: number) {
  db().prepare("DELETE FROM reusable_answers WHERE id = ?").run(id);
}

// ---------- audit log ----------

export type AuditEntry = {
  id: number;
  ts: string;
  actor: string;
  action: string;
  detail: string | null;
  runId: string | null;
};

export function appendAudit(entry: {
  action: string;
  detail?: string;
  actor?: string;
  runId?: string;
  jobId?: number;
  applicationId?: number;
}) {
  db()
    .prepare(
      `INSERT INTO audit_log (run_id, ts, actor, action, detail, job_id, application_id) VALUES (?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(entry.runId ?? null, now(), entry.actor ?? "user", entry.action, entry.detail ?? null, entry.jobId ?? null, entry.applicationId ?? null);
}

export function listAudit(limit = 200): AuditEntry[] {
  const rows = db()
    .prepare("SELECT id, ts, actor, action, detail, run_id FROM audit_log ORDER BY id DESC LIMIT ?")
    .all(limit) as { id: number; ts: string; actor: string; action: string; detail: string | null; run_id: string | null }[];
  return rows.map((r) => ({ id: r.id, ts: r.ts, actor: r.actor, action: r.action, detail: r.detail, runId: r.run_id }));
}

// ---------- manual review queue ----------

export type ReviewItem = {
  id: number;
  title: string;
  reason: string;
  detail: string | null;
  status: ReviewStatus;
  createdAt: string;
};

export function listReviewItems(status: ReviewStatus | "all" = "open"): ReviewItem[] {
  const rows = (
    status === "all"
      ? db().prepare("SELECT * FROM review_queue ORDER BY id DESC LIMIT 200").all()
      : db().prepare("SELECT * FROM review_queue WHERE status = ? ORDER BY id DESC LIMIT 200").all(status)
  ) as { id: number; title: string; reason: string; detail: string | null; status: ReviewStatus; created_at: string }[];
  return rows.map((r) => ({ id: r.id, title: r.title, reason: r.reason, detail: r.detail, status: r.status, createdAt: r.created_at }));
}

export function countOpenReviewItems(): number {
  return (db().prepare("SELECT COUNT(*) AS n FROM review_queue WHERE status = 'open'").get() as { n: number }).n;
}

export function addReviewItem(item: { title: string; reason: string; detail?: string; jobId?: number; applicationId?: number }) {
  db()
    .prepare(
      `INSERT INTO review_queue (job_id, application_id, title, reason, detail, created_at) VALUES (?, ?, ?, ?, ?, ?)`,
    )
    .run(item.jobId ?? null, item.applicationId ?? null, item.title, item.reason, item.detail ?? null, now());
}

export function resolveReviewItem(id: number, status: Exclude<ReviewStatus, "open">) {
  db().prepare("UPDATE review_queue SET status = ?, resolved_at = ? WHERE id = ? AND status = 'open'").run(status, now(), id);
}
