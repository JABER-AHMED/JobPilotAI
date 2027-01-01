import { newAccount, test } from "./account.mts";
import { searchJobs } from "../src/server/jobs-repo.ts";
import assert from "node:assert/strict";
import { GET } from "../src/app/api/cron/discovery/route.ts";
import { dailyDiscovery, authorizedCron, morningDigest } from "../src/server/daily-discovery.ts";
import { validHostingConfig } from "../src/server/hosting.ts";
import { pool, requireUserId, withUser } from "../src/server/pg.ts";
import { getAutomationSettings, saveAutomationSettings, saveApplicationProfile, updateAgentControl } from "../src/server/repo.ts";
import { applicationProfileSchema } from "../src/lib/schemas.ts";
import { runDiscovery } from "../src/server/discovery.ts";

test("Vercel requires a restricted Neon login, secure cookies and durable PDFs", () => {
  const valid = { ...process.env, VERCEL: "1", REGISTRATION_MODE: "closed", DATABASE_SSL: "true", CV_STORAGE: "postgres",
    DATABASE_URL: "postgresql://jobpilot_runtime:fake@ep-test-pooler.eu.neon.tech/app?sslmode=verify-full" };
  assert.ok(validHostingConfig(valid));
  assert.ok(validHostingConfig({...valid,REGISTRATION_MODE:"open"}));
  assert.ok(validHostingConfig({...valid,REGISTRATION_MODE:"invite"}));
  for (const change of [{DATABASE_URL:valid.DATABASE_URL.replace("jobpilot_runtime","owner")}, {INSECURE_COOKIES:"1"},
    {REGISTRATION_MODE:"invalid"}, {CV_STORAGE:"local"}, {ENABLE_BROWSER_SUBMISSION:"true"}, {DATABASE_SSL:"false"},
    {ENABLE_DAILY_DISCOVERY:"true", CRON_ACCOUNT_EMAIL:""}, {AUTH_SECRET:"short"}]) {
    assert.equal(validHostingConfig({...valid, ...change}), false);
  }
});

test("cron denies missing and malformed secrets and is opt-in", async () => {
  assert.equal(authorizedCron("Bearer short","short"),false);
  for (const authorization of ["", "Bearer invalid", "Bearer " + "x".repeat(64), "Basic " + process.env.CRON_SECRET]) {
    assert.equal((await GET(new Request("https://example.org", {headers:{authorization}}))).status,401);
  }
  const response = await GET(new Request("https://example.org", {headers:{authorization:"Bearer " + process.env.CRON_SECRET}}));
  assert.deepEqual(await response.json(), {result:"disabled"});
});

test("daily discovery honors schedule and pause, scopes the account and claims a UTC day only once", async () => {
  const id = await requireUserId();
  const [{email}] = await pool()`SELECT email FROM users WHERE id=${id}`;
  const day = new Date("2026-03-02T08:15:00Z");
  let calls = 0;
  const discover: typeof runDiscovery = async opts => {
    assert.equal(await requireUserId(),id);
    assert.deepEqual(opts,{trigger:"schedule", bounded:true});
    calls++;
    return {ok:true, message:"done",errors:[]};
  };
  assert.equal(await dailyDiscovery(email,new Date("2026-03-01T08:00:00Z"), discover),"skipped");
  const original = await getAutomationSettings();
  await saveAutomationSettings({...original,scheduleEnabled:false});
  assert.equal(await dailyDiscovery(email,day,discover),"skipped");
  await saveAutomationSettings(original);
  await updateAgentControl({allPaused:true});
  assert.equal(await dailyDiscovery(email,day,discover),"skipped");
  await updateAgentControl({allPaused:false});
  const results = await Promise.all(Array.from({length:5},()=>dailyDiscovery(email,day,discover)));
  assert.equal(results.filter(r=>r==="completed").length,1);
  assert.equal(calls,1);
  assert.equal((await morningDigest())?.status, "completed");
  assert.equal(await dailyDiscovery(email,new Date("2026-03-03T08:00:00Z"),async () => { throw Error("offline"); }), "failed");
  assert.equal((await morningDigest())?.status, "failed");
});

test("bounded discovery rotates sources and samples jobs without repeatedly starting at the first page", async () => {
  await saveApplicationProfile(applicationProfileSchema.parse({ skills:"TypeScript",yearsExperience:"4",fullName:"Fixture" }));
  await saveAutomationSettings({...await getAutomationSettings(),targetRoles:"Developer", allowedLocations:"Sweden"});
  const visited: number[] = [];
  const sources = Array.from({length:5},(_,i)=>({id:"test"+i,name:"Fixture",minIntervalMs:0,fetch:async()=>{
    visited.push(i);
    return i ? [] : Array.from({length:13},(_,j)=>({source:"test",url:"https://example.org/"+j,
      company:"Example "+j,title:"Developer",description:"TypeScript",location:"Sweden"}));
  }}));
  const result = await runDiscovery({bounded:true,sources});
  assert.equal(result.stats?.discovered,12,result.message);
  assert.equal((await runDiscovery({bounded:true,sources})).stats?.newJobs,1);
  assert.deepEqual(visited,[0,1,2,3,4,0,1,2]);
});

test("the morning report opens just that account's new qualified recommendations", async () => {
  const account = await newAccount();
  await withUser(account,async()=>{
    const [{email}] = await pool()`SELECT email FROM users WHERE id=${account}`;
    await saveApplicationProfile(applicationProfileSchema.parse({skills:"React, TypeScript, Node.js",yearsExperience:"8"}));
    await saveAutomationSettings({...await getAutomationSettings(),targetRoles:"Senior Full Stack Developer",
      allowedLocations:"Sweden",scheduleEnabled:true,minMatchScore:60});
    const sources = [{id:"morning",name:"Fixture",minIntervalMs:0,fetch:async()=>[{
      company:"Example",title:"Senior Full Stack Developer",location:"Stockholm, Sweden",
      source:"morning",description:"React, TypeScript and Node.js. 5+ years of professional experience.",
      url:"https://example.org/morning",
    }]}];
    const day = new Date("2026-03-04T08:15:00Z");
    assert.equal(await dailyDiscovery(email,day,opts=>runDiscovery({...opts,sources})),"completed");
    const report = await morningDigest();
    assert.ok(report?.runId);
    assert.deepEqual([report.day,report.added,report.qualified],["2026-03-04",1,1]);
    const filters = { page:1, query:"", source:"", status:"", saved:false, recommended:true, run:report.runId };
    assert.equal((await searchJobs(filters)).total,1);
    await withUser(await newAccount(),async()=>{
      assert.equal(await morningDigest(),null);
      assert.equal((await searchJobs(filters)).total,0);
    });
  });
});
