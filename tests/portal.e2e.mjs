import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { setTimeout as delay } from "node:timers/promises";
import { createServer } from "node:net";
import { chromium } from "playwright-core";

test("portal journey from registration to an interview", { timeout: 90000 }, async () => {
  assert.ok(process.env.JOBPILOT_TEST_DIR, "Run through npm run test:portal");
  const socket = createServer().listen(0, "127.0.0.1");
  await once(socket, "listening");
  const { port } = socket.address();
  socket.close();
  await once(socket, "close");
  const baseURL = `http://127.0.0.1:${port}`;
  const server = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "-H", "127.0.0.1", "-p", String(port)], {
    stdio: "inherit", env: { ...process.env, REGISTRATION_MODE: "invite", APP_URL: baseURL, GOOGLE_CLIENT_ID: "google-fixture", GOOGLE_CLIENT_SECRET: "test-only",
      MICROSOFT_CLIENT_ID: "ms-fixture", MICROSOFT_CLIENT_SECRET: "test-only", INSECURE_COOKIES: "1", NEXT_TELEMETRY_DISABLED: "1" },
  });
  let browser, page;
  try {
    for (let i = 0; i < 50; i++) {
      if ((await fetch(baseURL + "/api/health").catch(() => null))?.ok) break;
      await delay(200);
    }
    browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH || undefined });
    page = await browser.newPage({ baseURL });
    assert.equal((await page.request.get("/api/cron/discovery",{maxRedirects:0})).status(),401);
    const cron = await page.request.get("/api/cron/discovery",{headers:{authorization:"Bearer "+process.env.CRON_SECRET}});
    assert.deepEqual(await cron.json(),{result:"disabled"});
    page.setDefaultTimeout(10000);
    const errors = [];
    page.on("pageerror", err => errors.push(err.message));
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
    await page.goto("/register");
    const email = "pilot@example.org", password = "example-portal-test";
    const denied = await page.request.post("/api/login", { form: { register:"true",email,password },maxRedirects:0 });
    assert.equal(denied.headers().location,"/register?error=invitation");
    const invitation = process.env.JOBPILOT_TEST_INVITATION;
    await fill({email,password,invitation});
    await click("Create account");
    await show("Interview progress");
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
    await page.getByRole("combobox", { name: /Submitted/ }).selectOption("30");
    await page.getByRole("combobox", { name: /Job source/ }).selectOption("manual");
    await click("Apply filters");
    await page.waitForURL(/days=30&source=manual/);
    await show(/1 of 1 reached interview/);
    await show(/Small sample/);
    await page.goto("/");
    await page.getByText(/Recruiter follow-ups due/).click();
    await click("Mark followed up");
    await show(/Last contacted/);
    await page.setViewportSize({ width: 390, height: 844 });
    for (const path of ["/jobs", "/applications", "/cv-builder", "/network", "/insights"]) {
      await page.goto(path);
      await page.locator("main").waitFor();
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth ? [] :
        [...document.querySelectorAll("main *")].filter(el => el.getBoundingClientRect().right > innerWidth).map(el => el.className).slice(0,8));
      assert.deepEqual(overflow, [], path);
    }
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
