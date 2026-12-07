import { Suspense } from "react";
import { connection } from "next/server";
import { CvsManager } from "@/components/forms/cvs-manager";
import { PageHeader } from "@/components/ui";
import { listCvs } from "@/server/prep-repo";

async function Manager() {
  await connection();
  return <CvsManager cvs={listCvs()} />;
}

export default function CvsPage() {
  return (
    <>
      <PageHeader title="CVs" description="The agent picks the CV whose content best matches each job." />
      <Suspense fallback={<p className="text-sm text-muted">Loading…</p>}>
        <Manager />
      </Suspense>
    </>
  );
}
