import { getSession } from "@/lib/auth/session";
import { connection } from "next/server";
import { AutomationForm } from "@/components/forms/automation-form";
import { PageHeader } from "@/components/ui";
import { getAutomationSettings } from "@/server/repo";

async function Form() {
  await connection();
  const settings = await getAutomationSettings();
  const hosted = process.env.VERCEL === "1";
  const scheduled = process.env.ENABLE_DAILY_DISCOVERY === "true" &&
    (await getSession())?.email === process.env.CRON_ACCOUNT_EMAIL?.trim().toLowerCase();
  return <>
    {hosted && <p className="mb-4 rounded-xl bg-surface-2 p-4 text-sm">
      {!scheduled ? "Daily discovery is unavailable for this account on the host. You can still run discovery in Jobs." :
        settings.scheduleEnabled ? "Daily discovery enabled. Keep your skills and target roles up to date. Check the dashboard for the latest run." :
        "Daily discovery is available. Enable the daily run below and save your settings."}
    </p>}
    <AutomationForm initial={settings} hosted={hosted} />
  </>;
}

export default function AutomationSettingsPage() {
  return (
    <>
      <PageHeader title="Automation & Limits" description="Mode, limits, job preferences and schedule." />
      <Form />
    </>
  );
}
