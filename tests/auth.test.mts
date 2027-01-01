import { test } from "./account.mts";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const dir = fs.mkdtempSync(path.join(process.env.JOBPILOT_TEST_DIR!, "jobpilot-auth-"));
process.env.BACKUP_DIR = path.join(dir, "backups");

const { createSession, verifySession, verifyPassword, hashPassword } = await import("../src/lib/auth/session.ts");
const { runBackup, backupIfDue, backupDir } = await import("../src/server/backup.ts");
const repo = await import("../src/server/repo.ts");

test("session identifies the user and rejects a modified token", async () => {
  const token = await createSession("user-a", "test@example.com");
  assert.equal((await verifySession(token))?.userId, "user-a");
  for (const bad of [undefined, "", "1.2.3", token + "abc"]) assert.equal(await verifySession(bad), null);
  const { SignJWT } = await import("jose");
  const expired = await new SignJWT({ userId: "user-a" }).setProtectedHeader({ alg: "HS256" })
    .setExpirationTime(1).sign(new TextEncoder().encode(process.env.AUTH_SECRET));
  assert.equal(await verifySession(expired), null);
});

test("password comparison", async () => {
  const hash = await hashPassword("correct horse");
  assert.equal(await verifyPassword("correct horse", hash), true);
  assert.equal(await verifyPassword("correct horse!", hash), false);
  assert.equal(await verifyPassword("", hash), false);
});

const { pool } = await import("../src/server/pg.ts");
const { ready, reserveAttempt, reserveSignupAddress, resetAttempts, registerAccount, registrationMode } = await import("../src/server/access.ts");

test("public signup rate limits survive email changes and successful registration",async () => {
  const attempts = await Promise.all(Array.from({length:8},()=>reserveSignupAddress("192.0.2.15")));
  assert.equal(attempts.filter(Boolean).length,5);
  await resetAttempts("test@example.org",true);
  assert.equal(await reserveSignupAddress("192.0.2.15"),false);
  assert.equal(await reserveSignupAddress("192.0.2.16"),true);
});

test("shared login attempts are atomic, expire and clear after a successful login", async () => {
  const email = "test-limits@example.org";
  assert.equal(await ready(),true);
  const results = await Promise.all(Array.from({length:10}, () => reserveAttempt(email,false)));
  assert.equal(results.filter(Boolean).length,5);
  assert.equal(await reserveAttempt(email.toUpperCase(),false),false);
  assert.equal(await reserveAttempt(email,true),true);
  await resetAttempts(email,false);
  assert.equal(await reserveAttempt(email,false),true);
  for (let i=0;i<4;i++) await reserveAttempt(email,false);
  assert.equal(await reserveAttempt(email,false),false);
  await pool()`UPDATE auth_attempts SET expires_at = now() - interval '1 minute' WHERE attempts=5`;
  assert.equal(await reserveAttempt(email,false),true);
});

test("invitations bind email, rotate, expire and can be consumed only once",async () => {
  const { execFileSync } = await import("node:child_process");
  const email = "new-invite@example.org";
  const issue = () => execFileSync(process.execPath,["scripts/invite.mjs",email],{encoding:"utf8"}).trim().split("\n").at(-1)!;
  const password = "a-long-test-password";
  const mode = process.env.REGISTRATION_MODE;
  try {
    process.env.REGISTRATION_MODE = "invalid";
    assert.equal(registrationMode(),"closed");
    assert.equal(await ready(),false);
    assert.equal(await registerAccount(email,password,""),null);
    process.env.REGISTRATION_MODE = "invite";
    const old = issue();
    const expired = issue();
    assert.equal(await registerAccount(email,password,old),null);
    await pool()`UPDATE registration_invites SET expires_at = now() - interval '1 hour' WHERE email = ${email}`;
    assert.equal(await registerAccount(email,password,expired),null);
    const code = issue();
    assert.equal(await registerAccount("other@example.org",password,code),null);
    const users = await Promise.all([registerAccount(email,password,code),registerAccount(email,password,code)]);
    assert.equal(users.filter(Boolean).length,1);
    assert.equal((await pool()`SELECT * FROM registration_invites WHERE email = ${email}`).length,0);
  } finally {
    if (mode === undefined) delete process.env.REGISTRATION_MODE;
    else process.env.REGISTRATION_MODE = mode;
  }
});

test("backup: consistent copy, once per day, keeps newest 14", async () => {
  await repo.appendAudit({ action: "seed", actor: "system" });
  const first = await runBackup(new Date(2026, 0, 1, 3));
  assert.ok(first && fs.existsSync(first));
  assert.equal(await runBackup(new Date(2026, 0, 1, 4)), null); // same day: no second backup
  for (let d = 2; d <= 20; d++) await runBackup(new Date(2026, 0, d, 3));
  const files = fs.readdirSync(backupDir()).filter((f) => f.endsWith(".sql")).sort();
  assert.equal(files.length, 14);
  assert.equal(files[0], "jobpilot-2026-01-07.sql");
  assert.equal(files.at(-1), "jobpilot-2026-01-20.sql");
  assert.ok(!fs.readdirSync(backupDir()).some((f) => f.endsWith(".tmp")));
});

test("backupIfDue waits until the backup hour", async () => {
  assert.equal(await backupIfDue(new Date(2026, 5, 1, 1, 30)), false);
  assert.equal(await backupIfDue(new Date(2026, 5, 1, 2, 5)), true);
  assert.equal(await backupIfDue(new Date(2026, 5, 1, 2, 6)), false);
});

test("external backup deployments can keep discovery scheduled without running pg_dump",async () => {
  const previous = process.env.DISABLE_BUILTIN_BACKUPS;
  try {
    process.env.DISABLE_BUILTIN_BACKUPS = "true";
    assert.equal(await backupIfDue(new Date(2026,6,2,12)),false);
    assert.ok(!fs.existsSync(path.join(backupDir(),"jobpilot-2026-07-02.sql")));
  } finally {
    if (previous === undefined) delete process.env.DISABLE_BUILTIN_BACKUPS;
    else process.env.DISABLE_BUILTIN_BACKUPS = previous;
  }
});
