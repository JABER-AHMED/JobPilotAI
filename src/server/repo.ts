import "server-only";
import { sql } from "./pg";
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

export async function getSetting<T>(key: string): Promise<T | null> {
  const rows = await sql`SELECT value FROM settings WHERE user_id = current_user_id() AND key = ${key}`;
  if (rows.length === 0) return null;
  const val = rows[0].value;
  try {
    const parsed = JSON.parse(val as string) as T;
    if (typeof parsed === "string" && (parsed.startsWith("{") || parsed.startsWith("["))) return JSON.parse(parsed) as T;
    return parsed;
  } catch {
    return val as T;
  }
}

export async function putSetting(key: string, value: unknown) {
  await sql`
    INSERT INTO settings (user_id, key, value, updated_at) VALUES (current_user_id(), ${key}, ${JSON.stringify(value)}, ${now()})
    ON CONFLICT (user_id, key) DO UPDATE SET value = EXCLUDED.value, updated_at = EXCLUDED.updated_at
  `;
}

// ---------- application profile ----------

export async function getApplicationProfile(): Promise<ApplicationProfile> {
  return applicationProfileSchema.parse(await getSetting("application_profile") ?? {});
}

export async function saveApplicationProfile(profile: ApplicationProfile) {
  await putSetting("application_profile", profile);
}

// ---------- automation settings ----------

export async function getAutomationSettings(): Promise<AutomationSettings> {
  const stored = (await getSetting<Partial<AutomationSettings>>("automation_settings")) ?? {};
  const envMode = process.env.AUTOMATION_MODE;
  const base = { ...DEFAULT_AUTOMATION_SETTINGS, ...(envMode ? { mode: envMode } : {}), ...stored };
  const parsed = automationSettingsSchema.safeParse(base);
  const settings = parsed.success ? parsed.data : DEFAULT_AUTOMATION_SETTINGS;
  return process.env.VERCEL === "1" ? { ...settings, mode: "manual" as const } : settings;
}

export async function saveAutomationSettings(settings: AutomationSettings) {
  await putSetting("automation_settings", process.env.VERCEL === "1" ? { ...settings, mode: "manual" } : settings);
}

// ---------- agent control state ----------

export type AgentControl = {
  status: AgentStatus;
  allPaused: boolean;
  cancelRequested: boolean;
};

export async function getAgentControl(): Promise<AgentControl> {
  const stored = await getSetting<Partial<AgentControl>>("agent_control") ?? {};
  return { status: "idle", allPaused: false, cancelRequested: false, ...stored };
}

export async function updateAgentControl(patch: Partial<AgentControl>) {
  const current = await getAgentControl();
  await putSetting("agent_control", { ...current, ...patch });
}

// ---------- counts & limits ----------

function startOfLocalDay(d = new Date()) {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

export function startOfLocalWeek(d = new Date()) {
  const day = startOfLocalDay(d);
  const offset = (day.getDay() + 6) % 7;
  day.setDate(day.getDate() - offset);
  return day;
}

async function countSentSince(since: Date): Promise<number> {
  const rows = await sql`
    SELECT COUNT(*)::int AS n FROM applications
    WHERE user_id = current_user_id() AND status = ANY(${SENT_STATUSES}) AND submitted_at >= ${since.toISOString()}
  `;
  return rows[0]?.n ?? 0;
}

export async function getUsage() {
  return { today: await countSentSince(startOfLocalDay()), week: await countSentSince(startOfLocalWeek()) };
}

export type SubmissionGate = { allowed: true } | { allowed: false; reason: string };

export async function checkSubmissionGate(opts: { approved?: boolean; reviewedWorker?: boolean } = {}): Promise<SubmissionGate> {
  const control = await getAgentControl();
  const settings = await getAutomationSettings();
  const usage = await getUsage();
  if (control.allPaused) return { allowed: false, reason: "All applications are paused" };
  if (control.status === "paused") return { allowed: false, reason: "Agent is paused" };
  if (control.cancelRequested) return { allowed: false, reason: "Current run was cancelled" };
  if (settings.mode === "manual" && !opts.reviewedWorker) return { allowed: false, reason: "Automation mode is manual" };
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
    const when = i === 0 ? "Today" : i === 1 ? "Tomorrow" : d.toLocaleDateString("en-GB", { weekday: "long" });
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
  approved: boolean;
  updated_at: string;
};

const toAnswer = (r: AnswerRow): ReusableAnswer => ({
  id: r.id,
  question: r.question,
  kind: r.kind,
  answer: r.answer,
  profileField: r.profile_field,
  approved: r.approved,
  updatedAt: r.updated_at,
});

export async function listAnswers(): Promise<ReusableAnswer[]> {
  const rows = await sql<AnswerRow[]>`SELECT * FROM reusable_answers WHERE user_id = current_user_id() ORDER BY question`;
  return rows.map(toAnswer);
}

export async function createAnswer(input: ReusableAnswerInput): Promise<number> {
  const t = now();
  const rows = await sql`
    INSERT INTO reusable_answers (user_id, question, kind, answer, profile_field, approved, created_at, updated_at)
    VALUES (current_user_id(), ${input.question}, ${input.kind}, ${input.answer}, ${input.profileField}, true, ${t}, ${t})
    RETURNING id
  `;
  return rows[0].id;
}

export async function updateAnswer(id: number, input: ReusableAnswerInput) {
  await sql`
    UPDATE reusable_answers SET question = ${input.question}, kind = ${input.kind}, answer = ${input.answer},
      profile_field = ${input.profileField}, updated_at = ${now()} WHERE user_id = current_user_id() AND id = ${id}
  `;
}

export async function setAnswerApproved(id: number, approved: boolean) {
  await sql`UPDATE reusable_answers SET approved = ${approved}, updated_at = ${now()} WHERE user_id = current_user_id() AND id = ${id}`;
}

export async function deleteAnswer(id: number) {
  await sql`DELETE FROM reusable_answers WHERE user_id = current_user_id() AND id = ${id}`;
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

export async function appendAudit(entry: {
  action: string;
  detail?: string;
  actor?: string;
  runId?: string;
  jobId?: number;
  applicationId?: number;
}) {
  await sql`
    INSERT INTO audit_log (user_id, run_id, ts, actor, action, detail, job_id, application_id)
    VALUES (current_user_id(), ${entry.runId ?? null}, ${now()}, ${entry.actor ?? "user"}, ${entry.action}, ${entry.detail ?? null}, ${entry.jobId ?? null}, ${entry.applicationId ?? null})
  `;
}

export async function listAudit(limit = 200): Promise<AuditEntry[]> {
  const rows = await sql<{
    id: number; ts: string; actor: string; action: string; detail: string | null; run_id: string | null;
  }[]>`SELECT id, ts, actor, action, detail, run_id FROM audit_log WHERE user_id = current_user_id() ORDER BY id DESC LIMIT ${limit}`;
  return rows.map(r => ({ id: r.id, ts: r.ts, actor: r.actor, action: r.action, detail: r.detail, runId: r.run_id }));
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

export async function listReviewItems(status: ReviewStatus | "all" = "open"): Promise<ReviewItem[]> {
  type ReviewRow = {
    id: number;
    title: string;
    reason: string;
    detail: string | null;
    status: ReviewStatus;
    created_at: string;
  };
  const rows = status === "all"
    ? await sql<ReviewRow[]>`SELECT * FROM review_queue WHERE user_id = current_user_id() ORDER BY id DESC LIMIT 200`
    : await sql<ReviewRow[]>`SELECT * FROM review_queue WHERE user_id = current_user_id() AND status = ${status} ORDER BY id DESC LIMIT 200`;
  return rows.map(r => ({
    id: r.id, title: r.title, reason: r.reason, detail: r.detail, status: r.status, createdAt: r.created_at
  }));
}

export async function countOpenReviewItems(): Promise<number> {
  const rows = await sql`SELECT COUNT(*)::int AS n FROM review_queue WHERE user_id = current_user_id() AND status = 'open'`;
  return rows[0]?.n ?? 0;
}

export async function addReviewItem(item: { title: string; reason: string; detail?: string; jobId?: number; applicationId?: number }) {
  await sql`
    INSERT INTO review_queue (user_id, job_id, application_id, title, reason, detail, created_at)
    VALUES (current_user_id(), ${item.jobId ?? null}, ${item.applicationId ?? null}, ${item.title}, ${item.reason}, ${item.detail ?? null}, ${now()})
  `;
}

export async function resolveReviewItem(id: number, status: Exclude<ReviewStatus, "open">) {
  await sql`UPDATE review_queue SET status = ${status}, resolved_at = ${now()} WHERE user_id = current_user_id() AND id = ${id} AND status = 'open'`;
}
