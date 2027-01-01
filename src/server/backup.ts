import "server-only";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { localDate } from "@/lib/automation/report";


const FILE = /^jobpilot-(\d{4}-\d{2}-\d{2})\.sql$/;
export const BACKUP_KEEP = 14;
export const BACKUP_HOUR = 2; // local time

export const backupDir = () => process.env.BACKUP_DIR ?? path.join(/* turbopackIgnore: true */ process.cwd(), "data", "backups");

/** Consistent snapshot of the live database (pg_dump), then prunes to the newest `keep` files. Returns the path, or null if today's exists. */
export async function runBackup(now = new Date(), keep = BACKUP_KEEP): Promise<string | null> {
  const dir = backupDir();
  fs.mkdirSync(dir, { recursive: true });
  const dest = path.join(dir, `jobpilot-${localDate(now)}.sql`);
  if (fs.existsSync(dest)) return null;

  const dbUrl = process.env.DATABASE_URL;
  if (!dbUrl) throw new Error("DATABASE_URL not set");

  const tmp = `${dest}.tmp`;
  try {
    // Use pg_dump to create a consistent backup
    execFileSync("pg_dump", [dbUrl, "--no-owner", "--no-privileges", "--format=plain", "--file", tmp], { stdio: "ignore" });
    fs.renameSync(tmp, dest);

    const old = fs.readdirSync(/*turbopackIgnore: true*/ dir).filter((f) => FILE.test(f)).sort().reverse().slice(keep);
    for (const f of old) fs.rmSync(/*turbopackIgnore: true*/ path.join(/*turbopackIgnore: true*/ dir, f), { force: true });
    return dest;
  } catch (e) {
    fs.rmSync(tmp, { force: true });
    throw e;
  }
}

/** Called by the scheduler every minute: at most one backup per day, after BACKUP_HOUR. */
export function backupIfDue(now = new Date()): Promise<boolean> {
  if (process.env.DISABLE_BUILTIN_BACKUPS === "true" || now.getHours() < BACKUP_HOUR) return Promise.resolve(false);
  return runBackup(now)
    .then(Boolean)
    .catch(() => {
      console.error("Database backup failed. Check pg_dump and backup storage.");
      return false;
    });
}
