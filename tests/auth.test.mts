import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "jobpilot-auth-"));
process.env.DATABASE_PATH = path.join(dir, "test.db");
process.env.BACKUP_DIR = path.join(dir, "backups");

const { createSession, verifySession, passwordMatches, LoginLimiter, SESSION_TTL_SECONDS } = await import("../src/lib/auth/session.ts");
const { runBackup, backupIfDue, backupDir } = await import("../src/server/backup.ts");
const repo = await import("../src/server/repo.ts");

test("session tokens verify, expire and reject tampering", async () => {
  const now = Date.now();
  const token = await createSession("secret", now);
  assert.equal(await verifySession(token, "secret", now), true);
  assert.equal(await verifySession(token, "other-secret", now), false);
  assert.equal(await verifySession(token, "secret", now + (SESSION_TTL_SECONDS + 5) * 1000), false);
  const [exp, sig] = token.split(".");
  assert.equal(await verifySession(`${Number(exp) + 100}.${sig}`, "secret", now), false);
  for (const bad of [undefined, "", "abc", "1.2.3", "x.y"]) assert.equal(await verifySession(bad, "secret", now), false);
});

test("password comparison", async () => {
  assert.equal(await passwordMatches("correct horse", "correct horse"), true);
  assert.equal(await passwordMatches("correct horse!", "correct horse"), false);
  assert.equal(await passwordMatches("", "correct horse"), false);
});

test("login limiter locks after repeated failures and expires", () => {
  const l = new LoginLimiter(3, 1000);
  assert.equal(l.locked(0), false);
  l.fail(0);
  l.fail(10);
  assert.equal(l.locked(20), false);
  l.fail(30);
  assert.equal(l.locked(40), true);
  assert.equal(l.locked(2000), false); // window passed
  l.fail(2000);
  l.reset();
  assert.equal(l.locked(2001), false);
});

test("backup: consistent copy, once per day, keeps newest 14", () => {
  repo.appendAudit({ action: "seed", actor: "system" });
  const first = runBackup(new Date(2026, 0, 1, 3));
  assert.ok(first && fs.existsSync(first));
  assert.equal(runBackup(new Date(2026, 0, 1, 4)), null); // same day: no second backup
  for (let d = 2; d <= 20; d++) runBackup(new Date(2026, 0, d, 3));
  const files = fs.readdirSync(backupDir()).filter((f) => f.endsWith(".db")).sort();
  assert.equal(files.length, 14);
  assert.equal(files[0], "jobpilot-2026-01-07.db");
  assert.equal(files.at(-1), "jobpilot-2026-01-20.db");
  assert.ok(!fs.readdirSync(backupDir()).some((f) => f.endsWith(".tmp")));
});

test("backupIfDue waits until the backup hour", () => {
  assert.equal(backupIfDue(new Date(2026, 5, 1, 1, 30)), false);
  assert.equal(backupIfDue(new Date(2026, 5, 1, 2, 5)), true);
  assert.equal(backupIfDue(new Date(2026, 5, 1, 2, 6)), false);
});
