import { test, asAccount } from "./account.mts";
import { after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import type { AddressInfo } from "node:net";

const dir = fs.mkdtempSync(path.join(process.env.JOBPILOT_TEST_DIR!, "jobpilot-browser-"));
process.env.JOBPILOT_ALLOW_PRIVATE_URLS = "1";
const cvFile = path.join(dir, "cv.pdf");
fs.writeFileSync(cvFile, "%PDF-1.4 fixture-cv");

const { applicationProfileSchema, DEFAULT_AUTOMATION_SETTINGS } = await import("../src/lib/schemas.ts");
const { ingestManualJob } = await import("../src/server/discovery.ts");
const { prepareApplication } = await import("../src/server/prepare.ts");
const { submitApplication } = await import("../src/server/submit.ts");
const { PlaywrightAutomation } = await import("../src/server/playwright-automation.ts");
const prepRepo = await import("../src/server/prep-repo.ts");
const repo = await import("../src/server/repo.ts");

const FORM = `<!doctype html><title>Apply</title><body><h1>Apply to the job</h1>
<form method="POST" action="/thanks" enctype="multipart/form-data">
<label for="n">Full name *</label><input id="n" name="name" required>
<label for="e">Email *</label><input id="e" name="email" type="email" required>
<label for="p">Phone</label><input id="p" name="phone">
<label for="c">Resume/CV *</label><input id="c" name="cv" type="file" required>
<label for="l">Cover letter</label><textarea id="l" name="letter"></textarea>
<button type="submit">Submit application</button></form></body>`;
const CAPTCHA = `<!doctype html><title>Apply</title><body><form method="POST" action="/thanks">
<input name="name" required><div class="g-recaptcha" data-sitekey="x"></div><button type="submit">Submit</button></form></body>`;

const posts: string[] = [];
const server = http.createServer((req, res) => {
  const send = (body: string) => res.writeHead(200, { "content-type": "text/html" }).end(body);
  if (req.method === "POST") {
    const chunks: Buffer[] = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      const raw = Buffer.concat(chunks).toString("utf8");
      posts.push(raw);
      send(req.url === "/thanks-silent" ? "<body>Saved.</body>" : "<body><h1>Thank you for applying!</h1><p>Confirmation number: JP-98765</p></body>");
    });
  } else if (req.url?.startsWith("/captcha")) send(CAPTCHA);
  else send(FORM);
});
await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
after(() => server.close());

await asAccount(async () => {
  await repo.saveApplicationProfile(
    applicationProfileSchema.parse({
      fullName: "Ann Dev", email: "ann@example.com", phone: "+46700000000", location: "Stockholm, Sweden",
      skills: "TypeScript, React, Node.js", yearsExperience: "8", noticePeriod: "1 month", willingToRelocate: "no",
    }),
  );
  await repo.saveAutomationSettings({ ...DEFAULT_AUTOMATION_SETTINGS, targetRoles: "Senior Full Stack Engineer", allowedLocations: "Remote (EU)", mode: "autonomous" });
  await prepRepo.saveCv({ name: "Main", version: 1, filePath: cvFile, text: "TypeScript React Node.js", isDefault: true });
});

async function prepared(urlPath: string, company: string) {
  const job = await ingestManualJob({ url: base + urlPath, company, title: "Senior Full Stack Developer", location: "Remote - Europe", employmentType: "full_time", description: "TypeScript, React, Node.js. 5+ years of experience." });
  const out = await prepareApplication((job as { id: number }).id, [], null);
  assert.equal(out.status, "prepared");
  // Ingestion normalizes http→https; the local fixture is http, so restore it.
  const { sql } = await import("../src/server/pg.ts");
  await sql`UPDATE applications SET url = ${base + urlPath} WHERE id = ${out.applicationId}`;
  return out.applicationId;
}
const status = async (id: number) => (await prepRepo.listApplications()).find((a) => a.id === id)!.status;

test("real browser: fills the form, uploads the CV, submits and verifies", { timeout: 90000 }, async () => {
  const id = await prepared("/apply", "BrowserCo");
  const r = await submitApplication(id, { automation: new PlaywrightAutomation() });
  assert.equal(r.outcome, "applied", r.detail);
  assert.equal(await status(id), "applied");
  assert.equal(posts.length, 1);
  assert.match(posts[0], /Ann Dev/);
  assert.match(posts[0], /ann@example\.com/);
  assert.match(posts[0], /fixture-cv/);
  assert.match(r.detail, /JP-98765/);
  // Rerun never resubmits.
  assert.equal((await submitApplication(id, { automation: new PlaywrightAutomation() })).outcome, "claimed");
  assert.equal(posts.length, 1);
});

test("real browser: CAPTCHA page → manual review, nothing submitted", { timeout: 90000 }, async () => {
  const id = await prepared("/captcha", "CaptchaCo");
  const r = await submitApplication(id, { automation: new PlaywrightAutomation() });
  assert.equal(r.outcome, "review");
  assert.match(r.detail, /CAPTCHA/);
  assert.equal(await status(id), "skipped_manual_review");
  assert.equal(posts.length, 1);
});

test("real browser: unreachable page → review, not submitted", { timeout: 90000 }, async () => {
  const closed = http.createServer();
  await new Promise<void>((r) => closed.listen(0, "127.0.0.1", r));
  const port = (closed.address() as AddressInfo).port;
  await new Promise((r) => closed.close(r));
  const r = await new PlaywrightAutomation().open(`http://127.0.0.1:${port}/`).then(
    () => "opened",
    (e) => (e as Error).message,
  );
  assert.notEqual(r, "opened");
});
