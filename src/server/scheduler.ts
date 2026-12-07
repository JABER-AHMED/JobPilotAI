import "server-only";
import { isScheduleDue, localDate } from "@/lib/automation/report";
import { getAutomation } from "./automation";
import { runAgent } from "./agent";
import { backupIfDue } from "./backup";
import { appendAudit, getAgentControl, getAutomationSettings, getSetting, putSetting } from "./repo";

const g = globalThis as unknown as { __jobpilotScheduler?: ReturnType<typeof setInterval> };

/** Starts the daily run once per day (weekdays by default) at the configured time. Returns true if a run started. */
export async function schedulerTick(now = new Date(), run: typeof runAgent = runAgent): Promise<boolean> {
  if (!isScheduleDue(getAutomationSettings(), now, getSetting<string>("scheduler_last_run_date"))) return false;
  if (getAgentControl().status === "paused") return false;
  putSetting("scheduler_last_run_date", localDate(now));
  await run({ trigger: "schedule", automation: getAutomation() });
  return true;
}

export function startScheduler() {
  if (g.__jobpilotScheduler) return;
  g.__jobpilotScheduler = setInterval(() => {
    backupIfDue();
    schedulerTick().catch((e) => appendAudit({ action: "Scheduler error", detail: e instanceof Error ? e.message : String(e), actor: "agent" }));
  }, 60_000);
  g.__jobpilotScheduler.unref?.();
}
