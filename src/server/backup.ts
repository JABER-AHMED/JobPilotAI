import "server-only";
import fs from "node:fs";
import path from "node:path";
import { databasePath, db } from "./db";
import { localDate } from "@/lib/automation/report";
import { appendAudit } from "./repo";

const FILE = /^jobpilot-(\d{4}-\d{2}-\d{2})\.db$/;
export const BACKUP_KEEP = 14;
export const BACKUP_HOUR = 2; // local time

export const backupDir = () => process.env.BACKUP_DIR ?? path.join(path.dirname(databasePath()), "backups");

/** Consistent snapshot of the live database (VACUUM INTO), then prunes to the newest `keep` files. Returns the path, or null if today's exists. */
export function runBackup(now = new Date(), keep = BACKUP_KEEP): string | null {
  const dir = backupDir();
  fs.mkdirSync(dir, { recursive: true });
  const dest = path.join(dir, `jobpilot-${localDate(now)}.db`);
  if (fs.existsSync(dest)) return null;
  const tmp = `${dest}.tmp`;
  fs.rmSync(tmp, { force: true });
  db().prepare("VACUUM INTO ?").run(tmp);
  fs.renameSync(tmp, dest);
  const old = fs.readdirSync(dir).filter((f) => FILE.test(f)).sort().reverse().slice(keep);
  for (const f of old) fs.rmSync(path.join(dir, f), { force: true });
  return dest;
}

/** Called by the scheduler every minute: at most one backup per day, after BACKUP_HOUR. */
export function backupIfDue(now = new Date()): boolean {
  if (now.getHours() < BACKUP_HOUR) return false;
  try {
    const file = runBackup(now);
    if (file) appendAudit({ action: "Database backup created", detail: path.basename(file), actor: "system" });
    return !!file;
  } catch (e) {
    appendAudit({ action: "Database backup failed", detail: e instanceof Error ? e.message : String(e), actor: "system" });
    return false;
  }
}
