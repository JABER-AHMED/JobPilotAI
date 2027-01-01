import { parseEnv } from "node:util";
import { lstatSync, readFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { pool, withUser } from "../src/server/pg.ts";
import { PlaywrightAutomation } from "../src/server/playwright-automation.ts";
import { processNext } from "../src/server/apply-worker.ts";
import { workerSeen } from "../src/server/apply-queue.ts";

const account = process.argv[2] ?? "";
if (!/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(account)) {
  console.error("Usage: npm run worker -- <account ID from Applications>");
  process.exit(1);
}
const file = ".env.vercel.local";
const stat = lstatSync(file);
if (!stat.isFile() || (stat.mode & 0o077)) throw Error("Restrict .env.vercel.local to its owner (chmod 600).");
const url = new URL(parseEnv(readFileSync(file,"utf8")).DATABASE_URL ?? "");
if (!url.hostname.endsWith(".neon.tech") || url.username!=="jobpilot_runtime" ||
    url.searchParams.get("sslmode")!=="verify-full" || !url.password) throw Error("Expected the restricted Neon runtime URL.");
const dir = mkdtempSync(join(tmpdir(),"jobpilot-worker-"));
Object.assign(process.env,{ DATABASE_URL:url.href, DATABASE_SSL:"true", CV_STORAGE:"postgres", CV_DIR:dir,
  VERCEL:"", DISABLE_SCHEDULER:"true", ENABLE_BROWSER_SUBMISSION:"false",
  JOBPILOT_ALLOW_PRIVATE_URLS:"", AI_ENABLED:"false", AUTOMATION_MODE:"manual" });
let stop = false;
for (const signal of ["SIGINT","SIGTERM"]) process.on(signal,()=>{ stop=true; });
try {
  const [user] = await pool()`SELECT id FROM users WHERE id=${account}`;
  if (!user) throw Error("Unknown account");
  const browser = new PlaywrightAutomation(true);
  await withUser(user.id,async()=>{
    console.log("JobPilot worker started. Only reviewed and explicitly approved submissions can be sent. Ctrl+C to stop.");
    let last = 0;
    while (!stop) {
      if (Date.now()-last>45000) { await workerSeen(); last=Date.now(); }
      if (!await processNext(browser)) await sleep(12000);
      else console.log("Processed a queue item. Check Applications for the result.");
    }
  });
} catch {
  console.error("Worker stopped. Check your account ID, restricted database access and Applications before restarting.");
  process.exitCode = 1;
} finally {
  await pool().end();
  rmSync(dir,{recursive:true,force:true});
}
