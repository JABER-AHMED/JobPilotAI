import "server-only";
import { sql } from "./pg";
import { SENT_STATUSES } from "@/lib/status";
import { byHomeMarket, isSwedenJob } from "@/lib/engine/region";

const db = sql;

export type DashboardStats = {
  totals: { jobs: number; qualified: number; skipped: number; review: number; applications: number; sent: number; avgScore: number | null; swedenJobs: number; swedenQualified: number };
  funnel: { label: string; value: number }[];
  scoreBuckets: { label: string; value: number }[];
  bySource: { source: string; jobs: number; qualified: number }[];
  applicationsByStatus: { status: string; value: number }[];
  daily: { day: string; discovered: number; sent: number }[];
  topMatches: { id: number; title: string; company: string; score: number; status: string; source: string; domestic: boolean }[];
  topSkipReasons: { reason: string; count: number }[];
  recent: { ts: string; action: string; detail: string | null }[];
};

/** Collapses numbers so "Match score 35 is below 70" and "Match score 42 is below 70" count as one reason. */
export const normalizeReason = (r: string) => r.replace(/\d+/g, "N").replace(/\s+/g, " ").trim();

const dayKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

export async function getDashboardStats(days = 14, now = new Date()): Promise<DashboardStats> {
  const jobCounts = await db<{ status: string; c: number }[]>`SELECT status, COUNT(*)::int c FROM jobs WHERE user_id = current_user_id() GROUP BY status`;
  const by = (s: string) => jobCounts.find((r) => r.status === s)?.c ?? 0;
  const jobs = jobCounts.reduce((n, r) => n + r.c, 0);
  const apps = (await db`SELECT COUNT(*)::int c FROM applications WHERE user_id = current_user_id()`)[0]?.c ?? 0;
  const sent = (await db`SELECT COUNT(*)::int c FROM applications WHERE user_id = current_user_id() AND status = ANY(${SENT_STATUSES})`)[0]?.c ?? 0;
  const avg = (await db`SELECT AVG(match_score)::int a FROM jobs WHERE user_id = current_user_id() AND match_score IS NOT NULL`)[0]?.a ?? null;
  const prepared = (await db`SELECT COUNT(*)::int c FROM applications WHERE user_id = current_user_id() AND status NOT IN ('failed','skipped_manual_review')`)[0]?.c ?? 0;

  const scores = await db<{ b: number; c: number }[]>`SELECT LEAST(match_score / 20, 4)::int b, COUNT(*)::int c FROM jobs WHERE user_id = current_user_id() AND match_score IS NOT NULL GROUP BY b`;
  const labels = ["0–19", "20–39", "40–59", "60–79", "80–100"];
  const scoreBuckets = labels.map((label, i) => ({ label, value: scores.find((r) => r.b === i)?.c ?? 0 }));

  const bySource = await db<{ source: string; jobs: number; qualified: number }[]>`SELECT source, COUNT(*)::int jobs, SUM(CASE WHEN status IN ('qualified','applied') THEN 1 ELSE 0 END)::int qualified FROM jobs WHERE user_id = current_user_id() GROUP BY source ORDER BY jobs DESC`;
  const applicationsByStatus = await db<{ status: string; value: number }[]>`SELECT status, COUNT(*)::int value FROM applications WHERE user_id = current_user_id() GROUP BY status ORDER BY value DESC`;

  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate() - (days - 1));
  const iso = start.toISOString();
  const disc = await db<{ day: string; c: number }[]>`SELECT to_char(discovered_at, 'YYYY-MM-DD') "day", COUNT(*)::int c FROM jobs WHERE user_id = current_user_id() AND discovered_at >= ${iso} GROUP BY "day"`;
  const subm = await db<{ day: string; c: number }[]>`SELECT to_char(submitted_at, 'YYYY-MM-DD') "day", COUNT(*)::int c FROM applications WHERE user_id = current_user_id() AND submitted_at >= ${iso} AND status = ANY(${SENT_STATUSES}) GROUP BY "day"`;
  const daily = Array.from({ length: days }, (_, i) => {
    const day = dayKey(new Date(start.getFullYear(), start.getMonth(), start.getDate() + i));
    return { day, discovered: disc.find((r) => r.day === day)?.c ?? 0, sent: subm.find((r) => r.day === day)?.c ?? 0 };
  });

  const topMatches = await db<{ id: number; title: string; company: string; score: number; status: string; source: string; location: string | null }[]>`SELECT id, title, company, match_score score, status, source, location FROM jobs WHERE user_id = current_user_id() AND status = 'qualified' AND match_score IS NOT NULL ORDER BY match_score DESC, id DESC LIMIT 500`;
  const topMatchesMapped = topMatches
    .map((j) => ({ ...j, domestic: isSwedenJob(j) }))
    .sort(byHomeMarket)
    .slice(0, 5)
    .map(({ id, title, company, score, status, source, domestic }) => ({ id, title, company, score, status, source, domestic }));

  const sweden = (await db`SELECT source, location, status FROM jobs WHERE user_id = current_user_id()`) as { source: string; location: string | null; status: string }[];
  const swedenFiltered = sweden.filter(isSwedenJob);
  const swedenQualified = swedenFiltered.filter((j) => j.status === "qualified" || j.status === "applied").length;

  const counts = new Map<string, number>();
  for (const r of await db<{ decision_reasons: string | null }[]>`SELECT decision_reasons FROM jobs WHERE user_id = current_user_id() AND status IN ('skipped','review') AND decision_reasons IS NOT NULL`) {
    try {
      for (const reason of JSON.parse(r.decision_reasons ?? "[]") as string[]) {
        const k = normalizeReason(String(reason));
        counts.set(k, (counts.get(k) ?? 0) + 1);
      }
    } catch {
      /* ignore malformed rows */
    }
  }
  const topSkipReasons = [...counts].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([reason, count]) => ({ reason, count }));

  const recent = await db<{ ts: string; action: string; detail: string | null }[]>`SELECT ts, action, detail FROM audit_log WHERE user_id = current_user_id() ORDER BY id DESC LIMIT 8`;

  return {
    totals: { jobs, qualified: by("qualified") + by("applied"), skipped: by("skipped"), review: by("review"), applications: apps, sent, avgScore: avg === null ? null : Math.round(avg), swedenJobs: swedenFiltered.length, swedenQualified },
    funnel: [
      { label: "Discovered", value: jobs },
      { label: "Qualified", value: by("qualified") + by("applied") + by("review") },
      { label: "Prepared", value: prepared },
      { label: "Submitted", value: sent },
    ],
    scoreBuckets,
    bySource,
    applicationsByStatus,
    daily,
    topMatches: topMatchesMapped,
    topSkipReasons,
    recent,
  };
}