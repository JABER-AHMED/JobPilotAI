import type { ReactNode } from "react";
import { MODE_META, type AutomationMode } from "@/lib/automation";

type Chip = { label: string; tone: "good" | "warn" | "idle" };

const DOT = { good: "bg-emerald-300", warn: "bg-amber-300", idle: "bg-slate-300" } as const;

function greeting(hour: number) {
  return hour < 5 ? "Working late" : hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";
}

/** Gradient welcome banner: who/when, what the agent is doing, and the main action (passed as children). */
export function Hero({
  name,
  mode,
  agentLabel,
  agentTone,
  nextRun,
  openReviews,
  summary,
  now,
  children,
}: {
  name: string;
  mode: AutomationMode;
  agentLabel: string;
  agentTone: Chip["tone"];
  nextRun: string;
  openReviews: number;
  summary: string;
  now: Date;
  children: ReactNode;
}) {
  const meta = MODE_META[mode];
  const chips: Chip[] = [
    { label: meta.label, tone: mode === "autonomous" ? "good" : mode === "approval" ? "warn" : "idle" },
    { label: agentLabel, tone: agentTone },
    { label: `Next run: ${nextRun}`, tone: "idle" },
    ...(openReviews > 0 ? [{ label: `${openReviews} need your review`, tone: "warn" as const }] : []),
  ];

  return (
    <section className="bg-brand fade-up relative overflow-hidden rounded-3xl p-6 text-white shadow-xl shadow-indigo-900/15 sm:p-8">
      <div aria-hidden className="pointer-events-none absolute -right-16 -top-24 size-72 rounded-full bg-white/10 blur-2xl" />
      <div aria-hidden className="pointer-events-none absolute -bottom-28 left-1/3 size-72 rounded-full bg-fuchsia-300/15 blur-3xl" />
      <div className="relative flex flex-col gap-8 lg:flex-row lg:items-center lg:justify-between">
        <div className="min-w-0">
          <p className="text-sm font-medium text-white/75">
            {now.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" })}
          </p>
          <h1 className="mt-1.5 text-3xl font-bold tracking-tight sm:text-4xl">
            {greeting(now.getHours())}, {name}
          </h1>
          <p className="mt-3 max-w-xl text-sm leading-relaxed text-white/85 sm:text-base">{summary}</p>
          <ul className="mt-5 flex flex-wrap gap-2">
            {chips.map((c) => (
              <li
                key={c.label}
                className="inline-flex items-center gap-2 rounded-full bg-white/15 px-3 py-1.5 text-xs font-medium ring-1 ring-white/20 backdrop-blur"
              >
                <span className={`size-2 rounded-full ${DOT[c.tone]}`} />
                {c.label}
              </li>
            ))}
          </ul>
        </div>
        <div className="shrink-0">{children}</div>
      </div>
    </section>
  );
}
