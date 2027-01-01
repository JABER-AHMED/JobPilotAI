import { test } from "node:test";
import assert from "node:assert/strict";
import { dedupeKey, htmlToText, normalizeUrl, splitList } from "../src/lib/engine/normalize.ts";
import { matchSkills, requiredYears, roleMatch, scoreJob } from "../src/lib/engine/scoring.ts";
import { applicationProfileSchema, DEFAULT_AUTOMATION_SETTINGS, type ApplicationProfile, type AutomationSettings } from "../src/lib/schemas.ts";
import { buildLimitState, configWarnings, evaluateJob, selectWithinLimits } from "../src/lib/engine/rules.ts";
import { mapRemotiveJob } from "../src/lib/sources/remotive.ts";

const profile: ApplicationProfile = applicationProfileSchema.parse({
  skills: "TypeScript, React, Node.js, PostgreSQL",
  yearsExperience: "8",
  fullName: "A B",
});
const settings: AutomationSettings = {
  ...DEFAULT_AUTOMATION_SETTINGS,
  targetRoles: "Senior Full Stack Engineer",
  allowedLocations: "Remote (EU), Stockholm",
};
const prefs = {
  targetRoles: splitList(settings.targetRoles),
  allowedLocations: splitList(settings.allowedLocations),
  allowedEmploymentTypes: [] as string[],
};
const good = {
  title: "Senior Full Stack Developer",
  location: "Remote - Europe",
  employmentType: "full_time",
  description: "We use TypeScript, React and Node.js. 5+ years of professional experience.",
};

test("normalizeUrl strips tracking, www, hash, trailing slash and http", () => {
  assert.equal(normalizeUrl("http://www.Example.com/jobs/1/?utm_source=x&b=2&a=1#apply"), "https://example.com/jobs/1?a=1&b=2");
  assert.equal(normalizeUrl("https://example.com/"), "https://example.com");
});

test("dedupeKey ignores company suffixes, case and parenthesised suffixes", () => {
  assert.equal(dedupeKey("Acme Inc.", "Senior Dev (m/f/d)"), dedupeKey("ACME", "senior dev"));
  assert.notEqual(dedupeKey("Acme", "Dev"), dedupeKey("Other", "Dev"));
});

test("htmlToText strips tags and decodes entities", () => {
  assert.equal(htmlToText("<p>Tom &amp; Jerry</p><script>x()</script><ul><li>A</li></ul>"), "Tom & Jerry\nA");
});

test("roleMatch handles synonyms and rejects junior roles", () => {
  assert.equal(roleMatch("Senior Fullstack Developer", ["Senior Full Stack Engineer"]).ratio, 1);
  assert.equal(roleMatch("Full-Stack Engineer (React)", ["Senior Full Stack Engineer"]).ratio, 1);
  assert.ok(roleMatch("Backend Developer", ["Senior Full Stack Engineer"]).ratio < 0.75);
  assert.equal(roleMatch("Junior Full Stack Developer", ["Senior Full Stack Engineer"]).ratio, 0);
});

test("matchSkills uses word boundaries", () => {
  assert.deepEqual(matchSkills("We use C++ and Java", ["C", "Java", "JavaScript"]), ["Java"]);
  assert.deepEqual(matchSkills("node.js and react.", ["Node.js", "React"]), ["Node.js", "React"]);
});

test("requiredYears takes the highest stated requirement", () => {
  assert.equal(requiredYears("3+ years of experience with X, 8 years total experience"), 8);
  assert.equal(requiredYears("no requirement"), null);
});

test("scoreJob gives a high score to a good match", () => {
  const r = scoreJob(good, profile, prefs);
  assert.equal(r.score, 91);
  assert.ok(r.signals.roleOk && r.signals.locationOk && r.signals.skillsOk);
});

test("scoreJob flags location mismatch and too-high experience", () => {
  assert.equal(scoreJob({ ...good, location: "USA Only" }, profile, prefs).signals.locationOk, false);
  assert.equal(scoreJob({ ...good, description: good.description + " 15 years of experience." }, profile, prefs).signals.experience, "too_high");
});

const evalGood = (over: Partial<typeof good> = {}, p = profile, s = settings) => {
  const job = { ...good, ...over };
  return evaluateJob({ job, score: scoreJob(job, p, prefs), profile: p, settings: s });
};

test("qualified when all criteria pass", () => {
  assert.equal(evalGood().outcome, "qualified");
});

test("skipped when below threshold, irrelevant, or already applied", () => {
  assert.equal(evalGood({}, profile, { ...settings, minMatchScore: 95 }).outcome, "skipped");
  assert.equal(evalGood({ title: "Data Analyst" }).outcome, "skipped");
  const job = good;
  assert.equal(evaluateJob({ job, score: scoreJob(job, profile, prefs), profile, settings, alreadyApplied: true }).outcome, "skipped");
});

test("review for payment, suspicious, certification, salary, work authorization, legal", () => {
  const cases: [string, string][] = [
    ["Pay a registration fee of $50.", "Payment"],
    ["Interview via Telegram only, contact us on Telegram to apply.", "suspicious"],
    ["AWS certification is required.", "certification"],
    ["Please state your salary expectations.", "Salary"],
    ["You must have the right to work in Sweden.", "Work authorization"],
    ["Subject to a background check.", "Legal"],
  ];
  for (const [text, label] of cases) {
    const e = evalGood({ description: `${good.description} ${text}` });
    assert.equal(e.outcome, "review", text);
    assert.ok(e.reviewFlags.some((f) => f.title.toLowerCase().includes(label.toLowerCase())), `${text} -> ${JSON.stringify(e.reviewFlags)}`);
  }
});

test("configured profile values clear salary and work-authorization reviews", () => {
  const p = { ...profile, preferredSalary: "70000 SEK", workAuthorization: "EU citizen" };
  const e = evalGood({ description: `${good.description} Salary expectations? Right to work in the EU.` }, p);
  assert.equal(e.outcome, "qualified");
});

test("configWarnings reports missing roles and skills", () => {
  assert.equal(configWarnings(applicationProfileSchema.parse({}), { ...settings, targetRoles: "" }).length, 2);
});

test("selectWithinLimits never exceeds any limit", () => {
  const cands = [
    { id: 1, company: "A", title: "T1", score: 90 },
    { id: 2, company: "A", title: "T2", score: 95 },
    { id: 3, company: "B", title: "T3", score: 85 },
    { id: 4, company: "C", title: "T4", score: 82 },
  ];
  const st = (usage = { today: 0, week: 0 }, sent: { company: string; title: string; submittedAt: string | null }[] = []) =>
    buildLimitState(sent, usage, new Date(Date.now() - 86400000));

  const daily = selectWithinLimits(cands, st(), { ...settings, maxPerDay: 2 });
  assert.deepEqual(daily.selected.map((c) => c.id), [2, 1]);
  assert.equal(daily.deferred.length, 2);

  const used = selectWithinLimits(cands, st({ today: 10, week: 10 }), settings);
  assert.equal(used.selected.length, 0);

  const perCompany = selectWithinLimits(cands, st(), { ...settings, maxPerCompanyPerWeek: 1 });
  assert.deepEqual(perCompany.selected.map((c) => c.id), [2, 3, 4]);

  const perRole = selectWithinLimits(cands, st({ today: 0, week: 0 }, [{ company: "A Inc", title: "T2", submittedAt: null }]), settings);
  assert.ok(!perRole.selected.some((c) => c.id === 2));

  const weekly = selectWithinLimits(cands, st({ today: 0, week: 49 }), settings);
  assert.equal(weekly.selected.length, 1);
});

test("mapRemotiveJob maps and rejects malformed items", () => {
  const j = mapRemotiveJob({ id: 5, url: "https://r/5", title: "Dev", company_name: "Acme", job_type: "full_time", candidate_required_location: "Worldwide", description: "<p>Hi</p>" });
  assert.deepEqual([j?.source, j?.externalId, j?.company, j?.description], ["remotive", "5", "Acme", "Hi"]);
  assert.equal(mapRemotiveJob({ id: 1 }), null);
});

test("Swedish title equivalents, locations and experience", () => {
  for (const title of ["Systemutvecklare", "Mjukvaruutvecklare"])
    assert.equal(roleMatch(title, ["Senior Software Engineer"]).ratio, 1);
  assert.equal(roleMatch("Senior Fullstackutvecklare", ["Full Stack Developer"]).ratio, 1);
  assert.equal(roleMatch("Junior Fullstackutvecklare", ["Senior Full Stack Developer"]).ratio, 0);
  assert.equal(requiredYears("Krav: Minst 10 års erfarenhet av Java. Meriterande: 12 års erfarenhet."), 10);
  assert.equal(scoreJob({ ...good, location: "Göteborg" }, profile, { ...prefs, allowedLocations: ["Sweden"] }).signals.locationOk, true);
});

test("preferred keywords cannot hide missing Swedish requirements", () => {
  const job = { ...good, description: "Krav: Minst 10 års erfarenhet av Java och flytande svenska. Meriterande: React, TypeScript, Node.js, SQL, Docker, Git." };
  const p = { ...profile, skills: "React, TypeScript, Node.js, SQL, Docker, Git", yearsExperience: "3", languages: "English" };
  const result = scoreJob(job, p, prefs);
  assert.equal(result.signals.experience, "too_high");
  assert.ok(result.score < 80);
  assert.equal(result.signals.requirementGaps.length, 2);
  assert.equal(evalGood(job, p).outcome, "skipped");
  assert.equal(evalGood(job, { ...p, yearsExperience: "10" }).outcome, "review");
  assert.equal(evalGood(job, { ...p, yearsExperience: "10", skills: p.skills + ", Java", languages: "Swedish C1" }).outcome, "qualified");
  assert.equal(evalGood({ description: good.description + " Swedish is not required. Kubernetes preferred." }).outcome, "qualified");
});
