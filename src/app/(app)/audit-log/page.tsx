import { Suspense } from "react";
import { connection } from "next/server";
import { EmptyState, PageHeader } from "@/components/ui";
import { listAudit } from "@/server/repo";

async function Log() {
  await connection();
  const entries = await listAudit();
  if (entries.length === 0) return <EmptyState title="No activity yet" description="Agent and user actions will be logged here." />;
  return (
    <ol className="card-shadow divide-y divide-border overflow-hidden rounded-2xl border border-border bg-surface">
      {entries.map((e) => (
        <li key={e.id} className="flex flex-col gap-1 px-5 py-3.5 text-sm transition hover:bg-surface-2/60 sm:flex-row sm:gap-4">
          <time dateTime={e.ts} className="w-44 shrink-0 font-mono text-xs text-muted sm:pt-0.5">
            {new Date(e.ts).toLocaleString("en-GB", { hour12: false })}
          </time>
          <div>
            <p className="font-medium">{e.action}</p>
            {e.detail && <p className="text-muted">{e.detail}</p>}
          </div>
          <span className="h-fit self-start rounded-full bg-surface-2 px-2.5 py-1 text-xs text-muted sm:ml-auto">{e.actor}</span>
        </li>
      ))}
    </ol>
  );
}

export default function AuditLogPage() {
  return (
    <>
      <PageHeader title="Audit Log" description="Every autonomous action, with timestamps." />
      <Suspense fallback={<p className="text-sm text-muted">Loading…</p>}>
        <Log />
      </Suspense>
    </>
  );
}