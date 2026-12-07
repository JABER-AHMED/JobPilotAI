import { Badge, EmptyState } from "@/components/ui";
import { JOB_STATUS_LABEL, type JobStatus } from "@/lib/engine/types";
import { isSwedenJob } from "@/lib/engine/region";
import type { JobRecord } from "@/server/jobs-repo";

const TONE: Record<JobStatus, "success" | "warning" | "danger" | "neutral"> = {
  new: "neutral",
  qualified: "success",
  skipped: "neutral",
  review: "warning",
  applied: "success",
};

export function JobsList({ jobs }: { jobs: JobRecord[] }) {
  if (jobs.length === 0) return <EmptyState title="No jobs yet" description="Run discovery or add a job manually." />;
  return (
    <ul className="space-y-3">
      {jobs.map((j) => (
        <li key={j.id} className="card-shadow rounded-2xl border border-border bg-surface p-5 transition hover:border-primary/40">
          <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-3">
            <div className="min-w-0">
              <a href={j.url} target="_blank" rel="noopener noreferrer" className="font-semibold hover:text-primary">
                {j.title}
              </a>
              <p className="text-sm text-muted">
                {j.company}
                {j.location ? ` · ${j.location}` : ""} · {j.source}
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              {isSwedenJob(j) && <Badge tone="success">Sweden</Badge>}
              {j.matchScore !== null && <Badge tone={j.matchScore >= 80 ? "success" : "neutral"}>{j.matchScore}%</Badge>}
              <Badge tone={TONE[j.status]}>{JOB_STATUS_LABEL[j.status]}</Badge>
            </div>
          </div>
          {(j.reasons.length > 0 || j.breakdown.length > 0) && (
            <details className="mt-4 rounded-xl bg-surface-2/60 px-4 py-3 text-sm">
              <summary className="cursor-pointer text-xs font-medium text-muted hover:text-foreground">Why this score?</summary>
              <ul className="mt-2 list-disc space-y-1 pl-5">
                {j.reasons.map((r) => (
                  <li key={r}>{r}</li>
                ))}
              </ul>
              <table className="mt-3 text-xs text-muted">
                <tbody>
                  {j.breakdown.map((c) => (
                    <tr key={c.key}>
                      <td className="pr-4">{c.label}</td>
                      <td className="pr-4 font-mono">
                        {c.points}/{c.max}
                      </td>
                      <td>{c.note}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </details>
          )}
        </li>
      ))}
    </ul>
  );
}
