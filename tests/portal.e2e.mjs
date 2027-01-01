import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { setTimeout as delay } from "node:timers/promises";
import { createServer } from "node:net";
import { decodeJwt } from "jose";
import { seal } from "../src/server/mail.ts";
import { chromium } from "playwright-core";

async function startPortal(mode, { unavailable = false } = {}) {
  assert.ok(process.env.JOBPILOT_TEST_DIR, "Run through npm run test:portal");
  const socket = createServer().listen(0, "127.0.0.1");
  await once(socket, "listening");
  const { port } = socket.address();
  socket.close();
  await once(socket, "close");
  const baseURL = `http://127.0.0.1:${port}`;
  const server = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "-H", "127.0.0.1", "-p", String(port)], {
    stdio: "inherit", env: { ...process.env, ...(unavailable ? {AUTH_SECRET:"short"} : {}),
      // Invite-only fixture lets us exercise opt-in and opt-out without generating anything.
      AI_ENABLED: mode === "invite" ? "true" : "false", AI_AUTO_DRAFTS: "false",
      AI_ACCOUNT_ID: "", AI_DAILY_LIMIT: "5", ANTHROPIC_API_KEY:"test-only", ANTHROPIC_MODEL:"test-only",
      REGISTRATION_MODE: mode, APP_URL: baseURL, GOOGLE_CLIENT_ID: "google-fixture", GOOGLE_CLIENT_SECRET: "test-only",
      MICROSOFT_CLIENT_ID: "ms-fixture", MICROSOFT_CLIENT_SECRET: "test-only", INSECURE_COOKIES: "1", NEXT_TELEMETRY_DISABLED: "1" },
  });
  try {
    for (let i = 0; i < 50; i++) {
      const response = await fetch(baseURL + "/api/health").catch(() => null);
      if (response) {
        assert.equal(response.status,unavailable ? 503 : 200);
        assert.deepEqual(await response.json(),{status:unavailable ? "error" : "ok"});
        return {server,baseURL};
      }
      await delay(200);
    }
    throw new Error("Portal failed to start");
  } catch (error) {
    server.kill();
    throw error;
  }
}

const screens = {
  "/":"Interview progress",
  "/jobs":"All jobs",
  "/applications":"No applications yet",
  "/market":"Market intelligence",
  "/insights":"No confirmed applications in this selection",
  "/network":"Company watchlist",
  "/cv-builder":"No CVs yet",
  "/review-queue":"Nothing to review",
  "/audit-log":"No activity yet",
  "/settings":"Paid AI is off",
  "/settings/application-profile":"Save profile",
  "/settings/automation":"Save settings",
  "/settings/answers":"Add reusable answer",
  "/settings/cvs":"Add or update a CV version",
};

test("public signup and all account screens work without JavaScript", {timeout:90000}, async () => {
  const {server,baseURL} = await startPortal("open");
  let browser;
  try {
    browser = await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_PATH || undefined});
    const page = await browser.newPage({baseURL,javaScriptEnabled:false});
    page.setDefaultTimeout(7500);
    for (const path of [...Object.keys(screens), "/cv-builder/1","/api/cv/1/pdf"]) {
      const response = await page.request.get(path,{maxRedirects:0});
      assert.equal(response.status(),307,path);
      assert.equal(new URL(response.headers().location,baseURL).pathname,"/login");
    }
    await page.goto("/login");
    await page.getByRole("link",{name:"Create an account"}).click();
    await page.waitForURL("**/register");
    await page.getByRole("button",{name:"Create account"}).waitFor();
    assert.equal(await page.locator("#invitation").count(),0);
    await page.locator("#email").fill("new-person@example.org");
    await page.locator("#password").fill("public-fixture-password");
    await page.getByRole("button",{name:"Create account"}).click();
    await page.waitForURL(baseURL+"/");
    for (const [path,content] of Object.entries(screens)) {
      const r = await page.goto(path);
      assert.equal(r.status(),200,path);
      const body = await page.locator("main").innerText();
      assert.ok(body.includes(content),path+" should show "+content);
      assert.doesNotMatch(body,/Loading[^\n]*…/);
    }
    await page.getByRole("button",{name:"Sign out"}).click();
    await page.waitForURL("**/login");
    await page.goto("/register");
    await page.locator("#email").fill("new-person@example.org");
    await page.locator("#password").fill("public-fixture-password");
    await page.getByRole("button",{name:"Create account"}).click();
    await page.getByRole("alert").filter({hasText:/already exists/}).waitFor();
  } finally { await browser?.close(); server.kill(); }
});

test("misconfigured hosting shows a useful error instead of a stalled form", async () => {
  const {server,baseURL}=await startPortal("open",{unavailable:true});
  try {
    for (const register of ["true","false"]) {
      const response = await fetch(baseURL+"/api/login",{method:"POST",headers:{accept:"text/html"},
        body:new URLSearchParams({email:"fixture@example.org",password:"example-password",register})});
      assert.equal(new URL(response.url).pathname,register==="true"?"/register":"/login");
      assert.match(await response.text(),/temporarily unavailable/);
    }
  } finally { server.kill(); }
});

test("closed registration hides signup and refuses direct submissions", {timeout:30000}, async () => {
  const {server,baseURL}=await startPortal("closed");
  try {
    const login = await fetch(baseURL+"/login");
    assert.doesNotMatch(await login.text(),/href="\/register"/);
    const register = await fetch(baseURL+"/register");
    const html = await register.text();
    assert.match(html,/Registration is closed/);
    assert.doesNotMatch(html,/<form|Loading registration/);
    const response = await fetch(baseURL+"/api/login",{method:"POST",redirect:"manual",
      body:new URLSearchParams({email:"closed@example.org",password:"closed-test-password",register:"true"})});
    assert.equal(response.status,303);
    assert.equal(response.headers.get("location"),"/register");
    assert.equal(response.headers.get("set-cookie"),null);
  } finally { server.kill(); }
});

test("portal journey from registration to an interview", { timeout: 90000 }, async () => {
  const {server,baseURL} = await startPortal("invite");
  let browser, page;
  try {
    browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH || undefined });
    page = await browser.newPage({ baseURL });
    assert.equal((await page.request.get("/api/cron/discovery",{maxRedirects:0})).status(),401);
    const cron = await page.request.get("/api/cron/discovery",{headers:{authorization:"Bearer "+process.env.CRON_SECRET}});
    assert.deepEqual(await cron.json(),{result:"disabled"});
    page.setDefaultTimeout(10000);
    const errors = [];
    page.on("pageerror", err => errors.push(new URL(page.url()).pathname+" "+err.message));
    const show = text => page.getByText(text).first().waitFor();
    const click = name => page.getByRole("button", { name, exact: true }).click();
    const fill = async fields => {
      for (const [id, text] of Object.entries(fields)) await page.locator("#" + id).fill(text);
    };
    await page.goto("/jobs");
    await page.waitForURL(/login/);
    await page.getByRole("link",{name:/Try the interactive demo/}).click();
    await show("Alex Lind");
    await show("34 / 34");
    await page.setViewportSize({width:390,height:844});
    for (const role of [/Frontend Developer/, /Backend Developer/]) {
      await page.getByRole("button",{name:role}).click();
      await show("Evidence found");
      await click("Tailor the CV →");
      await click("Use this edit");
      await show("Undo change");
      await click("Practice an interview →");
      await page.getByText("Reveal follow-up").click();
      await show(/trade-off/);
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth), true);
      await click("Start again");
    }
    await page.setViewportSize({width:1280,height:800});
    await page.goto("/login");
    await page.getByRole("link",{name:"Create an account"}).click();
    await page.getByLabel("Invitation code").waitFor();
    const email = "pilot@example.org", password = "example-portal-test";
    const denied = await page.request.post("/api/login", { form: { register:"true",email,password },maxRedirects:0 });
    assert.equal(denied.headers().location,"/register?error=invitation");
    const invitation = process.env.JOBPILOT_TEST_INVITATION;
    await fill({email,password,invitation});
    await click("Create account");
    await show("Interview progress");
    for (const [path,content] of Object.entries(screens)) {
      if (path.startsWith("/settings/")) continue;
      await page.getByRole("navigation",{name:"Main"}).locator('a[href="'+path+'"]').click();
      await page.waitForURL(baseURL+path);
      await show(content);
    }
    await page.goto("/settings/application-profile");
    await fill({ fullName: "Pilot Example", email: "pilot@example.org", phone: "123456789", location: "Stockholm",
      skills: "Node.js, React, TypeScript", yearsExperience: "6" });
    await click("Save profile");
    await show(/Profile saved/);
    await page.goto("/settings/automation");
    await fill({ targetRoles: "Senior Full Stack Developer", allowedLocations: "Sweden" });
    await click("Save settings");
    await show(/Settings saved/);
    await page.goto("/cv-builder");
    await click("Create CV");
    await page.waitForURL(/cv-builder\/\d+$/);
    await page.getByRole("button", { name: /Add role/ }).click();
    await page.locator('textarea[rows="5"]').first().fill("I built 3 React applications");
    await click("Save changes");
    await page.getByRole("button", { name: "Saved", exact: true }).waitFor();
    const cvId = new URL(page.url()).pathname.split("/").at(-1);
    const pdf = await page.request.get(`/api/cv/${cvId}/pdf`);
    assert.equal(pdf.status(), 200);
    assert.equal(pdf.headers()["content-type"], "application/pdf");
    assert.equal((await pdf.body()).subarray(0, 5).toString(), "%PDF-");
    await page.goto("/jobs");
    await page.getByText("Add a job manually").click();
    await fill({ url: "https://example.org/1", company: "Example AB", title: "Senior Fullstackutvecklare", location: "Stockholm",
      description: "Krav: minst 4 års erfarenhet. Vi använder React, TypeScript och Node.js." });
    await click("Add and evaluate");
    await show(/status: qualified/);
    await click("☆ Save");
    await show("★ Saved");
    await page.getByRole("link", { name: "For you" }).click();
    await show("Unprepared roles");
    await click("Not interested");
    await show("0 results");
    await page.getByRole("link", { name: "All jobs" }).click();
    await click("Restore recommendation");
    await click("☆ Save");
    await show("★ Saved");
    await show("Senior Fullstackutvecklare");
    await page.getByRole("link", { name: "Saved jobs" }).click();
    await show("Senior Fullstackutvecklare");
    await page.getByText("Compare requirements").click();
    await click("Compare locally");
    await show(/Local evidence check/);
    await show(/Evidence found/);
    await click("Tailor a copy");
    await show(/This copy prioritises/);
    await click("Suggest edits");
    await click("Use suggestion");
    await click("Undo edit");
    await click("Use suggestion");
    await click("Use for applications");
    await show(/Published as/);
    await page.goto("/jobs?saved=1");
    await click("Prepare application");
    await page.waitForURL(/applications#app-\d+/);
    const applicationId = Number(new URL(page.url()).hash.slice("#app-".length));
    assert.ok(applicationId);
    await show("Already applied?");
    await page.getByText("Already applied?").click();
    await page.getByRole("checkbox").check();
    await click("Mark as applied");
    await page.getByLabel("Recruitment stage").selectOption("Technical interview");
    await click("Update stage");
    await show(/Technical interview ·/);
    await page.getByText("Interview practice").click();
    await click("Practice locally");
    await show(/CV · Built 3 React applications/);
    await page.getByLabel("Practice notes").fill("Example answer");
    await click("Next question");
    assert.equal(await page.getByLabel("Practice notes").inputValue(),"");
    await click("Previous question");
    assert.equal(await page.getByLabel("Practice notes").inputValue(),"Example answer");
    await page.goto("/jobs?recommended=1");
    await show("0 results");
    await page.goto("/settings");
    await show("Paid AI is off");
    const limit = page.getByLabel(/Daily paid requests/);
    await limit.fill("2");
    await click("Save AI limit");
    await show(/AI runs only/);
    await page.reload();
    assert.equal(await limit.inputValue(),"2");
    await limit.fill("0");
    await click("Save AI limit");
    await show("Paid AI is off");
    await page.goto("/network");
    // Stop at the redirect. These checks must never contact an OAuth provider.
    for (const provider of ["gmail", "outlook"]) {
      const path = "/api/mail/" + provider;
      const start = await page.request.post(path, { headers: { origin: baseURL }, maxRedirects: 0 });
      assert.equal(start.status(), 303);
      const url = new URL(start.headers().location);
      assert.equal(url.host, provider === "gmail" ? "accounts.google.com" : "login.microsoftonline.com");
      assert.equal(url.searchParams.get("redirect_uri"), baseURL + path);
      assert.ok(url.searchParams.get("state"));
      assert.ok(!url.href.includes("test-only"));
      const callback = await page.request.get(path + "?code=fixture&state=wrong", { maxRedirects: 0 });
      assert.equal(callback.headers().location, baseURL + "/network?mail=cancelled");
      assert.ok(!(await page.context().cookies()).some(c => c.name === "jp_import"));
    }
    // Simulate the output of the one-time callback on this local test account.
    const session = (await page.context().cookies()).find(c=>c.name === "jp_session");
    const user = decodeJwt(session.value).userId;
    for (const decision of ["Dismiss", "Record stage · Final interview"]) {
      const suggestion = {id:applicationId,subject:"Final interview",stage:"Final interview",date:"2026-02-01",provider:"gmail"};
      const value = await seal(user, "replies", [suggestion]);
      await page.context().addCookies([{url:baseURL, name:"jp_replies", value, httpOnly:true}]);
      await page.goto("/network?mail=review");
      await click(decision);
      await show(decision === "Dismiss" ? /Suggestion dismissed/ : /Stage recorded/);
      assert.ok(!(await page.context().cookies()).some(c=>c.name === "jp_replies"));
      await page.goto("/applications");
      assert.equal(await page.getByLabel("Recruitment stage").inputValue(),decision === "Dismiss" ? "Technical interview" : "Final interview");
    }
    await page.goto("/network");
    await page.getByLabel("Company name").fill("Atlas");
    await page.getByLabel("Board ID").fill("atlas");
    await click("Watch company");
    await show("Stop watching");
    await click("Stop watching");
    await show(/Company watchlist · 0/);
    await page.getByText("New contact").click();
    await page.getByLabel("Recruiter name").fill("Taylor");
    await page.getByLabel("Employer or agency").fill("Example AB");
    await page.getByLabel("Follow-up date").fill("2025-01-01");
    await click("Add recruiter");
    await show(/Overdue/);
    await page.goto("/");
    await page.getByText("Interview rate", { exact: true }).locator("..").getByText("100%").waitFor();
    await page.getByText("Compare interview rates →").click();
    await show("Interview conversion");
    await show("Apply with AI performance");
    await page.getByRole("button",{name:"Applied · 1 job",exact:true}).click();
    await show("Applied · 1 matching");
    await page.getByLabel("Journey selection").selectOption("saved");
    await page.getByLabel("Journey selection").selectOption("");
    await page.goto("/market");
    await show("Skills employers ask for");
    await page.getByRole("link",{name:/React in profile/}).click();
    await show(/React · 1 listing/);
    await page.locator('a[href*="company=example"]').first().click();
    await show("Your history · all time");
    await show(/Recruiters · Taylor/);
    await page.getByRole("button",{name:"Published",exact:true}).click();
    await show(/No publication timestamps/);
    await page.getByRole("button",{name:"Discovered",exact:true}).click();
    await page.locator('#matches a[href^="/jobs?job="]').first().click();
    await show("1 results");
    await page.goto("/insights");
    await page.getByRole("combobox", { name: /Submitted/ }).selectOption("30");
    await page.getByRole("combobox", { name: /Job source/ }).selectOption("manual");
    await page.getByRole("combobox", { name: "Job title" }).selectOption("Senior Fullstackutvecklare");
    await click("Apply filters");
    await page.waitForURL(/days=30&source=manual/);
    await show(/1 of 1 reached interview/);
    await show(/Small sample/);
    await page.goto("/");
    await page.getByText(/Recruiter follow-ups due/).click();
    await click("Mark followed up");
    await show(/Last contacted/);
    // Only queue an inspection. No worker runs against the portal test database.
    await page.goto("/jobs");
    await page.getByText("Add a job manually").click();
    await fill({url:"https://job-boards.greenhouse.io/fixture/jobs/123456", company:"Demo Company",
      title:"Senior Full Stack Developer",location:"Stockholm",
      description:"Full stack role with React, TypeScript and Node.js. 4+ years of experience. Docker preferred."});
    await click("Add and evaluate");
    await show(/status: qualified/);
    const assisted = page.locator("details").filter({has:page.getByText("Apply with AI",{exact:true})});
    await assisted.locator("summary").click();
    await assisted.locator("select").selectOption({index:1});
    await click("Queue for review");
    await page.waitForURL(/applications#app-\d+/);
    await show(/Waiting for the worker to inspect/);
    const attachment = page.getByText("Download application PDF").first();
    const file = await page.request.get(await attachment.getAttribute("href"));
    assert.equal(file.status(),200);
    assert.equal((await file.body()).subarray(0,5).toString(),"%PDF-");
    await click("Cancel request");
    await show("Request form preview");
    await page.goto("/market");
    await page.getByRole("link",{name:/Sweden only/}).click();
    await page.waitForURL(/sweden=1/);
    await show("Week 1 · Docker");
    await page.getByRole("link",{name:/Demo Company/}).first().click();
    await show(/1 eligible for Apply with AI/);
    await page.getByText("Add to watchlist").click();
    assert.equal(await page.getByLabel("Board ID").inputValue(),"fixture");
    await click("Watch company");
    await show("On your watchlist →");
    await page.getByRole("link",{name:"Apply with AI →"}).click();
    await page.waitForURL(/applications\?app=\d+#app-\d+/);
    await show("Request form preview");
    await page.setViewportSize({ width: 390, height: 844 });
    const overflows = {};
    for (const path of Object.keys(screens)) {
      if (path.startsWith("/settings/")) {
        await page.goto("/settings");
        await page.locator('main a[href="'+path+'"]').click();
      } else {
        await page.getByRole("navigation",{name:"Main"}).locator('a[href="'+path+'"]').click();
      }
      await page.waitForURL(baseURL+path);
      await page.locator("main").waitFor();
      assert.doesNotMatch(await page.locator("main").innerText(),/Loading[^\n]*…|We couldn’t load/);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth ? [] :
        [...document.querySelectorAll("main *")].filter(el => el.getBoundingClientRect().right > innerWidth).map(el => el.className).slice(0,8));
      if (overflow.length) overflows[path] = overflow;
    }
    assert.deepEqual(overflows, {});
    await click("Sign out");
    await page.waitForURL(/login/);
    await fill({email,password});
    await click("Sign in");
    await show("Interview progress");
    assert.deepEqual(errors, []);
  } catch (error) {
    if (page) console.error(page.url(), (await page.locator("body").innerText()).slice(0, 1800));
    throw error;
  } finally {
    await browser?.close();
    server.kill();
  }
});
