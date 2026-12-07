import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "jobpilot-src-"));
process.env.DATABASE_PATH = path.join(dir, "test.db");

const { mapJobTechHit, canonSwedishEmployment } = await import("../src/lib/sources/jobtech.ts");
const { mapArbeitnowJob } = await import("../src/lib/sources/arbeitnow.ts");
const { SOURCES } = await import("../src/lib/sources/index.ts");
const { canonEmployment } = await import("../src/lib/engine/scoring.ts");
const { getDashboardStats, normalizeReason } = await import("../src/server/stats-repo.ts");
const { ingestManualJob } = await import("../src/server/discovery.ts");

test("JobTech hit maps to a RawJob with English location and canonical employment", () => {
  const job = mapJobTechHit({
    id: "123",
    headline: "Senior Full Stack Developer",
    webpage_url: "https://arbetsformedlingen.se/platsbanken/annonser/123",
    employer: { name: "Acme AB" },
    workplace_address: { municipality: "Stockholm", region: "Stockholms län", country: "Sverige" },
    employment_type: { label: "Vanlig anställning" },
    working_hours_type: { label: "Heltid" },
    application_details: { url: "https://career.acme.se/apply/1" },
    description: { text: "TypeScript and React" },
  })!;
  assert.equal(job.source, "jobtech");
  assert.equal(job.url, "https://career.acme.se/apply/1"); // employer's own form preferred
  assert.match(job.location!, /Stockholm.*Sweden/);
  assert.equal(canonEmployment(job.employmentType), "full-time");
  // No https apply URL → fall back to the Platsbanken ad; missing employer → rejected.
  assert.equal(mapJobTechHit({ id: 1, headline: "x", webpage_url: "https://a.se/1", employer: { name: "A" }, application_details: { url: "mailto:a@b.se" } })!.url, "https://a.se/1");
  assert.equal(mapJobTechHit({ id: 1, headline: "x", webpage_url: "https://a.se/1" }), null);
  assert.equal(mapJobTechHit({ nonsense: true }), null);
  assert.equal(canonSwedishEmployment("Deltid", null), "part_time");
});

test("Arbeitnow job maps; double-escaped HTML is decoded", () => {
  const job = mapArbeitnowJob({
    slug: "dev-1",
    company_name: "Co",
    title: "Developer",
    description: "&lt;p&gt;Build &lt;strong&gt;things&lt;/strong&gt; &amp; ship&lt;/p&gt;",
    remote: true,
    url: "https://www.arbeitnow.com/jobs/dev-1",
    location: "Berlin",
    job_types: ["Full-time"],
  })!;
  assert.equal(job.location, "Berlin, Remote");
  assert.match(job.description!, /Build things & ship/);
  assert.ok(!/[<>]/.test(job.description!));
  assert.equal(mapArbeitnowJob({ slug: 1 }), null);
});

test("all sources are registered with unique ids and a rate limit", () => {
  assert.deepEqual(SOURCES.map((s) => s.id).sort(), ["arbeitnow", "jobtech", "remotive"]);
  assert.ok(SOURCES.every((s) => s.minIntervalMs >= 60 * 60 * 1000));
});

test("dashboard stats: empty database", () => {
  const s = getDashboardStats(7);
  assert.equal(s.totals.jobs, 0);
  assert.equal(s.totals.avgScore, null);
  assert.equal(s.daily.length, 7);
  assert.equal(s.scoreBuckets.length, 5);
});

test("dashboard stats: counts jobs, sources, score buckets and skip reasons", () => {
  for (const [i, title] of ["Barista", "Chef", "Welder"].entries())
    ingestManualJob({ url: `https://x${i}.example.com/j`, company: `Co${i}`, title, location: "Nowhere", employmentType: "full_time", description: "unrelated" });
  const s = getDashboardStats(7);
  assert.equal(s.totals.jobs, 3);
  assert.equal(s.funnel[0].value, 3);
  assert.equal(s.scoreBuckets.reduce((n, b) => n + b.value, 0), 3);
  assert.equal(s.bySource.reduce((n, b) => n + b.jobs, 0), 3);
  assert.equal(s.daily.reduce((n, d) => n + d.discovered, 0), 3);
  assert.ok(s.topMatches.length === 3 && s.topMatches[0].score >= s.topMatches[2].score);
  assert.ok(s.topSkipReasons.length > 0);
  assert.equal(normalizeReason("Match score 35 is below 80"), normalizeReason("Match score 42 is below 80"));
});

test("isSwedenJob recognises Swedish locations, not others", async () => {
  const { isSwedenJob } = await import("../src/lib/engine/region.ts");
  for (const loc of ["Stockholm, Stockholms län, Sweden", "Göteborg", "Malmö", "Remote - Sweden", "Sverige", "Uppsala län"])
    assert.equal(isSwedenJob({ source: "manual", location: loc }), true, loc);
  for (const loc of ["Berlin", "Worldwide", "Europe", "Oslo, Norway", "Lundy, UK", "Remote"])
    assert.equal(isSwedenJob({ source: "remotive", location: loc }), false, loc);
  assert.equal(isSwedenJob({ source: "jobtech", location: null }), true); // Platsbanken, no location
  assert.equal(isSwedenJob({ source: "arbeitnow", location: null }), false);
});

test("selection ranks Swedish jobs ahead of higher-scoring foreign ones", async () => {
  const { selectWithinLimits } = await import("../src/lib/engine/rules.ts");
  const { DEFAULT_AUTOMATION_SETTINGS } = await import("../src/lib/schemas.ts");
  const state = { today: 0, week: 0, perCompanyWeek: new Map(), perRoleCompany: new Map() };
  const out = selectWithinLimits(
    [
      { id: 1, company: "A", title: "Dev", score: 95, domestic: false },
      { id: 2, company: "B", title: "Dev", score: 82, domestic: true },
      { id: 3, company: "C", title: "Dev", score: 90, domestic: true },
    ],
    state,
    { ...DEFAULT_AUTOMATION_SETTINGS, maxPerDay: 2 },
  );
  assert.deepEqual(out.selected.map((c) => c.id), [3, 2]); // both Swedish jobs win the 2 daily slots
  assert.deepEqual(out.deferred.map((d) => d.job.id), [1]);
});

test("job list is ordered Sweden first, then by score", async () => {
  const { listJobs } = await import("../src/server/jobs-repo.ts");
  const mk = (n: number, location: string, title: string) =>
    ingestManualJob({ url: `https://ord${n}.example.com/j`, company: `Ord${n}`, title, location, employmentType: "full_time", description: "x" });
  mk(1, "Berlin, Germany", "Senior Software Engineer");
  mk(2, "Stockholm, Sweden", "Barista");
  const jobs = listJobs(50);
  const firstForeign = jobs.findIndex((j) => /Berlin/.test(j.location ?? ""));
  const lastSwedish = jobs.map((j) => /Sweden/.test(j.location ?? "")).lastIndexOf(true);
  assert.ok(lastSwedish < firstForeign, "all Swedish jobs come before the first foreign job");
});
