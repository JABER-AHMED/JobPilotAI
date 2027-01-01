import { getAIProvider } from "@/server/ai";
import { getSetting } from "@/server/repo";
import { getJobById } from "@/server/jobs-repo";
import { tailorCv } from "@/lib/cv/tailor";
import Link from "next/link";
import { Suspense } from "react";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { CvEditor } from "@/components/cv/editor";
import { PageHeader } from "@/components/ui";
import { getCvDoc } from "@/server/cv-docs-repo";

async function Editor({ params, searchParams }: PageProps<"/cv-builder/[id]">) {
  await connection();
  const { id } = await params;
  const doc = Number.isInteger(Number(id)) ? await getCvDoc(Number(id)) : null;
  if (!doc) notFound();
  const jobId = Number(await getSetting<number>(`tailored_job:${doc.id}`) ?? (await searchParams).job);
  const job = Number.isSafeInteger(jobId) && jobId > 0 ? await getJobById(jobId) : null;
  const jobText = job ? job.title + "\n" + (job.description ?? "") : "";
  const { skills, evidence } = tailorCv(doc.data, jobText);
  return <>
    {job && <section className="mb-5 rounded-2xl border border-primary/20 bg-primary/5 p-5 text-sm">
      <h2 className="font-semibold">{job.title} · {job.company}</h2>
      <p className="mt-2">This copy prioritises relevant skills, projects and bullets. Your original stays unchanged.</p>
      <p className="mt-2 font-medium">{skills.length ? skills.join(" · ") : "No exact skill matches. Review the description before publishing."}</p>
      <ul className="mt-2 list-disc space-y-1 pl-5">{evidence.map((line,i) => <li key={i}>{line}</li>)}</ul>
    </section>}
    <CvEditor ai={!!getAIProvider()} jobId={job?.id} initialJobText={jobText} id={doc.id} initial={{ name: doc.name, template: doc.template, data: doc.data }} />
  </>;
}

export default function CvEditPage(props: PageProps<"/cv-builder/[id]">) {
  return (
    <>
      <PageHeader
        title="Edit CV"
        description="Changes appear in the preview as you type. Save, then download or publish."
        actions={
          <Link href="/cv-builder" className="text-sm font-medium text-primary hover:underline">
            ← All CVs
          </Link>
        }
      />
      <Suspense fallback={<p className="text-sm text-muted">Loading…</p>}>
        <Editor {...props} />
      </Suspense>
    </>
  );
}