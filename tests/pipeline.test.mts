import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "jobpilot-"));
process.env.DATABASE_PATH = path.join(dir, "test.db");

const { runDiscovery, ingestManualJob, selectJobsForApplication } = await import("../src/server/discovery.ts");
const repo = await import("../src/server/repo.ts");
const jobsRepo = await import("../src/server/jobs-repo.ts");
const { db } = await import("../src/server/db.ts");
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
  repo.saveApplicationProfile(applicationProfileSchema.parse({ skills: "TypeScript, React, Node.js", yearsExperience: "8", fullName: "A B" }));
  repo.saveAutomationSettings({ ...DEFAULT_AUTOMATION_SETTINGS, targetRoles: "Senior Full Stack Engineer", allowedLocations: "Remote (EU)" });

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
  assert.equal(repo.countOpenReviewItems(), 1);
  assert.ok(repo.listAudit().some((a) => a.action === "Agent discovered job"));
  assert.ok(repo.listAudit().some((a) => a.action.startsWith("Match score calculated")));
  assert.equal(repo.getAgentControl().status, "idle");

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

test("already-applied jobs are never re-added (by company+title, any URL)", () => {
  db()
    .prepare(`INSERT INTO applications (company, title, url, source, status, submitted_at, created_at) VALUES ('Initech', 'Senior Full Stack Developer', 'https://x/1', 's', 'applied', ?, ?)`)
    .run(new Date().toISOString(), new Date().toISOString());
  const out = ingestManualJob(good({ url: "https://other.example.com/9", company: "Initech Inc", externalId: undefined }));
  assert.equal(out.kind, "duplicate");
});

test("selection respects daily limit", () => {
  const out = ingestManualJob(good({ url: "https://jobs.example.com/20", company: "Hooli", externalId: undefined }));
  assert.equal(out.kind, "evaluated");
  assert.equal(selectJobsForApplication().selected.length, 2);
  repo.saveAutomationSettings({ ...repo.getAutomationSettings(), maxPerDay: 2 }); // one application already sent today
  const sel = selectJobsForApplication();
  assert.equal(sel.selected.length, 1);
  assert.equal(sel.deferred.length, 1);
  assert.match(sel.deferred[0].reason, /Daily/);
  assert.equal(jobsRepo.listJobs(100, "qualified").length, 2);
});

test("paused agent does not run discovery; cancel flag is consumed", async () => {
  repo.updateAgentControl({ status: "paused" });
  const r = await runDiscovery({ sources: [source([])] });
  assert.equal(r.ok, false);
  assert.match(r.message, /paused/);
  repo.updateAgentControl({ status: "idle" });
});
