import "server-only";
import { timingSafeEqual } from "node:crypto";
import { pool, sql, withUser } from "./pg";
import { getAgentControl, getAutomationSettings, getSetting, putSetting } from "./repo";
import { runDiscovery } from "./discovery";

export function authorizedCron(header: string | null, secret = process.env.CRON_SECRET) {
  if (!secret || secret.trim().length < 16 || !header) return false;
  const expected = Buffer.from("Bearer " + secret);
  const actual = Buffer.from(header);
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

const digestKey = "morning_discovery";
type Digest = {
  day: string;
  status: "running" | "completed" | "failed" | "cancelled";
  runId?: string;
  added?: number;
  qualified?: number;
  notices?: number;
};

export function morningDigest() {
  return getSetting<Digest>(digestKey);
}

// Vercel schedules are UTC. A single conditional write arbitrates concurrent deliveries across instances.
export async function dailyDiscovery(email: string, now = new Date(), discover = runDiscovery) {
  const [account] = await pool()`SELECT id FROM users WHERE email = ${email.trim().toLowerCase()}`;
  if (!account) return "unavailable";
  return withUser(account.id, async () => {
    const settings = await getAutomationSettings();
    const control = await getAgentControl();
    if (!settings.scheduleEnabled || control.status !== "idle" || control.allPaused || control.cancelRequested ||
        (settings.weekdaysOnly && [0, 6].includes(now.getUTCDay()))) return "skipped";
    const day = JSON.stringify(now.toISOString().slice(0, 10));
    const claimed = await sql`INSERT INTO settings (user_id, key, value)
      VALUES (current_user_id(), 'daily_discovery_utc', ${day})
      ON CONFLICT (user_id, key) DO UPDATE SET value=excluded.value, updated_at=now()
      WHERE settings.value < excluded.value RETURNING id`;
    if (!claimed.length) return "skipped";
    const digest: Digest = { day: now.toISOString().slice(0,10), status: "running" };
    await putSetting(digestKey, digest);
    try {
      const result = await discover({ trigger: "schedule", bounded: true });
      digest.status = !result.ok ? "failed" : result.stats?.cancelled ? "cancelled" : "completed";
      digest.runId = result.runId;
      digest.added = result.stats?.newJobs;
      digest.qualified = result.stats?.qualified;
      digest.notices = result.errors.length;
    } catch {
      digest.status = "failed";
    }
    await putSetting(digestKey, digest);
    return digest.status;
  });
}
