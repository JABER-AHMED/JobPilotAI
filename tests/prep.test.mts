import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "jobpilot-prep-"));
process.env.DATABASE_PATH = path.join(dir, "test.db");
const cvFile = path.join(dir, "cv.pdf");
fs.writeFileSync(cvFile, "%PDF-1.4");

const { resolveAnswer } = await import("../src/lib/prep/answers.ts");
const { selectCv } = await import("../src/lib/prep/cv.ts");
const { checkGenerated } = await import("../src/lib/prep/guard.ts");
const { canTransition } = await import("../src/lib/status.ts");
const { applicationProfileSchema, DEFAULT_AUTOMATION_SETTINGS } = await import("../src/lib/schemas.ts");
const { ingestManualJob } = await import("../src/server/discovery.ts");
const { prepareApplication } = await import("../src/server/prepare.ts");
const prepRepo = await import("../src/server/prep-repo.ts");
const repo = await import("../src/server/repo.ts");

const profile = applicationProfileSchema.parse({
  fullName: "Ann Dev",
  email: "ann@example.com",
  phone: "+46700000000",
  location: "Stockholm, Sweden",
  skills: "TypeScript, React, Node.js",
  yearsExperience: "8",
  noticePeriod: "1 month",
  willingToRelocate: "no",
});
const q = (text: string, required = true, options?: string[]) => ({ id: text, text, required, options });

test("answers come from the profile, never invented", () => {
  const a = resolveAnswer(q("How many years of professional software development experience do you have?"), profile, []);
  assert.deepEqual([a.status, "answer" in a && a.answer], ["answered", "8"]);
  assert.equal(resolveAnswer(q("What is your notice period?"), profile, []).status, "answered");
  assert.equal(resolveAnswer(q("Willing to relocate?", true, ["Yes", "No"]), profile, [])["answer" as never], "No");
  const salary = resolveAnswer(q("What are your salary expectations?"), profile, []);
  assert.equal(salary.status, "unresolved");
  assert.equal(resolveAnswer(q("What are your salary expectations?", false), profile, []).status, "left_blank");
  assert.equal(resolveAnswer(q("Do you have a criminal record?"), profile, []).status, "unresolved");
  assert.equal(resolveAnswer(q("What is your favourite colour?"), profile, []).status, "unresolved");
  assert.equal(resolveAnswer(q("Notice period?", true, ["Immediately", "3 months"]), profile, []).status, "unresolved");
});

test("only approved library answers are used", () => {
  const lib = (approved: boolean, kind: "static" | "ai_template" = "static") => [
    { id: 1, question: "Are you authorized to work in Sweden?", kind, answer: "Yes, EU citizen", profileField: "", approved },
  ];
  const text = "Are you authorized to work in Sweden?";
  assert.equal(resolveAnswer(q(text), profile, lib(false)).status, "unresolved");
  assert.equal(resolveAnswer(q(text), profile, lib(true))["answer" as never], "Yes, EU citizen");
  assert.equal(resolveAnswer(q("Why are you interested in this position?"), profile, [{ ...lib(true, "ai_template")[0], question: "Why are you interested in this position?" }]).status, "needs_ai");
});

test("selectCv prefers the CV covering job skills, then default", () => {
  const cvs = [
    { id: 1, name: "General", version: 1, filePath: "/a.pdf", text: "Python", isDefault: true },
    { id: 2, name: "Frontend", version: 2, filePath: "/b.pdf", text: "TypeScript React", isDefault: false },
  ];
  assert.equal(selectCv(cvs, "We need TypeScript and React", ["TypeScript", "React"])?.cv.id, 2);
  assert.equal(selectCv(cvs, "We need Go", ["TypeScript"])?.cv.id, 1);
  assert.equal(selectCv([], "x", []), null);
});

test("checkGenerated rejects fabrication and placeholders", () => {
  assert.equal(checkGenerated("I have 8 years of experience.", profile), null);
  assert.match(checkGenerated("I have 20 years of experience.", profile)!, /more experience/);
  assert.match(checkGenerated("Hello [Company]", profile)!, /placeholder/);
  assert.match(checkGenerated("See https://evil.example", profile)!, /unknown link/);
});

test("state machine blocks invalid transitions", () => {
  assert.equal(canTransition("prepared", "applied"), true);
  assert.equal(canTransition("applied", "prepared"), false);
});

const ai = (text: string) => ({
  name: "mock",
  generate: async (r: { promptName: string; promptVersion: string }) => ({ text, provider: "mock", model: "m", promptName: r.promptName, promptVersion: r.promptVersion }),
});

test("prepareApplication: valid → prepared, idempotent, audited, AI letter used", async () => {
  repo.saveApplicationProfile(profile);
  repo.saveAutomationSettings({ ...DEFAULT_AUTOMATION_SETTINGS, targetRoles: "Senior Full Stack Engineer", allowedLocations: "Remote (EU)" });
  prepRepo.saveCv({ name: "Main", version: 1, filePath: cvFile, text: "TypeScript React Node.js", isDefault: true });
  const job = ingestManualJob({ url: "https://j.example.com/1", company: "Acme", title: "Senior Full Stack Developer", location: "Remote - Europe", employmentType: "full_time", description: "TypeScript, React, Node.js. 5+ years of experience." });
  assert.equal(job.kind, "evaluated");
  const id = (job as { id: number }).id;

  const out = await prepareApplication(id, [q("What is your notice period?")], ai("Dear Acme team, I build TypeScript apps and would love to join Acme. Ann Dev"));
  assert.equal(out.status, "prepared");
  const app = prepRepo.getApplicationByJob(id)!;
  assert.equal(app.cvVersion, "Main v1");
  assert.match(app.coverLetter!, /Acme team/);
  assert.ok(repo.listAudit().some((a) => a.action === "Validation passed"));

  const again = await prepareApplication(id, [], null);
  assert.deepEqual([again.existing, again.applicationId], [true, out.applicationId]);
});

test("prepareApplication: bad AI letter falls back to template; unknown required question → manual review", async () => {
  const job = ingestManualJob({ url: "https://j.example.com/2", company: "Globex", title: "Senior Full Stack Developer", location: "Remote - Europe", employmentType: "full_time", description: "TypeScript, React, Node.js. 5+ years of experience." });
  const id = (job as { id: number }).id;
  const out = await prepareApplication(id, [q("What are your salary expectations?")], ai("I have 30 years of experience at Globex"));
  assert.equal(out.status, "skipped_manual_review");
  assert.ok(out.problems.some((p) => /salary/i.test(p)));
  assert.match(prepRepo.getApplicationByJob(id)!.coverLetter!, /Dear Hiring Team at Globex/);
  assert.ok(repo.listReviewItems("open").some((r) => /Globex/.test(r.title)));
});

test("prepareApplication: missing CV file → manual review", async () => {
  prepRepo.saveCv({ name: "Main", version: 1, filePath: path.join(dir, "gone.pdf"), text: "TypeScript", isDefault: true });
  const job = ingestManualJob({ url: "https://j.example.com/3", company: "Initech", title: "Senior Full Stack Developer", location: "Remote - Europe", employmentType: "full_time", description: "TypeScript, React, Node.js." });
  const out = await prepareApplication((job as { id: number }).id, [], null);
  assert.equal(out.status, "skipped_manual_review");
  assert.ok(out.problems.some((p) => /CV file/.test(p)));
});
