import assert from "node:assert/strict";
import { test, newAccount } from "./account.mts";
import { withUser, sql } from "../src/server/pg.ts";
import { putSetting, getSetting, appendAudit, listAudit } from "../src/server/repo.ts";
import { createCvDoc, getCvDoc, deleteCvDoc } from "../src/server/cv-docs-repo.ts";
import { emptyCv } from "../src/lib/cv/schema.ts";
import { ingestManualJob } from "../src/server/discovery.ts";
import { listJobs } from "../src/server/jobs-repo.ts";
import { getDashboardStats } from "../src/server/stats-repo.ts";

test("accounts can import the same job and cannot access each other's settings, documents, audit or counts", async () => {
  const other = await newAccount();
  const job = { company: "Example", title: "Engineer", url: "https://example.org/job" };
  await putSetting("shared", "one");
  const id = await createCvDoc("Private", "modern", emptyCv());
  await ingestManualJob(job);
  await withUser(other, async () => {
    assert.equal(await getSetting("shared"), null);
    await putSetting("shared", "two");
    assert.equal(await getCvDoc(id), null);
    await deleteCvDoc(id);
    assert.deepEqual(await listAudit(), []);
    assert.equal((await getDashboardStats()).totals.jobs, 0);
    assert.equal((await ingestManualJob(job)).kind, "evaluated");
  });
  assert.equal((await listJobs()).length, 1);
  assert.equal((await getCvDoc(id))?.name, "Private");
  assert.equal(await getSetting("shared"), "one");
  await Promise.all(Array.from({ length: 20 }, async () => {
    assert.equal(await withUser(other, () => getSetting("shared")), "two");
    assert.equal(await getSetting("shared"), "one");
  }));
});

test("nested repository writes roll back with the transaction", async () => {
  await assert.rejects(sql.begin(async () => {
    await appendAudit({ action: "rolled back" });
    throw new Error("rollback");
  }), /rollback/);
  assert.equal((await listAudit()).some(a => a.action === "rolled back"), false);
});

test("PostgreSQL policies isolate rows even without an explicit user predicate", async () => {
  const other = await newAccount();
  await putSetting("isolation-check", 1);
  await withUser(other, () => putSetting("isolation-check", 2));
  await sql.begin(async tx => {
    await tx`SET LOCAL ROLE jobpilot_rls_test`;
    const rows = await tx`SELECT value FROM settings WHERE key = 'isolation-check'`;
    assert.equal(rows.length, 1);
    assert.equal(rows[0].value, "1");
    assert.equal((await tx`UPDATE settings SET value = '3' WHERE user_id = ${other}`).count, 0);
  });
  assert.equal(await withUser(other, () => getSetting("isolation-check")), 2);
});

import { boards, watch, unwatch, contacts, addContact, changeContact, today } from "../src/server/network.ts";
test("watchlists and recruiter reminders are private, editable and use Stockholm dates",async () => {
  const board = {company:"Atlas",platform:"greenhouse",slug:"atlas"};
  const data = {name:"Taylor",company:"Atlas",email:"",notes:"private",due:"2026-01-01"};
  const id = await addContact(data);
  await watch(board);
  await watch(board);
  await withUser(await newAccount(),async () => {
    assert.equal((await contacts()).length,0);
    assert.equal(await changeContact(id,"delete"),false);
    assert.equal((await boards()).length,0);
    await unwatch(board);
  });
  assert.equal((await boards()).length,1);
  assert.equal((await contacts())[0].notes,"private");
  await changeContact(id,"edit",{...data,notes:"updated"});
  await changeContact(id,"complete");
  assert.deepEqual((await contacts())[0],{...data,id,due:"",lastContact:today(),notes:"updated"});
  assert.equal(today(new Date("2026-06-01T22:30Z")),"2026-06-02");
  await changeContact(id,"delete");
  await unwatch(board);
  assert.equal((await boards()).length + (await contacts()).length,0);
});
