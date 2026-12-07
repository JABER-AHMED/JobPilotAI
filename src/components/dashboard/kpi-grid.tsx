import { Icon, type IconName } from "@/components/ui/icons";
import type { DashboardStats } from "@/server/stats-repo";

type Tone = "indigo" | "emerald" | "amber" | "violet" | "sky" | "cyan";

const TONES: Record<Tone, string> = {
  indigo: "bg-indigo-500/12 text-indigo-600 dark:text-indigo-300",
  emerald: "bg-emerald-500/12 text-emerald-600 dark:text-emerald-300",
  amber: "bg-amber-500/14 text-amber-600 dark:text-amber-300",
  violet: "bg-violet-500/12 text-violet-600 dark:text-violet-300",
  sky: "bg-sky-500/12 text-sky-600 dark:text-sky-300",
  cyan: "bg-cyan-500/12 text-cyan-600 dark:text-cyan-300",
};

function Kpi({ label, value, hint, icon, tone, delay }: { label: string; value: string | number; hint: string; icon: IconName; tone: Tone; delay: number }) {
  return (
    <div
      className="card-shadow fade-up rounded-2xl border border-border bg-surface p-4 transition hover:-translate-y-0.5 hover:border-primary/30 sm:p-5"
      style={{ animationDelay: `${delay}ms` }}
    >
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs font-medium text-muted">{label}</p>
        <span className={`grid size-8 place-items-center rounded-lg ${TONES[tone]}`}>
          <Icon name={icon} className="size-4" />
        </span>
      </div>
      <p className="mt-3 text-3xl font-bold tracking-tight tabular-nums">{value}</p>
      <p className="mt-1 truncate text-xs text-muted" title={hint}>
        {hint}
      </p>
    </div>
  );
}

export function KpiGrid({ stats, usage, minScore }: { stats: DashboardStats; usage: { today: number; week: number }; minScore: number }) {
  const t = stats.totals;
  return (
    <div className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-6">
      <Kpi label="Jobs discovered" value={t.jobs} hint={`${t.swedenJobs} in Sweden`} icon="search" tone="indigo" delay={40} />
      <Kpi label="Qualified" value={t.qualified} hint={`${t.swedenQualified} in Sweden · min ${minScore}`} icon="target" tone="emerald" delay={80} />
      <Kpi label="Needs review" value={t.review} hint={t.review > 0 ? "Waiting for you" : "All clear"} icon="alert" tone="amber" delay={120} />
      <Kpi label="Applications" value={t.applications} hint="Prepared and sent" icon="mail" tone="violet" delay={160} />
      <Kpi label="Submitted" value={t.sent} hint={`${usage.today} today · ${usage.week} this week`} icon="check" tone="sky" delay={200} />
      <Kpi label="Average score" value={t.avgScore ?? "–"} hint="Across all jobs" icon="trend" tone="cyan" delay={240} />
    </div>
  );
}
