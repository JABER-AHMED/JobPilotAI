import { Suspense } from "react";
import { connection } from "next/server";
import { ApproveButton } from "@/components/applications/approve-button";
import { PrepareButton } from "@/components/applications/prepare-button";
import { Badge, EmptyState, PageHeader } from "@/components/ui";
import { APPLICATION_STATUS_LABEL } from "@/lib/status";
import { listApplications } from "@/server/prep-repo";

async function List() {
  await connection();
  const apps = listApplications();
  if (apps.length === 0) return <EmptyState title="No applications yet" description="Prepare qualified jobs to create applications." />;
  return (
    <ul className="space-y-3">
      {apps.map((a) => (
        <li key={a.id} className="card-shadow rounded-2xl border border-border bg-surface p-5">
          <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-3">
            <div className="min-w-0">
              <p className="font-semibold">{a.title}</p>
              <p className="text-sm text-muted">
                {a.company}
                {a.cvVersion ? ` · CV: ${a.cvVersion}` : ""}
                {a.submittedAt ? ` · ${new Date(a.submittedAt).toLocaleString("en-GB", { hour12: false })}` : ""}
              </p>
            </div>
            <div className="flex items-center gap-3">
              {a.status === "awaiting_approval" && <ApproveButton id={a.id} />}
              <Badge tone={a.status === "applied" ? "success" : a.status === "skipped_manual_review" || a.status === "submitted_uncertain" ? "warning" : "neutral"}>
                {APPLICATION_STATUS_LABEL[a.status]}
              </Badge>
            </div>
          </div>
          {a.statusReason && <p className="mt-3 rounded-xl bg-warning/10 px-3 py-2 text-sm text-warning">{a.statusReason}</p>}
          {a.coverLetter && (
            <details className="mt-4 rounded-xl bg-surface-2/60 px-4 py-3 text-sm">
              <summary className="cursor-pointer text-xs font-medium text-muted hover:text-foreground">Cover letter &amp; answers</summary>
              <p className="mt-2 whitespace-pre-wrap">{a.coverLetter}</p>
            </details>
          )}
        </li>
      ))}
    </ul>
  );
}

export default function ApplicationsPage() {
  return (
    <>
      <PageHeader title="Applications" description="Prepared and submitted applications." actions={<PrepareButton />} />
      <Suspense fallback={<p className="text-sm text-muted">Loading…</p>}>
        <List />
      </Suspense>
    </>
  );
}
