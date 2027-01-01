import { morningDigest } from "@/server/daily-discovery";
import { contacts, today } from "@/server/network";
import { getSession } from "@/lib/auth/session";
import Link from "next/link";
import { recruitmentSummary } from "@/server/recruitment";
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

export default async function Dashboard() {
  await connection();
  const [outcomes, recruiters, digest] = await Promise.all([recruitmentSummary(), contacts(), morningDigest()]);
  const day = today();
  const due = recruiters.filter(p => p.due && p.due <= day);
  const settings = await getAutomationSettings();
  const control = await getAgentControl();
  const usage = await getUsage();
  const stats = await getDashboardStats(14);
  const reviews = await countOpenReviewItems();
  const report = (await getLatestReport()) as AgentReport | null;
  const profile = await getApplicationProfile();
  const first = profile.fullName?.trim().split(/\s+/)[0] || "there";
  const hosted = process.env.VERCEL === "1";
  const daily = hosted && process.env.ENABLE_DAILY_DISCOVERY === "true" && settings.scheduleEnabled &&
    (await getSession())?.email === process.env.CRON_ACCOUNT_EMAIL?.trim().toLowerCase();
  const nextRun = hosted ? (daily ? (settings.weekdaysOnly ? "Weekdays, 08 UTC" : "Daily, 08 UTC") : "Manual") : nextRunLabel(settings);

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
        <RunAgentButton hosted={hosted} />
      </Hero>

      {digest && <section className="card-shadow rounded-2xl border border-border bg-surface p-5 space-y-2 text-sm">
        <h2 className="font-semibold">Morning discovery · {digest.day} UTC</h2>
        <p>{digest.status === "completed" ? `${digest.added ?? 0} new jobs · ${digest.qualified ?? 0} qualified at discovery` :
          digest.status === "running" ? "Started. Waiting for the final report." :
          "Discovery " + digest.status + ". Check your preferences and retry in Jobs."}</p>
        <div className="flex flex-wrap gap-4 font-medium text-primary">
          {digest.runId && !!digest.qualified && <Link href={"/jobs?recommended=1&run=" + digest.runId}>Review morning matches →</Link>}
          <Link href="/jobs">All jobs →</Link>
          <Link href="/audit-log">{digest.notices ? digest.notices + " source notices · " : ""}Audit log →</Link>
        </div>
      </section>}

      {due.length > 0 && <Link href="/network#recruiters" className="block rounded-2xl border border-warning/40 bg-warning/10 p-5">
        <h2 className="font-semibold">Recruiter follow-ups due · {due.length} →</h2>
        <p className="mt-1 break-words text-sm">{due.slice(0,3).map(p => p.name + " (" + p.company + ")").join(" · ")}</p>
      </Link>}

      <section className="card-shadow rounded-2xl border border-border bg-surface p-5 sm:p-6">
        <div className="mb-4 flex items-center justify-between gap-3">
          <h2 className="font-semibold">Interview progress</h2>
          <Link className="text-sm font-medium text-primary hover:underline" href="/applications">Update applications →</Link>
        </div>
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
          {[["Confirmed applications", outcomes.confirmed], ["Reached interview", outcomes.interviewed], ["Interview rate", outcomes.rate === null ? "—" : outcomes.rate + "%"], ["Offers", outcomes.offers]].map(([label, count]) => (
            <div key={label} className="rounded-xl bg-surface-2/70 p-4">
              <p className="text-2xl font-bold tabular-nums">{count}</p>
              <p className="text-xs text-muted">{label}</p>
            </div>
          ))}
        </div>
        <p className="mt-3 text-xs text-muted">Each confirmed application counts once. Log a screening, technical or final interview to include it in the interview rate.</p>
        <Link className="mt-3 inline-block text-sm font-semibold text-primary" href="/insights#conversion">Compare interview rates →</Link>
      </section>

      <KpiGrid stats={stats} usage={usage} minScore={settings.minMatchScore} />

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <ActivityCard stats={stats} className="lg:col-span-2" />
        <AutomationPanel hosted={hosted} mode={settings.mode} agent={control.status} allPaused={control.allPaused} />
      </div>

      <div className="grid grid-cols-1 gap-6 md:grid-cols-2 xl:grid-cols-3">
        <FunnelCard stats={stats} />
        <ScoreCard stats={stats} minScore={settings.minMatchScore} />
        <LimitsCard usage={usage} limits={{ day: settings.maxPerDay, week: settings.maxPerWeek }} nextRun={nextRun} />
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-5">
        <TopMatchesCard stats={stats} className="lg:col-span-3" />
        <div className="lg:col-span-2">
          <RecentActivityCard stats={stats} />
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 md:grid-cols-2 xl:grid-cols-3">
        <SourcesCard stats={stats} />
        <ApplicationStatusCard stats={stats} />
        <SkipReasonsCard stats={stats} />
      </div>

      <ReportCard report={report} />
    </div>
  );
}
