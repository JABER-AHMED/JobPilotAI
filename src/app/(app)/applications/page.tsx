import { applicationUrl } from "@/lib/automation/boards";
import { queueView, workerOnline } from "@/server/apply-queue";
import { requireUserId } from "@/server/pg";
import { AssistedPanel } from "@/components/applications/assisted-panel";
import { WorkerRefresh } from "@/components/applications/worker-refresh";
import { InterviewPanel } from "@/components/applications/interview-panel";
import { getAIProvider } from "@/server/ai";
import { confirmAppliedAction, recordStageAction, selectApplicationCvAction } from "@/app/actions";
import { getAutomationSettings } from "@/server/repo";
import { listMilestones, stages } from "@/server/recruitment";
import { connection } from "next/server";
import { ApproveButton } from "@/components/applications/approve-button";
import { PrepareButton } from "@/components/applications/prepare-button";
import { Badge, Button, EmptyState, PageHeader } from "@/components/ui";
import { APPLICATION_STATUS_LABEL } from "@/lib/status";
import { listApplications, listCvs } from "@/server/prep-repo";

async function List({searchParams}:PageProps<"/applications">) {
  await connection();

  const hosted = process.env.CV_STORAGE==="postgres";
  const [tasks, online, account, params, history, cvs, settings, provider] = await Promise.all([
    hosted ? queueView() : [], hosted && workerOnline(), requireUserId(), searchParams,
    listMilestones(), listCvs(), getAutomationSettings(), getAIProvider(),
  ]);
  const focus = Number(params.app);
  const pinned = tasks.map(t=>t.id);
  if (Number.isSafeInteger(focus) && focus > 0) pinned.push(focus);
  const apps = await listApplications(100,pinned);
  return (
    <>
    {hosted && <section id="worker" className="mb-5 space-y-2 rounded-2xl border border-border bg-surface p-5 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold">Assisted applications</h2>
        <Badge tone={online ? "success" : "neutral"}>{online ? "Worker recently online" : "Worker offline"}</Badge>
      </div>
      <p>Queue supported jobs, check the exact PDF and answers, then approve each submission. You can still apply manually.</p>
      <details>
        <summary className="cursor-pointer font-medium text-primary">Connect your Mac worker</summary>
        <p className="my-2">From the project directory on your trusted Mac with the restricted Neon configuration, run this command and leave it open.</p>
        <code className="block break-all rounded-lg bg-surface-2 p-3">npm run worker -- {account}</code>
      </details>
      {params.apply==="check" && <p role="status">No new request added. Check the draft, pending requests and CV. The queue holds 30 requests.</p>}
      {params.apply==="expired" && <p role="alert">This request changed or expired. Review its current status before continuing.</p>}
      {tasks.some(t=>["queued","inspecting","approved","sending"].includes(t.state) && !t.expired) && <WorkerRefresh/>}
    </section>}
    {!apps.length && <EmptyState title="No applications yet" description="Prepare qualified jobs to create applications." />}
    <ul className="space-y-3">
      {apps.map((a) => (
        <li id={`app-${a.id}`} key={a.id} className="card-shadow rounded-2xl border border-border bg-surface p-5 target:ring-2 target:ring-primary">
          <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-3">
            <div className="min-w-0">
              <a className="font-semibold hover:text-primary" href={a.url} target="_blank" rel="noopener noreferrer">{a.title} ↗</a>
              <p className="text-sm text-muted">
                {a.company}
                {a.cvVersion ? ` · CV: ${a.cvVersion}` : ""}
                {a.submittedAt ? ` · ${new Date(a.submittedAt).toLocaleString("en-GB", { hour12: false })}` : ""}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              {settings.mode === "approval" && process.env.VERCEL !== "1" && process.env.ENABLE_BROWSER_SUBMISSION === "true" && (a.status === "prepared" || a.status === "awaiting_approval") && <ApproveButton id={a.id} />}
              <Badge tone={a.status === "applied" ? "success" : a.status === "skipped_manual_review" || a.status === "submitted_uncertain" ? "warning" : "neutral"}>
                {APPLICATION_STATUS_LABEL[a.status]}
              </Badge>
            </div>
          </div>
          {hosted && a.cvVersion && <a className="mt-3 inline-block text-sm font-medium text-primary" href={`/api/applications/${a.id}/cv`}>Download application PDF ↓</a>}
          {hosted && (a.status==="prepared" || (a.status==="submitting" && tasks.some(t=>t.id===a.id))) && applicationUrl(a.url) &&
            <AssistedPanel id={a.id} task={tasks.find(t=>t.id===a.id)} online={online} />}
          {a.statusReason && <p className="mt-3 rounded-xl bg-warning/10 px-3 py-2 text-sm text-warning">{a.statusReason}</p>}
          {a.status === "applied" ? (
            <div className="mt-4 border-t border-border pt-4">
              <form action={recordStageAction.bind(null, a.id)} className="flex flex-wrap items-center gap-3 text-sm">
                <label htmlFor={`stage-${a.id}`} className="font-medium">Recruitment stage</label>
                <select id={`stage-${a.id}`} name="stage" key={history.get(a.id)?.length} defaultValue={history.get(a.id)?.[0]?.detail ?? "Applied"} className="rounded-xl border border-border bg-surface px-3 py-2">
                  {stages.map(stage => <option key={stage}>{stage}</option>)}
                </select>
                <Button type="submit">Update stage</Button>
              </form>
              <ol className="mt-2 flex flex-wrap gap-2 text-xs text-muted">
                {history.get(a.id)?.map((item, index) => <li key={index} className="rounded-lg bg-surface-2 px-2 py-1">{item.detail} · {new Date(item.ts).toLocaleDateString("en-GB")}</li>)}
              </ol>
              <InterviewPanel id={a.id} ai={!!provider} />
            </div>
          ) : a.status !== "submitting" && !tasks.some(t=>t.id===a.id && t.state!=="blocked" && a.status==="prepared") && (
            <div className="mt-4 flex flex-wrap items-start gap-4 text-sm">
              {(a.status === "prepared" || a.status === "awaiting_approval") && cvs.length > 0 && (
                <form action={selectApplicationCvAction.bind(null, a.id)} className="flex flex-wrap gap-2">
                  <select name="cv" aria-label="CV version" defaultValue="" className="max-w-60 rounded-xl border border-border bg-surface px-3 py-2" required>
                    <option value="" disabled>Choose a published CV</option>
                    {cvs.map(c => <option key={c.id} value={c.id}>{c.name} v{c.version}</option>)}
                  </select>
                  <Button type="submit">Use this CV</Button>
                </form>
              )}
              <details className="py-2">
                <summary className="cursor-pointer font-medium text-primary">Already applied?</summary>
                <form action={confirmAppliedAction.bind(null, a.id)} className="mt-2 space-y-3">
                  <label className="flex items-center gap-2"><input type="checkbox" name="confirmed" required /> I confirm this application has been sent.</label>
                  <Button type="submit">Mark as applied</Button>
                </form>
              </details>
            </div>
          )}
          {a.coverLetter && (
            <details className="mt-4 rounded-xl bg-surface-2/60 px-4 py-3 text-sm">
              <summary className="cursor-pointer text-xs font-medium text-muted hover:text-foreground">Cover letter</summary>
              <p className="mt-2 whitespace-pre-wrap">{a.coverLetter}</p>
            </details>
          )}
        </li>
      ))}
    </ul>
    </>
  );
}

export default function ApplicationsPage(props:PageProps<"/applications">) {
  return (
    <>
      <PageHeader title="Applications" description="Review your CV, confirm submissions and track interviews through to an offer." actions={<PrepareButton />} />
      <List {...props} />
    </>
  );
}
