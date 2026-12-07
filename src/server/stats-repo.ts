import "server-only";
import { db } from "./db";
import { SENT_STATUSES } from "@/lib/status";
import { byHomeMarket, isSwedenJob } from "@/lib/engine/region";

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

/** Collapses numbers so "Match score 35 is below 80" and "Match score 42 is below 80" count as one reason. */
export const normalizeReason = (r: string) => r.replace(/\d+/g, "N").replace(/\s+/g, " ").trim();

const dayKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

export function getDashboardStats(days = 14, now = new Date()): DashboardStats {
  const d = db();
  const one = <T>(sql: string, ...p: (string | number)[]) => d.prepare(sql).get(...p) as T;
  const all = <T>(sql: string, ...p: (string | number)[]) => d.prepare(sql).all(...p) as T[];
  const sentPh = SENT_STATUSES.map(() => "?").join(",");

  const jobCounts = all<{ status: string; c: number }>("SELECT status, COUNT(*) c FROM jobs GROUP BY status");
  const by = (s: string) => jobCounts.find((r) => r.status === s)?.c ?? 0;
  const jobs = jobCounts.reduce((n, r) => n + r.c, 0);
  const apps = one<{ c: number }>("SELECT COUNT(*) c FROM applications").c;
  const sent = one<{ c: number }>(`SELECT COUNT(*) c FROM applications WHERE status IN (${sentPh})`, ...SENT_STATUSES).c;
  const avg = one<{ a: number | null }>("SELECT AVG(match_score) a FROM jobs WHERE match_score IS NOT NULL").a;
  const prepared = one<{ c: number }>("SELECT COUNT(*) c FROM applications WHERE status NOT IN ('failed','skipped_manual_review')").c;

  const scores = all<{ b: number; c: number }>(
    "SELECT MIN(match_score / 20, 4) b, COUNT(*) c FROM jobs WHERE match_score IS NOT NULL GROUP BY b",
  );
  const labels = ["0–19", "20–39", "40–59", "60–79", "80–100"];
  const scoreBuckets = labels.map((label, i) => ({ label, value: scores.find((r) => r.b === i)?.c ?? 0 }));

  const bySource = all<{ source: string; jobs: number; qualified: number }>(
    "SELECT source, COUNT(*) jobs, SUM(CASE WHEN status IN ('qualified','applied') THEN 1 ELSE 0 END) qualified FROM jobs GROUP BY source ORDER BY jobs DESC",
  );
  const applicationsByStatus = all<{ status: string; value: number }>(
    "SELECT status, COUNT(*) value FROM applications GROUP BY status ORDER BY value DESC",
  );

  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate() - (days - 1));
  const iso = start.toISOString();
  const disc = all<{ day: string; c: number }>("SELECT substr(discovered_at,1,10) day, COUNT(*) c FROM jobs WHERE discovered_at >= ? GROUP BY day", iso);
  const subm = all<{ day: string; c: number }>(
    `SELECT substr(submitted_at,1,10) day, COUNT(*) c FROM applications WHERE submitted_at >= ? AND status IN (${sentPh}) GROUP BY day`,
    iso,
    ...SENT_STATUSES,
  );
  const daily = Array.from({ length: days }, (_, i) => {
    const day = dayKey(new Date(start.getFullYear(), start.getMonth(), start.getDate() + i));
    return { day, discovered: disc.find((r) => r.day === day)?.c ?? 0, sent: subm.find((r) => r.day === day)?.c ?? 0 };
  });

  const topMatches = all<{ id: number; title: string; company: string; score: number; status: string; source: string; location: string | null }>(
    "SELECT id, title, company, match_score score, status, source, location FROM jobs WHERE match_score IS NOT NULL ORDER BY match_score DESC, id DESC LIMIT 500",
  )
    .map((j) => ({ ...j, domestic: isSwedenJob(j) }))
    .sort(byHomeMarket)
    .slice(0, 5)
    .map(({ id, title, company, score, status, source, domestic }) => ({ id, title, company, score, status, source, domestic }));

  const sweden = all<{ source: string; location: string | null; status: string }>("SELECT source, location, status FROM jobs").filter(isSwedenJob);
  const swedenQualified = sweden.filter((j) => j.status === "qualified" || j.status === "applied").length;

  const counts = new Map<string, number>();
  for (const r of all<{ decision_reasons: string | null }>("SELECT decision_reasons FROM jobs WHERE status IN ('skipped','review') AND decision_reasons IS NOT NULL")) {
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

  const recent = all<{ ts: string; action: string; detail: string | null }>("SELECT ts, action, detail FROM audit_log ORDER BY id DESC LIMIT 8");

  return {
    totals: { jobs, qualified: by("qualified") + by("applied"), skipped: by("skipped"), review: by("review"), applications: apps, sent, avgScore: avg === null ? null : Math.round(avg), swedenJobs: sweden.length, swedenQualified },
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
    topMatches,
    topSkipReasons,
    recent,
  };
}
