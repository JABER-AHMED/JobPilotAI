import { Suspense } from "react";
import { connection } from "next/server";
import { AutomationForm } from "@/components/forms/automation-form";
import { PageHeader } from "@/components/ui";
import { getAutomationSettings } from "@/server/repo";

async function Form() {
  await connection();
  return <AutomationForm initial={getAutomationSettings()} />;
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
