import { pool, withUser } from "./pg";
import "server-only";
import { isScheduleDue, localDate } from "@/lib/automation/report";
import { getAutomation } from "./automation";
import { runAgent } from "./agent";
import { backupIfDue } from "./backup";
import { getAgentControl, getAutomationSettings, getSetting, putSetting } from "./repo";

const g = globalThis as unknown as { __jobpilotScheduler?: ReturnType<typeof setInterval> };

/** Starts the daily run once per day (weekdays by default) at the configured time. Returns true if a run started. */
export async function schedulerTick(now = new Date(), run: typeof runAgent = runAgent): Promise<boolean> {
  const settings = await getAutomationSettings();
  const lastRun = await getSetting<string>("scheduler_last_run_date");
  if (!isScheduleDue(settings, now, lastRun)) return false;
  const control = await getAgentControl();
  if (control.status === "paused") return false;
  await putSetting("scheduler_last_run_date", localDate(now));
  await run({ trigger: "schedule", automation: getAutomation() });
  return true;
}

export async function scheduleAccounts(now = new Date(), run = runAgent) {
  const users = await pool()<{ id: string }[]>`SELECT id FROM users`;
  for (const { id } of users) {
    try {
      await withUser(id, () => schedulerTick(now, run));
    } catch {
      console.error("Scheduler failed for account", id);
    }
  }
}

export function startScheduler() {
  if (g.__jobpilotScheduler || process.env.VERCEL === "1" || process.env.DISABLE_SCHEDULER === "true") return;
  let busy = false;
  g.__jobpilotScheduler = setInterval(async () => {
    if (busy) return;
    busy = true;
    try {
      await backupIfDue();
      await scheduleAccounts();
    } catch {
      console.error("Scheduler could not load accounts");
    } finally {
      busy = false;
    }
  }, 60_000);
  g.__jobpilotScheduler.unref?.();
}
