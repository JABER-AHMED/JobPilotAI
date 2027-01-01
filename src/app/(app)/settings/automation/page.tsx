import { Suspense } from "react";
import { connection } from "next/server";
import { AutomationForm } from "@/components/forms/automation-form";
import { PageHeader } from "@/components/ui";
import { getAutomationSettings } from "@/server/repo";

async function Form() {
  await connection();
  const settings = await getAutomationSettings();
  return <AutomationForm initial={settings} hosted={process.env.VERCEL === "1"} />;
}

export default function AutomationSettingsPage() {
  return (
    <>
      <PageHeader title="Automation & Limits" description="Mode, limits, job preferences and schedule." />
      <Suspense fallback={<p className="text-sm text-muted">Loading…</p>}>
        <Form />
      </Suspense>
    </>
  );
}
