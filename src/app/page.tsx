import { Suspense } from "react";
import { connection } from "next/server";
import { AutomationPanel } from "@/components/dashboard/automation-panel";
import {
  ActivityCard,
  ApplicationStatusCard,
  FunnelCard,
  LimitsCard,
  RecentActivityCard,
  ScoreCard,
  SkipReasonsCard,
  SourcesCard,
  TopMatchesCard,
} from "@/components/dashboard/charts";
import { Hero } from "@/components/dashboard/hero";
import { KpiGrid } from "@/components/dashboard/kpi-grid";
import { ReportCard } from "@/components/dashboard/report-card";
import { RunAgentButton } from "@/components/dashboard/run-agent-button";
import type { AgentReport } from "@/lib/automation/report";
import { countOpenReviewItems, getAgentControl, getApplicationProfile, getAutomationSettings, getUsage, nextRunLabel } from "@/server/repo";
import { getDashboardStats } from "@/server/stats-repo";
import { getLatestReport } from "@/server/submit-repo";

function Skeleton() {
  return (
    <div className="space-y-6" aria-busy>
      <div className="h-56 animate-pulse rounded-3xl bg-surface-2" />
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-3 xl:grid-cols-6">
        {Array.from({ length: 6 }, (_, i) => (
          <div key={i} className="h-32 animate-pulse rounded-2xl bg-surface-2" />
        ))}
      </div>
      <div className="h-80 animate-pulse rounded-2xl bg-surface-2" />
    </div>
  );
}

async function Dashboard() {
  await connection();
  const settings = getAutomationSettings();
  const control = getAgentControl();
  const usage = getUsage();
  const stats = getDashboardStats(14);
  const reviews = countOpenReviewItems();
  const report = getLatestReport() as AgentReport | null;
  const first = getApplicationProfile().fullName?.trim().split(/\s+/)[0] || "there";
  const nextRun = nextRunLabel(settings);

  const agentLabel = control.allPaused ? "Paused" : control.status === "running" ? "Running" : control.status === "paused" ? "Agent paused" : "Idle";
  const agentTone = control.allPaused || control.status === "paused" ? "warn" : control.status === "running" ? "good" : "idle";
  const t = stats.totals;
  const summary =
    t.jobs === 0
      ? "No jobs yet — run the agent to discover your first matches."
      : `${t.qualified} of ${t.jobs} jobs qualify (${t.swedenQualified} in Sweden). ${reviews ? `${reviews} item${reviews === 1 ? "" : "s"} need your review.` : "Nothing needs your review."}`;

  return (
    <div className="space-y-6">
      <Hero
        name={first}
        mode={settings.mode}
        agentLabel={agentLabel}
        agentTone={agentTone}
        nextRun={nextRun}
        openReviews={reviews}
        summary={summary}
        now={new Date()}
      >
        <RunAgentButton />
      </Hero>

      <KpiGrid stats={stats} usage={usage} minScore={settings.minMatchScore} />

      <div className="grid gap-6 lg:grid-cols-3">
        <ActivityCard stats={stats} className="lg:col-span-2" />
        <AutomationPanel mode={settings.mode} agent={control.status} allPaused={control.allPaused} />
      </div>

      <div className="grid gap-6 md:grid-cols-2 xl:grid-cols-3">
        <FunnelCard stats={stats} />
        <ScoreCard stats={stats} minScore={settings.minMatchScore} />
        <LimitsCard usage={usage} limits={{ day: settings.maxPerDay, week: settings.maxPerWeek }} nextRun={nextRun} />
      </div>

      <div className="grid gap-6 lg:grid-cols-5">
        <TopMatchesCard stats={stats} className="lg:col-span-3" />
        <div className="lg:col-span-2">
          <RecentActivityCard stats={stats} />
        </div>
      </div>

      <div className="grid gap-6 md:grid-cols-2 xl:grid-cols-3">
        <SourcesCard stats={stats} />
        <ApplicationStatusCard stats={stats} />
        <SkipReasonsCard stats={stats} />
      </div>

      <ReportCard report={report} />
    </div>
  );
}

export default function Page() {
  return (
    <Suspense fallback={<Skeleton />}>
      <Dashboard />
    </Suspense>
  );
}
