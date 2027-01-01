import { Suspense } from "react";
import { connection } from "next/server";
import { ProfileForm } from "@/components/forms/profile-form";
import { PageHeader } from "@/components/ui";
import { getApplicationProfile } from "@/server/repo";

async function Form() {
  await connection();
  const profile = await getApplicationProfile();
  return <ProfileForm initial={profile} />;
}

export default function ApplicationProfilePage() {
  return (
    <>
      <PageHeader
        title="Application Profile"
        description="Pre-approved answers the agent may reuse. The agent never invents answers: anything missing here goes to manual review."
      />
      <Suspense fallback={<p className="text-sm text-muted">Loading…</p>}>
        <Form />
      </Suspense>
    </>
  );
}