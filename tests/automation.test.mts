import { test, asAccount } from "./account.mts";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const dir = fs.mkdtempSync(path.join(process.env.JOBPILOT_TEST_DIR!, "jobpilot-auto-"));
const cvFile = path.join(dir, "cv.pdf");
fs.writeFileSync(cvFile, "%PDF-1.4");

const { verifyOutcome } = await import("../src/lib/automation/verify.ts");
const { checkUrl } = await import("../src/lib/automation/url-guard.ts");
const { isScheduleDue } = await import("../src/lib/automation/report.ts");
const { AutomationError } = await import("../src/lib/automation/types.ts");
const { applicationProfileSchema, DEFAULT_AUTOMATION_SETTINGS } = await import("../src/lib/schemas.ts");
const { ingestManualJob } = await import("../src/server/discovery.ts");
const { prepareApplication } = await import("../src/server/prepare.ts");
const { submitApplication } = await import("../src/server/submit.ts");
const prepRepo = await import("../src/server/prep-repo.ts");
const repo = await import("../src/server/repo.ts");

type Insp = import("../src/lib/automation/types.ts").Inspection;

// ---- submitApplication with a fake browser ----
const profile = applicationProfileSchema.parse({
  fullName: "Ann Dev", email: "ann@example.com", phone: "+46700000000", location: "Stockholm, Sweden",
  skills: "TypeScript, React, Node.js", yearsExperience: "8", noticePeriod: "1 month", willingToRelocate: "no",
});
const setMode = (mode: "manual" | "approval" | "autonomous", extra = {}) =>
  repo.saveAutomationSettings({ ...DEFAULT_AUTOMATION_SETTINGS, targetRoles: "Senior Full Stack Engineer", allowedLocations: "Remote (EU)", mode, ...extra });
await asAccount(async () => {
  await repo.saveApplicationProfile(profile);
  await prepRepo.saveCv({ name: "Main", version: 1, filePath: cvFile, text: "TypeScript React Node.js", isDefault: true });
  await setMode("autonomous");
});

test("verifyOutcome: confirmed vs uncertain", async () => {
  const ok = verifyOutcome("Thank you for applying! Your application number: AB-12345.");
  assert.equal(ok.status, "confirmed");
  assert.equal(ok.confirmationNumber, "AB-12345");
  assert.equal(verifyOutcome("Welcome to our careers page").status, "uncertain");
  assert.equal(verifyOutcome("Thank you for applying. Something went wrong, try again").status, "uncertain");
});

test("checkUrl blocks unsafe URLs", async () => {
  assert.equal(checkUrl("https://boards.example.com/job/1"), null);
  for (const bad of ["http://example.com", "https://localhost/x", "https://127.0.0.1/", "https://10.1.2.3/", "https://169.254.169.254/", "https://user:pw@example.com/", "https://[::1]/", "nonsense"])
    assert.ok(checkUrl(bad), bad);
  assert.equal(checkUrl("http://127.0.0.1:3000/", true), null);
});

test("isScheduleDue: weekday, time, once per day", async () => {
  const s = { ...DEFAULT_AUTOMATION_SETTINGS, scheduleEnabled: true, scheduleTime: "09:00", weekdaysOnly: true };
  const mon = (h: number, m = 0) => new Date(2026, 11, 7, h, m); // Mon 7 Dec 2026
  assert.equal(isScheduleDue(s, mon(8, 59), null), false);
  assert.equal(isScheduleDue(s, mon(9, 0), null), true);
  assert.equal(isScheduleDue(s, mon(9, 5), "2026-12-07"), false);
  assert.equal(isScheduleDue(s, new Date(2026, 11, 6, 10), null), false); // Sunday
  assert.equal(isScheduleDue({ ...s, scheduleEnabled: false }, mon(10), null), false);
});

let n = 0;
async function prepared(company = `Co${++n}`) {
  const job = await ingestManualJob({ url: `https://jobs.example.com/${company}`, company, title: "Senior Full Stack Developer", location: "Remote - Europe", employmentType: "full_time", description: "TypeScript, React, Node.js. 5+ years of experience." });
  const id = (job as { id: number }).id;
  const out = await prepareApplication(id, [], null);
  assert.equal(out.status, "prepared");
  return out.applicationId;
}

const basic: Insp = {
  title: "Apply", blockers: [], hasSubmit: true,
  fields: [{ id: "name", label: "Full name", kind: "text", required: true }, { id: "email", label: "Email", kind: "text", required: true }],
};

function fake(opts: { insp?: Insp; pageText?: string; submitError?: Error; openError?: Error } = {}) {
  const calls = { opened: 0, submitted: 0, applied: [] as unknown[] };
  return {
    calls,
    automation: {
      async open() {
        calls.opened++;
        if (opts.openError) throw opts.openError;
        return {
          inspect: async () => opts.insp ?? basic,
          apply: async (a: unknown[]) => void calls.applied.push(...a),
          submit: async () => {
            calls.submitted++;
            if (opts.submitError) throw opts.submitError;
          },
          readPage: async () => ({ url: "https://x", text: opts.pageText ?? "Thank you for applying!" }),
          close: async () => undefined,
        };
      },
    },
  };
}
const status = async (id: number) => (await prepRepo.listApplications()).find((a) => a.id === id)!.status;

test("submit: confirmed → applied; rerun never resubmits", async () => {
  const id = await prepared();
  const f = fake();
  const r = await submitApplication(id, { automation: f.automation });
  assert.equal(r.outcome, "applied");
  assert.equal(await status(id), "applied");
  assert.ok(f.calls.applied.length >= 2);
  const again = await submitApplication(id, { automation: f.automation });
  assert.equal(again.outcome, "claimed");
  assert.equal(f.calls.submitted, 1);
});

test("submit: no confirmation → uncertain", async () => {
  const id = await prepared();
  const r = await submitApplication(id, { automation: fake({ pageText: "Welcome" }).automation });
  assert.equal(r.outcome, "uncertain");
  assert.equal(await status(id), "submitted_uncertain");
});

test("submit: crash after click → uncertain, no retry", async () => {
  const id = await prepared();
  const r = await submitApplication(id, { automation: fake({ submitError: new AutomationError("boom", true) }).automation });
  assert.equal(r.outcome, "uncertain");
  assert.equal(await status(id), "submitted_uncertain");
});

test("submit: CAPTCHA / login → manual review, nothing submitted", async () => {
  for (const type of ["captcha", "login"] as const) {
    const id = await prepared();
    const f = fake({ insp: { ...basic, blockers: [{ type, detail: "x" }] } });
    const r = await submitApplication(id, { automation: f.automation });
    assert.equal(r.outcome, "review");
    assert.equal(await status(id), "skipped_manual_review");
    assert.equal(f.calls.submitted, 0);
  }
});

test("submit: unknown required question → manual review", async () => {
  const id = await prepared();
  const insp: Insp = { ...basic, fields: [...basic.fields, { id: "q", label: "What is your favourite colour?", kind: "text", required: true }] };
  const f = fake({ insp });
  const r = await submitApplication(id, { automation: f.automation });
  assert.equal(r.outcome, "review");
  assert.equal(f.calls.submitted, 0);
});

test("submit: retryable open error → retry, then review after max attempts", async () => {
  const id = await prepared();
  const f = fake({ openError: new AutomationError("timeout", true) });
  assert.equal((await submitApplication(id, { automation: f.automation })).outcome, "retry");
  assert.equal(await status(id), "prepared");
  let last = "retry";
  for (let i = 0; i < 3 && last === "retry"; i++) last = (await submitApplication(id, { automation: f.automation })).outcome;
  assert.equal(last, "review");
  const perm = await prepared();
  assert.equal((await submitApplication(perm, { automation: fake({ openError: new AutomationError("bad", false) }).automation })).outcome, "review");
});

test("submit: gating by mode, pause and limits", async () => {
  const id = await prepared();
  const f = fake();
  await setMode("manual");
  assert.equal((await submitApplication(id, { automation: f.automation })).outcome, "blocked");
  await setMode("approval");
  assert.equal((await submitApplication(id, { automation: f.automation })).outcome, "blocked");
  await repo.updateAgentControl({ allPaused: true });
  await setMode("autonomous");
  assert.equal((await submitApplication(id, { automation: f.automation })).outcome, "blocked");
  await repo.updateAgentControl({ allPaused: false });
  await setMode("autonomous", { maxPerDay: 1 });
  assert.equal((await submitApplication(id, { automation: f.automation })).outcome, "blocked"); // daily limit already reached
  assert.equal(f.calls.opened, 0);
  await setMode("autonomous");
  assert.equal((await submitApplication(id, { automation: f.automation })).outcome, "applied");
});

test("submit: approval mode with approval, and duplicates", async () => {
  await setMode("approval");
  const id = await prepared();
  assert.equal((await submitApplication(id, { automation: fake().automation, approved: true })).outcome, "applied");
  await setMode("autonomous");
  const job = await ingestManualJob({ url: "https://other.example.com/dup", company: "Co" + (n), title: "Senior Full Stack Developer", location: "Remote - Europe", employmentType: "full_time", description: "TypeScript, React, Node.js. 5+ years of experience." });
  if (job.kind === "evaluated") {
    const out = await prepareApplication((job as { id: number }).id, [], null);
    const f = fake();
    if (out.status === "prepared") assert.equal((await submitApplication(out.applicationId, { automation: f.automation })).outcome, "duplicate");
    assert.equal(f.calls.submitted, 0);
  }
});

test("a prepared job that no longer matches is sent to review before opening a browser", async () => {
  const id = await prepared();
  await setMode("approval", { allowedLocations: "Stockholm" });
  const f = fake();
  const result = await submitApplication(id, { automation: f.automation, approved: true });
  assert.equal(result.outcome, "review");
  assert.equal(f.calls.opened, 0);
  await setMode("autonomous");
});
