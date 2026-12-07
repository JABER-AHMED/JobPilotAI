import Link from "next/link";
import { Suspense } from "react";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { CvEditor } from "@/components/cv/editor";
import { PageHeader } from "@/components/ui";
import { getCvDoc } from "@/server/cv-docs-repo";

async function Editor({ params }: { params: PageProps<"/cv-builder/[id]">["params"] }) {
  await connection();
  const { id } = await params;
  const doc = Number.isInteger(Number(id)) ? getCvDoc(Number(id)) : null;
  if (!doc) notFound();
  return <CvEditor id={doc.id} initial={{ name: doc.name, template: doc.template, data: doc.data }} />;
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
        <Editor params={props.params} />
      </Suspense>
    </>
  );
}
