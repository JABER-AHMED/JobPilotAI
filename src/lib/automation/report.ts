import type { AutomationSettings } from "@/lib/schemas";

const pad = (n: number) => String(n).padStart(2, "0");
export const localDate = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/** True when today's scheduled run should start now. `lastRunDate` makes it at most once per day. */
export function isScheduleDue(s: AutomationSettings, now: Date, lastRunDate: string | null): boolean {
  if (!s.scheduleEnabled) return false;
  const dow = now.getDay();
  if (s.weekdaysOnly && (dow === 0 || dow === 6)) return false;
  if (lastRunDate === localDate(now)) return false;
  return `${pad(now.getHours())}:${pad(now.getMinutes())}` >= s.scheduleTime;
}

export type AgentReport = {
  runId: string;
  trigger: string;
  startedAt: string;
  finishedAt: string;
  discovered: number;
  newJobs: number;
  strongMatches: number;
  skipped: number;
  averageScore: number | null;
  topMatch: { title: string; company: string; score: number } | null;
  submitted: { company: string; title: string; verified: boolean }[];
  manualReview: { company: string; reason: string }[];
  notes: string[];
  cancelled: boolean;
};

export function buildReportText(r: AgentReport): string {
  const L: string[] = ["JOBPILOT DAILY REPORT", ""];
  L.push(`Jobs discovered: ${r.discovered}`, `New jobs: ${r.newJobs}`, `Strong matches: ${r.strongMatches}`, "");
  L.push(`Applications submitted: ${r.submitted.length}`, "");
  L.push(`Skipped: ${r.skipped}`, `Manual review: ${r.manualReview.length}`, "");
  L.push(`Average match score: ${r.averageScore === null ? "n/a" : `${r.averageScore}%`}`, "");
  if (r.topMatch) L.push("Highest match:", `${r.topMatch.title} — ${r.topMatch.company} — ${r.topMatch.score}%`, "");
  if (r.submitted.length) {
    L.push("Applications:");
    for (const s of r.submitted) L.push(`${s.verified ? "✓" : "?"} ${s.company}${s.verified ? "" : " (verification uncertain)"}`);
    L.push("");
  }
  if (r.manualReview.length) {
    L.push("Manual review:");
    for (const m of r.manualReview) L.push(`⚠ ${m.company} — ${m.reason}`);
    L.push("");
  }
  if (r.cancelled) L.push("Run was cancelled before completion.", "");
  for (const n of r.notes) L.push(`Note: ${n}`);
  return L.join("\n").trimEnd();
}
