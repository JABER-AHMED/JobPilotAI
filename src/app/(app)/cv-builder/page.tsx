import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { createCvDocAction } from "@/app/actions";
import { DocActions } from "@/components/cv/doc-actions";
import { inputClass } from "@/components/forms/fields";
import { Badge, Button, Card, EmptyState, PageHeader } from "@/components/ui";
import { checkAts } from "@/lib/cv/ats";
import { TEMPLATES } from "@/lib/cv/templates";
import { listCvDocs } from "@/server/cv-docs-repo";

async function Docs() {
  await connection();
  const docs = await listCvDocs();
  if (docs.length === 0) return <EmptyState title="No CVs yet" description="Create your first CV above. It starts pre-filled from your application profile." />;
  return (
    <ul className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
      {docs.map((d) => {
        const score = checkAts(d.data).score;
        const tpl = TEMPLATES.find((t) => t.id === d.template);
        return (
          <li key={d.id} className="card-shadow flex min-w-0 flex-col rounded-2xl border border-border bg-surface p-5 transition hover:border-primary/40">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <Link href={`/cv-builder/${d.id}`} className="block truncate font-semibold hover:text-primary">
                  {d.name}
                </Link>
                <p className="mt-0.5 text-xs text-muted">
                  {tpl?.name} template · edited {new Date(d.updatedAt).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}
                </p>
              </div>
              <Badge tone={score >= 80 ? "success" : score >= 60 ? "warning" : "danger"}>ATS {score}</Badge>
            </div>
            <p className="mt-3 line-clamp-2 min-h-10 text-sm text-muted">{d.data.summary || "No summary yet."}</p>
            <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
              <Link href={`/cv-builder/${d.id}`} className="text-sm font-medium text-primary hover:underline">
                Edit →
              </Link>
              <DocActions id={d.id} name={d.name} />
            </div>
          </li>
        );
      })}
    </ul>
  );
}

export default function CvBuilderPage() {
  return (
    <>
      <PageHeader title="CV Builder" description="Build an ATS-friendly CV, check it against a job description, and let the agent attach it to applications." />
      <Card title="Create a new CV" description="Pick a template. You can switch any time.">
        <form action={createCvDocAction} className="space-y-5">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {TEMPLATES.map((t, i) => (
              <label key={t.id} className="cursor-pointer">
                <input type="radio" name="template" value={t.id} defaultChecked={i === 1} className="peer sr-only" />
                <span className="block h-full rounded-xl border border-border p-4 transition hover:border-primary/40 peer-checked:border-primary peer-checked:bg-primary/8 peer-checked:ring-2 peer-checked:ring-primary/30 peer-focus-visible:ring-2">
                  <span className="block text-sm font-semibold">{t.name}</span>
                  <span className="mt-1 block text-xs text-muted">{t.description}</span>
                  <span className="mt-2 block text-[11px] text-muted">Best for: {t.bestFor}</span>
                </span>
              </label>
            ))}
          </div>
          <div className="flex flex-wrap items-end gap-3">
            <label className="min-w-0 basis-60 grow">
              <span className="mb-1.5 block text-sm font-medium">CV name</span>
              <input name="name" required maxLength={80} defaultValue="My CV" className={inputClass} />
            </label>
            <Button type="submit" variant="primary">
              Create CV
            </Button>
          </div>
        </form>
      </Card>
      <h2 className="mb-4 mt-10 text-sm font-semibold">Your CVs</h2>
      <Suspense fallback={<p className="text-sm text-muted">Loading…</p>}>
        <Docs />
      </Suspense>
    </>
  );
}