import { Suspense } from "react";
import { connection } from "next/server";
import { AddJobForm } from "@/components/jobs/add-job-form";
import { DiscoveryControls } from "@/components/jobs/discovery-controls";
import { JobsList } from "@/components/jobs/jobs-list";
import { PageHeader } from "@/components/ui";
import { listJobs } from "@/server/jobs-repo";

async function Jobs() {
  await connection();
  return <JobsList jobs={listJobs(200)} />;
}

export default function JobsPage() {
  return (
    <>
      <PageHeader title="Jobs" description="Discovered, deduplicated and scored jobs." />
      <div className="mb-6 space-y-4">
        <DiscoveryControls />
        <AddJobForm />
      </div>
      <Suspense fallback={<p className="text-sm text-muted">Loading…</p>}>
        <Jobs />
      </Suspense>
    </>
  );
}
