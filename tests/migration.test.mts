import { test } from "./account.mts";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { db } from "../src/server/db.ts";
import { pool, withUser } from "../src/server/pg.ts";
import { verifyPassword } from "../src/lib/auth/session.ts";
import { getApplicationByJob } from "../src/server/prep-repo.ts";
import { listJobs } from "../src/server/jobs-repo.ts";

test("migration preserves associations, JSON and credentials and refuses to replace an account", async () => {
  const file = join(process.env.JOBPILOT_TEST_DIR!, "legacy.db");
  process.env.DATABASE_PATH = file;
  const legacy = db();
  legacy.exec(`
    INSERT INTO jobs(id, source, url, company, title, discovered_at, decision_reasons)
      VALUES (9000, 'manual', 'https://example.org/1', 'Example', 'Developer', CURRENT_TIMESTAMP, '["matched"]');
    INSERT INTO applications(job_id, source, url, company, title, status, created_at)
      VALUES (9000, 'manual', 'https://example.org/1', 'Example', 'Developer', 'prepared', CURRENT_TIMESTAMP);
  `);
  legacy.close();
  const email = "migration@example.org";
  const run = () => execFileSync(process.execPath, ["--import", "tsx", "scripts/migrate-sqlite-to-pg.ts"], {
    stdio: "pipe", env: { ...process.env, SQLITE_PATH: file, MIGRATION_USER_EMAIL: email, MIGRATION_USER_PASSWORD: "fixture-password" },
  });
  run();
  assert.throws(run);
  const [user] = await pool()`SELECT * FROM users WHERE email = ${email}`;
  assert.ok(await verifyPassword("fixture-password", user.password_hash));
  await withUser(user.id, async () => {
    const [job] = await listJobs();
    assert.deepEqual(job.reasons, ["matched"]);
    assert.equal((await getApplicationByJob(job.id))?.status, "prepared");
  });
});
