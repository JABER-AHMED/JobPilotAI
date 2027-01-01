import Link from "next/link";
import { AddJobForm } from "@/components/jobs/add-job-form";
import { DiscoveryControls } from "@/components/jobs/discovery-controls";
import { JobsList } from "@/components/jobs/jobs-list";
import { Button, PageHeader } from "@/components/ui";
import { JOB_STATUS_LABEL } from "@/lib/engine/types";
import { PAGE_SIZE, searchJobs } from "@/server/jobs-repo";
import { listCvDocs } from "@/server/cv-docs-repo";
import { getAutomationSettings } from "@/server/repo";

const field = "min-w-0 rounded-xl border border-border bg-surface px-3 py-2.5 text-sm focus:outline-primary";
async function Jobs({ searchParams }: PageProps<"/jobs">) {
  const params = await searchParams;
  const value = (key: string) => typeof params[key] === "string" ? params[key].trim().slice(0, 120) : "";
  const jobId = Number(value("job"));
  const run = value("run");
  const recommended = value("recommended") === "1";
  const query = value("q"), status = recommended ? "" : value("status"), source = value("source"), saved = !recommended && value("saved") === "1";
  const page = Math.max(1, Math.min(100000, Math.floor(Number(value("page"))) || 1));
  const [{ jobs, total }, docs, settings] = await Promise.all([
    searchJobs({ jobId: Number.isSafeInteger(jobId) ? jobId : 0, query, status, source, saved, page, recommended, run }), listCvDocs(), getAutomationSettings(),
  ]);
  const href = (n: number, onlySaved = saved, picks = recommended, batch = run) => "/jobs?" + new URLSearchParams({
    run:batch, q: query, status: picks ? "" : status, source, saved: onlySaved ? "1" : "", recommended:picks ? "1" : "", page: String(n),
  });
  return (
    <section className="space-y-4">
      {value("apply")==="pdf" && <p role="alert" className="text-warning">Could not create the PDF. Try a published CV instead.</p>}
      {process.env.CV_STORAGE==="postgres" && <p className="text-sm text-muted">
        Apply with AI is available for qualified direct Lever and Greenhouse listings. <Link className="font-semibold text-primary" href="/applications#worker">Set up your Mac worker →</Link>
      </p>}
      <div className="flex items-center justify-between gap-3">
        <nav className="flex flex-wrap gap-3 text-sm font-semibold" aria-label="Job collections">
          <Link className={!saved && !recommended ? "text-primary" : "text-muted"} href={href(1, false, false,"")}>All jobs</Link>
          <Link className={recommended ? "text-primary" : "text-muted"} href={href(1,false,true,"")}>For you</Link>
          <Link className={saved ? "text-primary" : "text-muted"} href={href(1, true, false,"")}>Saved jobs</Link>
        </nav>
        <span className="text-sm text-muted">{total} results</span>
      </div>
      {!!jobId && <Link href="/jobs" className="text-sm text-primary">View all jobs →</Link>}
      {run && <p className="text-sm">Showing one discovery run. <Link className="text-primary" href={href(1,saved,recommended,"")}>Clear run filter</Link></p>}
      {recommended && <p className="text-sm text-muted">Unprepared roles ranked by fit. Saves and interviews lift similar titles. “Not interested” hides a listing and lowers others with the same title. Restore it in All jobs.</p>}
      <form key={href(page)} action="/jobs" className="grid gap-2 sm:grid-cols-2 xl:grid-cols-[1fr_auto_auto_auto_auto]">
        {run && <input type="hidden" name="run" value={run} />}
        {recommended && <input type="hidden" name="recommended" value="1" />}
        {saved && <input type="hidden" name="saved" value="1" />}
        <input aria-label="Search jobs" name="q" defaultValue={query} className={field} placeholder="Role, company, location or skill" />
        <select aria-label="Status" name="status" disabled={recommended} defaultValue={recommended ? "qualified" : status} className={field}>
          <option value="">All statuses</option>
          {Object.entries(JOB_STATUS_LABEL).map(([id,label]) => <option key={id} value={id}>{label}</option>)}
        </select>
        <select aria-label="Source" name="source" defaultValue={source} className={field}>
          <option value="">All sources</option><option value="jobtech">Platsbanken</option>
          <option value="greenhouse">Greenhouse</option><option value="lever">Lever</option>
          <option value="remotive">Remotive</option><option value="arbeitnow">Arbeitnow</option><option value="manual">Manual</option>
        </select>
        <Button type="submit" variant="primary">Search</Button>
        <Link className="self-center px-2 text-sm text-muted" href="/jobs">Reset</Link>
      </form>
      {jobs.length ? <JobsList jobs={jobs} docs={docs} minScore={settings.minMatchScore} /> :
        <p className="rounded-2xl border border-dashed border-border p-8 text-center text-sm text-muted">
          {saved ? "No saved jobs match. Save a role from All jobs to return to it here." : "No results. Try changing your filters or add a job above."}
        </p>}
      <nav className="flex justify-between gap-3 text-sm text-primary" aria-label="Job pages">
        {page > 1 && <Link href={href(page - 1)}>← Previous</Link>}
        {page * PAGE_SIZE < total && <Link className="ml-auto" href={href(page + 1)}>Next →</Link>}
      </nav>
    </section>
  );
}

export default function JobsPage(props: PageProps<"/jobs">) {
  return (
    <>
      <PageHeader title="Jobs" description="Find a role, check the requirements and tailor a CV." />
      <div className="mb-6 space-y-4"><DiscoveryControls /><AddJobForm /></div>
      <Jobs {...props} />
    </>
  );
}
