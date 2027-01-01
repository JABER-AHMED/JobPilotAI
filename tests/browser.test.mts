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

test("assisted worker inspects a hosted fixture without filling, then sends one reviewed application", {timeout:90000}, async()=>{
  const { chromium } = await import("playwright-core");
  const { PlaywrightSession } = await import("../src/server/playwright-automation.ts");
  const { processNext } = await import("../src/server/apply-worker.ts");
  const { enqueue, decide, loadQueue } = await import("../src/server/apply-queue.ts");
  const { sql, withUser } = await import("../src/server/pg.ts");
  const { newAccount } = await import("./account.mts");
  await repo.saveAutomationSettings({...await repo.getAutomationSettings(),mode:"manual"});
  const id = await prepared("/check-worker","Fixture Systems");
  assert.equal(await enqueue(id),false);
  const target = "https://job-boards.greenhouse.io/fixture/jobs/123456";
  await sql`UPDATE applications SET url=${target} WHERE user_id=current_user_id() AND id=${id}`;
  let form = FORM;
  let fills = 0, sends = 0;
  const automation = {
    async open(url:string) {
      assert.equal(url,target);
      const browser = await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_PATH || undefined});
      const page = await browser.newPage({serviceWorkers:"block"});
      // Fulfil every request in memory. The browser never reaches a job board.
      await page.route("**/*",route=>{
        const submit = route.request().method()==="POST";
        if (submit) sends++;
        return route.fulfill({contentType:"text/html",body:submit ? "<body>Thank you for applying!</body>" : form});
      });
      await page.goto(url);
      const session = new PlaywrightSession(browser,page,200,target);
      const apply = session.apply.bind(session);
      session.apply = async actions=>{ fills++; await apply(actions); };
      return session;
    },
  };
  assert.equal(await enqueue(id),true);
  assert.equal(await enqueue(id),false);
  await processNext(automation);
  const [first] = await loadQueue();
  assert.equal(first.state,"ready", first.reason);
  assert.ok(first.preview?.fields.some(f=>f.value==="ann@example.com"));
  assert.ok(!JSON.stringify(first).includes(cvFile));
  await withUser(await newAccount(),async()=>assert.equal(await decide(id,first.nonce,true),false));
  assert.equal(await decide(id,first.nonce,false),true);
  assert.equal(await decide(id,first.nonce,true),false);
  assert.equal(await processNext(automation),false);
  assert.deepEqual([fills,sends],[0,0]);

  await enqueue(id);
  await processNext(automation);
  const [second] = await loadQueue();
  assert.equal(await decide(id,second.nonce,true),true);
  form = FORM.replace("Phone","Mobile");
  await processNext(automation);
  assert.deepEqual([fills,sends],[0,0]);
  assert.equal((await loadQueue())[0].state,"blocked");
  assert.equal(await status(id),"prepared");
  await enqueue(id);
  await processNext(automation);
  const [ready] = await loadQueue();
  assert.equal(await decide(id,ready.nonce,true),true);
  assert.equal(await decide(id,ready.nonce,true),false);
  await Promise.all([processNext(automation),processNext(automation)]);
  assert.equal(await status(id),"applied");
  assert.deepEqual([fills,sends],[1,1]);
  assert.equal(await enqueue(id),false);
  assert.equal((await loadQueue()).length,0);
});
