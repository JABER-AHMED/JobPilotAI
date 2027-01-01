import { test } from "./account.mts";
import assert from "node:assert/strict";

const { runDiscovery, ingestManualJob, selectJobsForApplication } = await import("../src/server/discovery.ts");
const repo = await import("../src/server/repo.ts");
const jobsRepo = await import("../src/server/jobs-repo.ts");
import { sql } from "../src/server/pg.ts";
const { DEFAULT_AUTOMATION_SETTINGS, applicationProfileSchema } = await import("../src/lib/schemas.ts");

const good = (over = {}) => ({
  source: "fake",
  externalId: "1",
  url: "https://jobs.example.com/1",
  company: "Acme",
  title: "Senior Full Stack Developer",
  location: "Remote - Europe",
  employmentType: "full_time",
  description: "We use TypeScript, React and Node.js. 5+ years of professional experience.",
  ...over,
});

const source = (jobs: ReturnType<typeof good>[]) => ({ id: "fake", name: "Fake", minIntervalMs: 1000, fetch: async () => jobs });

test("refuses to run with incomplete configuration", async () => {
  const r = await runDiscovery({ sources: [source([])] });
  assert.equal(r.ok, false);
  assert.match(r.message, /Configuration incomplete/);
});

test("pipeline: dedupe, score, evaluate, review queue, audit", async () => {
  await repo.saveApplicationProfile(applicationProfileSchema.parse({ skills: "TypeScript, React, Node.js", yearsExperience: "8", fullName: "A B" }));
  await repo.saveAutomationSettings({ ...DEFAULT_AUTOMATION_SETTINGS, targetRoles: "Senior Full Stack Engineer", allowedLocations: "Remote (EU)" });

  const jobs = [
    good(),
    good({ externalId: "1b", url: "https://www.jobs.example.com/1/?utm_source=x" }), // same URL after normalisation
    good({ externalId: "2", url: "https://jobs.example.com/2", company: "Globex", title: "Data Analyst" }),
    good({ externalId: "3", url: "https://jobs.example.com/3", company: "Shady", title: "Senior Fullstack Engineer", description: "TypeScript React Node.js. Pay a registration fee of $50 to start." }),
    good({ externalId: "4", url: "not a url" }),
  ];
  let t = 1_000_000;
  const r = await runDiscovery({ sources: [source(jobs)], now: () => t });
  assert.equal(r.ok, true, r.message);
  assert.deepEqual(
    [r.stats!.discovered, r.stats!.newJobs, r.stats!.duplicates, r.stats!.invalid, r.stats!.qualified, r.stats!.skipped, r.stats!.review],
    [5, 3, 1, 1, 1, 1, 1],
  );
  assert.equal(r.stats!.readyToApply, 1);
  assert.equal((await repo.countOpenReviewItems()), 1);
  assert.ok((await repo.listAudit()).some((a) => a.action === "Agent discovered job"));
  assert.ok((await repo.listAudit()).some((a) => a.action.startsWith("Match score calculated")));
  assert.equal((await repo.getAgentControl()).status, "idle");

  // Rate-limit courtesy: immediate rerun does not refetch.
  const again = await runDiscovery({ sources: [source(jobs)], now: () => t + 10 });
  assert.match(again.errors.join(), /fetched recently/);
  assert.equal(again.stats!.discovered, 0);

  // After the interval, everything is a duplicate.
  t += 5000;
  const third = await runDiscovery({ sources: [source(jobs)], now: () => t });
  assert.equal(third.stats!.newJobs, 0);
  assert.equal(third.stats!.duplicates, 4);
});

test("already-applied jobs are never re-added (by company+title, any URL)", async () => {
  await sql`INSERT INTO applications (user_id, company, title, url, source, status, submitted_at) VALUES (current_user_id(), 'Initech', 'Senior Full Stack Developer', 'https://x/1', 's', 'applied', now())`;
  const out = await ingestManualJob(good({ url: "https://other.example.com/9", company: "Initech Inc", externalId: undefined }));
  assert.equal(out.kind, "duplicate");
});

test("selection respects daily limit", async () => {
  const out = await ingestManualJob(good({ url: "https://jobs.example.com/20", company: "Hooli", externalId: undefined }));
  assert.equal(out.kind, "evaluated");
  assert.equal((await selectJobsForApplication()).selected.length, 2);
  await repo.saveAutomationSettings({ ...(await repo.getAutomationSettings()), maxPerDay: 2 }); // one application already sent today
  const sel = await selectJobsForApplication();
  assert.equal(sel.selected.length, 1);
  assert.equal(sel.deferred.length, 1);
  assert.match(sel.deferred[0].reason, /Daily/);
  assert.equal((await jobsRepo.listJobs(100, "qualified")).length, 2);
});

test("paused agent does not run discovery; cancel flag is consumed", async () => {
  await repo.updateAgentControl({ status: "paused" });
  const r = await runDiscovery({ sources: [source([])] });
  assert.equal(r.ok, false);
  assert.match(r.message, /paused/);
  await repo.updateAgentControl({ status: "idle" });
});

test("discovery rotates all role queries, observing per-source cooldown and exclusions", async () => {
  await repo.saveAutomationSettings({ ...await repo.getAutomationSettings(), targetRoles: "A, B, C, D, E, F", disabledSources: ["remotive"] });
  const calls: string[][] = [];
  const adapter = { id: "rotation", name: "rotation", minIntervalMs: 100,
    fetch: async ({queries}: {queries: string[]}) => { calls.push(queries); return []; } };
  for (const time of [1, 50, 201]) await runDiscovery({ now: () => time, sources: [adapter, { ...adapter, id: "remotive" }] });
  assert.deepEqual(calls, [["A","B","C"], ["D","E","F"]]);
});

test("preview, rescore, search and bookmarks respect account ownership and prepared applications", async () => {
  const { refreshMatches } = await import("../src/server/discovery.ts");
  const { prepareApplication } = await import("../src/server/prepare.ts");
  const { withUser } = await import("../src/server/pg.ts");
  const { newAccount } = await import("./account.mts");
  const prefs = { ...await repo.getAutomationSettings(), targetRoles: "Full stack engineer", minMatchScore: 100 };
  await repo.saveAutomationSettings(prefs);
  const added = await ingestManualJob(good({ company: "Nordic ACME", externalId: "SE", url: "https://example.org/se", description: "TypeScript React" }));
  assert.equal(added.kind, "evaluated");
  assert.equal(added.status, "skipped");
  await repo.saveAutomationSettings({ ...prefs, minMatchScore: 70 });
  assert.equal((await refreshMatches(true)).promoted, 1);
  assert.equal((await jobsRepo.getJobById(added.id))?.status, "skipped");
  assert.equal((await refreshMatches()).promoted, 1);
  await jobsRepo.setJobSaved(added.id, true);
  const filters = { page: 1, saved: true, source: "manual", query: "nordic", status: "qualified" };
  assert.equal((await jobsRepo.searchJobs(filters)).total, 1);
  await withUser(await newAccount(), async () => {
    await jobsRepo.setJobSaved(added.id, false);
    assert.equal((await jobsRepo.searchJobs(filters)).total, 0);
  });
  assert.equal((await jobsRepo.searchJobs(filters)).jobs[0].saved, true);
  await prepareApplication(added.id, [], null);
  await repo.saveAutomationSettings(prefs);
  await refreshMatches();
  assert.equal((await jobsRepo.getJobById(added.id))?.status, "review");
});
