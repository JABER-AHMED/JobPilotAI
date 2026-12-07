import { Badge, Card } from "@/components/ui";
import { Icon } from "@/components/ui/icons";
import { buildReportText, type AgentReport } from "@/lib/automation/report";

const when = (iso: string) =>
  new Date(iso).toLocaleString("en-GB", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false });

function Stat({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="rounded-xl bg-surface-2/70 px-4 py-3">
      <p className="text-2xl font-bold tabular-nums">{value}</p>
      <p className="text-xs text-muted">{label}</p>
    </div>
  );
}

/** The latest agent run, shown as structured data instead of a text dump. */
export function ReportCard({ report }: { report: AgentReport | null }) {
  if (!report?.runId) {
    return (
      <Card title="Latest run" description="The agent's most recent report." className="h-full">
        <div className="grid place-items-center rounded-2xl border border-dashed border-border px-6 py-12 text-center">
          <span className="grid size-12 place-items-center rounded-2xl bg-primary/10 text-primary">
            <Icon name="sparkles" className="size-6" />
          </span>
          <p className="mt-4 font-semibold">No runs yet</p>
          <p className="mt-1 max-w-xs text-sm text-muted">Press “Run agent now” and the report will appear here.</p>
        </div>
      </Card>
    );
  }

  return (
    <Card
      title="Latest run"
      description={`${when(report.finishedAt || report.startedAt)} · ${report.trigger.replace("agent:", "")}`}
      className="h-full"
      action={report.cancelled ? <Badge tone="warning">Cancelled</Badge> : <Badge tone="success" dot>Completed</Badge>}
    >
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5">
        <Stat label="Discovered" value={report.discovered} />
        <Stat label="New jobs" value={report.newJobs} />
        <Stat label="Strong matches" value={report.strongMatches} />
        <Stat label="Skipped" value={report.skipped} />
        <Stat label="Avg. score" value={report.averageScore ?? "–"} />
      </div>

      {report.topMatch && (
        <div className="mt-4 flex items-center gap-3 rounded-xl border border-border px-4 py-3">
          <span className="grid size-9 place-items-center rounded-lg bg-success/12 text-success">
            <Icon name="target" className="size-4.5" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-xs text-muted">Best match</p>
            <p className="truncate text-sm font-semibold">
              {report.topMatch.title} <span className="font-normal text-muted">· {report.topMatch.company}</span>
            </p>
          </div>
          <Badge tone="success">{report.topMatch.score}</Badge>
        </div>
      )}

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <div>
          <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted">Submitted ({report.submitted.length})</h3>
          {report.submitted.length === 0 ? (
            <p className="text-sm text-muted">Nothing submitted in this run.</p>
          ) : (
            <ul className="space-y-1.5 text-sm">
              {report.submitted.map((s, i) => (
                <li key={i} className="flex items-center justify-between gap-2">
                  <span className="truncate">
                    {s.title} <span className="text-muted">· {s.company}</span>
                  </span>
                  <Badge tone={s.verified ? "success" : "warning"}>{s.verified ? "Verified" : "Uncertain"}</Badge>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div>
          <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted">Manual review ({report.manualReview.length})</h3>
          {report.manualReview.length === 0 ? (
            <p className="text-sm text-muted">Nothing needs your attention.</p>
          ) : (
            <ul className="space-y-1.5 text-sm">
              {report.manualReview.map((m, i) => (
                <li key={i} className="truncate" title={m.reason}>
                  {m.company} <span className="text-muted">· {m.reason}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      {report.notes.length > 0 && (
        <ul className="mt-4 space-y-1.5 rounded-xl bg-warning/10 px-4 py-3 text-xs text-warning">
          {report.notes.map((n, i) => (
            <li key={i}>{n}</li>
          ))}
        </ul>
      )}

      <details className="mt-4 text-sm">
        <summary className="cursor-pointer text-xs font-medium text-muted hover:text-foreground">Plain-text report</summary>
        <pre className="mt-2 overflow-x-auto whitespace-pre-wrap rounded-xl bg-surface-2 p-4 font-mono text-xs">{buildReportText(report)}</pre>
      </details>
    </Card>
  );
}
