import { applicationUrl } from "@/lib/automation/boards";
import { startAssisted } from "@/app/assisted";
import { getAIProvider } from "@/server/ai";
import { MatchPanel } from "./match-panel";
import Link from "next/link";
import { prepareJobAction, saveJobAction, tailorCvAction } from "@/app/actions";
import type { CvDoc } from "@/server/cv-docs-repo";
import { Badge, Button, EmptyState } from "@/components/ui";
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

export async function JobsList({ jobs, docs, minScore }: { jobs: (JobRecord & { saved: boolean; dismissed:boolean; adjustment:number })[]; docs: CvDoc[]; minScore: number }) {
  if (jobs.length === 0) return <EmptyState title="No jobs yet" description="Run discovery or add a job manually." />;
  const evidenceDocs = docs.map(({ id, name }) => ({ id, name }));
  const ai = !!(await getAIProvider());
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
              {j.matchScore !== null && <Badge tone={j.matchScore >= minScore && j.status === "qualified" ? "success" : "neutral"}>{j.matchScore}/100</Badge>}
              <Badge tone={TONE[j.status]}>{JOB_STATUS_LABEL[j.status]}</Badge>
            </div>
          </div>
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <form action={saveJobAction.bind(null, j.id, !j.saved)}>
              <Button type="submit" aria-pressed={j.saved}>{j.saved ? "★ Saved" : "☆ Save"}</Button>
            </form>
            {(j.status === "qualified" || j.dismissed) && <form action={saveJobAction.bind(null, j.id, j.dismissed ? false : "dismiss")}>
              <Button type="submit">{j.dismissed ? "Restore recommendation" : "Not interested"}</Button>
            </form>}
            {j.status === "qualified" && !j.dismissed && <form action={prepareJobAction.bind(null, j.id)}>
              <Button type="submit" variant="primary">Prepare application</Button>
            </form>}
            {docs.length ? (
              <form action={tailorCvAction.bind(null, j.id)} className="flex max-w-full flex-wrap gap-2">
                <select name="doc" aria-label="Base CV" className="max-w-52 rounded-xl border border-border bg-surface px-3 py-2 text-sm">
                  {docs.map(doc => <option key={doc.id} value={doc.id}>{doc.name}</option>)}
                </select>
                <Button type="submit">Tailor a copy</Button>
              </form>
            ) : <Link className="text-sm font-medium text-primary" href="/cv-builder">Create a base CV →</Link>}
          </div>
          {process.env.CV_STORAGE==="postgres" && j.status==="qualified" && !j.dismissed && applicationUrl(j.url) &&
            <details className="mt-3 rounded-xl border border-primary/30 bg-surface-2 p-4 text-sm">
              <summary className="cursor-pointer font-semibold text-primary">Apply with AI</summary>
              <form action={startAssisted.bind(null,j.id)} className="mt-3 space-y-3">
                <p>Your Mac worker will inspect this form. You review the answers and approve before it fills or sends anything.
                  Existing drafts keep their CV and letter.</p>
                <label className="block">CV for a new draft
                  <select name="doc" className="mt-1 block w-full min-w-0 rounded-lg border border-border bg-surface p-2">
                    <option value="">Best matching published CV</option>
                    {docs.map(doc=><option key={doc.id} value={doc.id}>Tailor a copy of {doc.name}</option>)}
                  </select>
                </label>
                {ai ? <label className="flex items-start gap-2"><input type="checkbox" name="draft" className="mt-1" />
                  Use Anthropic for a new cover letter. Sends profile excerpts and job details. Counts toward your AI limit.</label> :
                  <p>Local matching and a template letter are available. Enable Anthropic in Settings for AI drafting.</p>}
                <Button type="submit" variant="primary">Queue for review</Button>
              </form>
            </details>}
          {j.dismissed && <p className="mt-3 text-xs text-muted">Hidden from For you and bulk preparation. Restore to reconsider this job.</p>}
          {!!j.adjustment && <p className="mt-3 text-xs text-muted">
            Ranked {j.adjustment > 0 ? "higher" : "lower"} based on your feedback and interview history for this title. Match score unchanged.
          </p>}
          {j.description && <MatchPanel jobId={j.id} docs={evidenceDocs} ai={ai} />}
          {j.description && <details className="mt-3 text-sm">
            <summary className="cursor-pointer font-medium text-primary">Job description</summary>
            <p className="mt-2 max-h-80 overflow-auto whitespace-pre-wrap break-words leading-6">{j.description}</p>
          </details>}
          {(j.reasons.length > 0 || j.breakdown.length > 0) && (
            <details className="mt-4 overflow-auto rounded-xl bg-surface-2/60 px-4 py-3 text-sm">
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
