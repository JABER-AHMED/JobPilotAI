import Link from "next/link";
import { Badge, Card, cx } from "@/components/ui";
import { Icon } from "@/components/ui/icons";
import { SOURCE_LABELS } from "@/lib/sources";
import { APPLICATION_STATUS_LABEL, type ApplicationStatus } from "@/lib/status";
import type { DashboardStats } from "@/server/stats-repo";

const PALETTE = ["bg-indigo-500", "bg-violet-500", "bg-sky-500", "bg-emerald-500", "bg-fuchsia-500", "bg-amber-500"];

const when = (iso: string) =>
  new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false });

function Empty({ children }: { children: string }) {
  return <p className="rounded-xl bg-surface-2/60 px-4 py-6 text-center text-sm text-muted">{children}</p>;
}

function Dot({ className }: { className: string }) {
  return <span className={cx("inline-block size-2.5 shrink-0 rounded-full", className)} />;
}

/** Jobs found vs applications sent, per day. */
export function ActivityCard({ stats, className }: { stats: DashboardStats; className?: string }) {
  const { daily } = stats;
  const max = Math.max(1, ...daily.map((d) => Math.max(d.discovered, d.sent)));
  const found = daily.reduce((n, d) => n + d.discovered, 0);
  const sent = daily.reduce((n, d) => n + d.sent, 0);
  return (
    <Card
      title={`Activity · last ${daily.length} days`}
      description={`${found} jobs discovered · ${sent} applications submitted`}
      className={className}
      action={
        <div className="flex items-center gap-4 text-xs text-muted">
          <span className="flex items-center gap-1.5">
            <Dot className="bg-indigo-500" /> Discovered
          </span>
          <span className="flex items-center gap-1.5">
            <Dot className="bg-emerald-500" /> Submitted
          </span>
        </div>
      }
    >
      <div className="flex gap-3">
        <div className="flex h-52 w-6 flex-col justify-between pb-6 text-right text-[10px] tabular-nums text-muted" aria-hidden>
          <span>{max}</span>
          <span>{Math.round(max / 2)}</span>
          <span>0</span>
        </div>
        <div className="relative min-w-0 flex-1" role="img" aria-label="Jobs discovered and applications submitted per day">
          <div className="absolute inset-x-0 top-0 flex h-[calc(100%-1.5rem)] flex-col justify-between" aria-hidden>
            {[0, 1, 2].map((i) => (
              <div key={i} className="border-t border-dashed border-border" />
            ))}
          </div>
          <div className="relative flex h-52 items-stretch gap-1 sm:gap-1.5">
            {daily.map((d, i) => (
              <div key={d.day} className="flex min-w-0 flex-1 flex-col" title={`${d.day}: ${d.discovered} discovered, ${d.sent} submitted`}>
                <div className="flex flex-1 items-end justify-center gap-0.5">
                  <div
                    className={cx("grow-y w-2 rounded-t-md sm:w-3", d.discovered ? "bg-linear-to-t from-indigo-500 to-violet-400" : "bg-border")}
                    style={{ height: d.discovered ? `${Math.max(4, (d.discovered / max) * 100)}%` : "2px", animationDelay: `${i * 30}ms` }}
                  />
                  <div
                    className={cx("grow-y w-2 rounded-t-md sm:w-3", d.sent ? "bg-linear-to-t from-emerald-500 to-emerald-300" : "bg-border")}
                    style={{ height: d.sent ? `${Math.max(4, (d.sent / max) * 100)}%` : "2px", animationDelay: `${i * 30 + 15}ms` }}
                  />
                </div>
                <span className="mt-2 h-4 text-center text-[10px] text-muted">{Number(d.day.slice(8))}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </Card>
  );
}

const FUNNEL_COLORS = ["bg-indigo-500", "bg-violet-500", "bg-fuchsia-500", "bg-emerald-500"];

export function FunnelCard({ stats }: { stats: DashboardStats }) {
  const top = Math.max(1, stats.funnel[0]?.value ?? 1);
  return (
    <Card title="Pipeline funnel" description="From discovery to submission.">
      <div className="space-y-4">
        {stats.funnel.map((f, i) => {
          const prev = i > 0 ? stats.funnel[i - 1].value : null;
          const conv = prev ? Math.min(100, Math.round((f.value / prev) * 100)) : null;
          return (
            <div key={f.label}>
              <div className="mb-1.5 flex items-baseline justify-between text-sm">
                <span className="font-medium">{f.label}</span>
                <span className="flex items-baseline gap-2">
                  {conv !== null && <span className="text-xs text-muted">{conv}%</span>}
                  <span className="font-bold tabular-nums">{f.value}</span>
                </span>
              </div>
              <div className="h-2.5 overflow-hidden rounded-full bg-surface-2">
                <div
                  className={cx("grow-x h-full rounded-full", FUNNEL_COLORS[i % FUNNEL_COLORS.length])}
                  style={{ width: `${f.value ? Math.max(3, (f.value / top) * 100) : 0}%`, animationDelay: `${i * 80}ms` }}
                />
              </div>
            </div>
          );
        })}
      </div>
    </Card>
  );
}

const BUCKET_COLORS = ["bg-slate-300 dark:bg-slate-600", "bg-slate-300 dark:bg-slate-600", "bg-slate-400 dark:bg-slate-500", "bg-amber-400", "bg-emerald-500"];

export function ScoreCard({ stats, minScore }: { stats: DashboardStats; minScore: number }) {
  const max = Math.max(1, ...stats.scoreBuckets.map((b) => b.value));
  return (
    <Card title="Match scores" description={`Jobs scoring ${minScore} or more qualify.`}>
      <div className="flex h-40 items-end gap-3">
        {stats.scoreBuckets.map((b, i) => (
          <div key={b.label} className="flex h-full flex-1 flex-col items-center justify-end gap-1.5">
            <span className="text-xs font-semibold tabular-nums">{b.value}</span>
            <div className="flex w-full flex-1 items-end">
              <div
                className={cx("grow-y w-full rounded-t-lg", BUCKET_COLORS[i], b.value === 0 && "opacity-40")}
                style={{ height: `${b.value ? Math.max(6, (b.value / max) * 100) : 3}%`, animationDelay: `${i * 70}ms` }}
              />
            </div>
          </div>
        ))}
      </div>
      <div className="mt-2 flex gap-3">
        {stats.scoreBuckets.map((b) => (
          <span key={b.label} className="flex-1 text-center text-[11px] text-muted">
            {b.label}
          </span>
        ))}
      </div>
    </Card>
  );
}

/** Donut showing today's application budget, plus the weekly budget. */
export function LimitsCard({
  usage,
  limits,
  nextRun,
}: {
  usage: { today: number; week: number };
  limits: { day: number; week: number };
  nextRun: string;
}) {
  const R = 52;
  const C = 2 * Math.PI * R;
  const frac = limits.day > 0 ? Math.min(1, usage.today / limits.day) : 1;
  const weekPct = limits.week > 0 ? Math.min(100, Math.round((usage.week / limits.week) * 100)) : 100;
  return (
    <Card title="Application budget" description="Your daily and weekly limits.">
      <div className="flex items-center gap-5">
        <div className="relative size-32 shrink-0">
          <svg viewBox="0 0 120 120" className="size-full -rotate-90" role="img" aria-label={`${usage.today} of ${limits.day} applications today`}>
            <defs>
              <linearGradient id="budget-ring" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0%" stopColor="#6366f1" />
                <stop offset="100%" stopColor="#a855f7" />
              </linearGradient>
            </defs>
            <circle cx="60" cy="60" r={R} fill="none" strokeWidth="11" className="stroke-surface-2" />
            <circle
              cx="60"
              cy="60"
              r={R}
              fill="none"
              strokeWidth="11"
              strokeLinecap="round"
              stroke="url(#budget-ring)"
              strokeDasharray={C}
              strokeDashoffset={C * (1 - frac)}
            />
          </svg>
          <div className="absolute inset-0 grid place-items-center text-center">
            <div>
              <p className="text-3xl font-bold leading-none tabular-nums">{usage.today}</p>
              <p className="mt-1 text-[11px] text-muted">of {limits.day} today</p>
            </div>
          </div>
        </div>
        <div className="min-w-0 flex-1 space-y-4">
          <div>
            <div className="mb-1.5 flex justify-between text-xs">
              <span className="font-medium">This week</span>
              <span className="tabular-nums text-muted">
                {usage.week} / {limits.week}
              </span>
            </div>
            <div className="h-2 overflow-hidden rounded-full bg-surface-2">
              <div className="bg-brand grow-x h-full rounded-full" style={{ width: `${weekPct}%` }} />
            </div>
          </div>
          <div className="flex items-start gap-2 text-xs text-muted">
            <Icon name="clock" className="mt-0.5 size-4 shrink-0" />
            <span>
              <span className="block font-medium text-foreground">Next scheduled run</span>
              {nextRun}
            </span>
          </div>
        </div>
      </div>
    </Card>
  );
}

export function TopMatchesCard({ stats, className }: { stats: DashboardStats; className?: string }) {
  return (
    <Card
      title="Top matches"
      description="Qualified jobs in Sweden appear first."
      className={className}
      action={
        <Link href="/jobs" className="text-xs font-medium text-primary hover:underline">
          All jobs →
        </Link>
      }
    >
      {stats.topMatches.length === 0 ? (
        <Empty>No qualified jobs yet.</Empty>
      ) : (
        <ul className="divide-y divide-border">
          {stats.topMatches.map((j, i) => (
            <li key={j.id} className="flex items-center gap-4 py-3 first:pt-0 last:pb-0">
              <span className="w-4 text-center text-xs font-semibold text-muted">{i + 1}</span>
              <div className="min-w-0 flex-1">
                <Link href={`/jobs?status=qualified&q=${encodeURIComponent(j.title.slice(0, 120))}`} className="block truncate text-sm font-semibold hover:text-primary">{j.title}</Link>
                <p className="mt-0.5 flex items-center gap-2 truncate text-xs text-muted">
                  <span className="truncate">
                    {j.company} · {SOURCE_LABELS[j.source] ?? j.source}
                  </span>
                  {j.domestic && <Badge tone="success">Sweden</Badge>}
                </p>
              </div>
              <span
                className={cx(
                  "grid size-11 shrink-0 place-items-center rounded-xl text-sm font-bold tabular-nums",
                  j.score >= 70 ? "bg-success/12 text-success" : j.score >= 50 ? "bg-warning/14 text-warning" : "bg-surface-2 text-muted",
                )}
                title={`Match score ${j.score}`}
              >
                {j.score}
              </span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

export function SourcesCard({ stats }: { stats: DashboardStats }) {
  const total = Math.max(1, stats.bySource.reduce((n, s) => n + s.jobs, 0));
  return (
    <Card title="Jobs by source" description="Where your jobs come from.">
      {stats.bySource.length === 0 ? (
        <Empty>No jobs yet.</Empty>
      ) : (
        <ul className="space-y-4">
          {stats.bySource.map((r, i) => (
            <li key={r.source}>
              <div className="mb-1.5 flex items-center justify-between gap-2 text-sm">
                <span className="flex min-w-0 items-center gap-2">
                  <Dot className={PALETTE[i % PALETTE.length]} />
                  <span className="truncate font-medium">{SOURCE_LABELS[r.source] ?? r.source}</span>
                </span>
                <span className="shrink-0 text-xs tabular-nums text-muted">
                  <span className="font-semibold text-foreground">{r.jobs}</span> · {r.qualified} qualified
                </span>
              </div>
              <div className="h-2 overflow-hidden rounded-full bg-surface-2">
                <div className={cx("grow-x h-full rounded-full", PALETTE[i % PALETTE.length])} style={{ width: `${(r.jobs / total) * 100}%` }} />
              </div>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

export function SkipReasonsCard({ stats }: { stats: DashboardStats }) {
  const max = Math.max(1, ...stats.topSkipReasons.map((r) => r.count));
  return (
    <Card title="Why jobs are skipped" description="Tune your settings using these.">
      {stats.topSkipReasons.length === 0 ? (
        <Empty>Nothing skipped yet.</Empty>
      ) : (
        <ul className="space-y-4">
          {stats.topSkipReasons.map((r) => (
            <li key={r.reason}>
              <div className="mb-1.5 flex items-start justify-between gap-3 text-sm">
                <span className="leading-snug">{r.reason}</span>
                <span className="font-semibold tabular-nums">{r.count}</span>
              </div>
              <div className="h-1.5 overflow-hidden rounded-full bg-surface-2">
                <div className="grow-x h-full rounded-full bg-rose-400" style={{ width: `${(r.count / max) * 100}%` }} />
              </div>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

const STATUS_DOT: Record<string, string> = {
  applied: "bg-emerald-500",
  submitted_uncertain: "bg-amber-500",
  skipped_manual_review: "bg-amber-500",
  failed: "bg-rose-500",
  submitting: "bg-sky-500",
};

export function ApplicationStatusCard({ stats }: { stats: DashboardStats }) {
  return (
    <Card title="Applications by status" description="Where each application stands.">
      {stats.applicationsByStatus.length === 0 ? (
        <Empty>No applications yet.</Empty>
      ) : (
        <ul className="space-y-1">
          {stats.applicationsByStatus.map((r) => (
            <li key={r.status} className="flex items-center justify-between gap-3 rounded-xl px-3 py-2.5 text-sm hover:bg-surface-2/70">
              <span className="flex min-w-0 items-center gap-2.5">
                <Dot className={STATUS_DOT[r.status] ?? "bg-indigo-500"} />
                <span className="truncate">{APPLICATION_STATUS_LABEL[r.status as ApplicationStatus] ?? r.status}</span>
              </span>
              <span className="font-semibold tabular-nums">{r.value}</span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

export function RecentActivityCard({ stats }: { stats: DashboardStats }) {
  return (
    <Card
      title="Recent activity"
      description="The latest agent actions."
      action={
        <Link href="/audit-log" className="text-xs font-medium text-primary hover:underline">
          Audit log →
        </Link>
      }
    >
      {stats.recent.length === 0 ? (
        <Empty>No activity yet.</Empty>
      ) : (
        <ol className="relative ml-1.5 space-y-4 border-l border-border pl-5">
          {stats.recent.map((r, i) => (
            <li key={i} className="relative">
              <span className="absolute -left-[1.6rem] top-1.5 size-2.5 rounded-full bg-primary ring-4 ring-surface" />
              <p className="truncate text-sm font-medium" title={r.detail ?? undefined}>
                {r.action}
              </p>
              <p className="text-xs text-muted">{when(r.ts)}</p>
            </li>
          ))}
        </ol>
      )}
    </Card>
  );
}
