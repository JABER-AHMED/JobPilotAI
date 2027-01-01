import { test,newAccount } from "./account.mts";
import assert from "node:assert/strict";
import { sql,withUser } from "../src/server/pg.ts";
import { conversionReport, recordStage, recruitmentSummary } from "../src/server/recruitment.ts";

const now = new Date("2026-07-30T12:00Z");
async function add(date:string|null,source:string,score:number|null,cv:string|null,status="applied") {
  const [a] = await sql`INSERT INTO applications (user_id,title,company,url,submitted_at,source,match_score,cv_version,status)
    VALUES(current_user_id(),'Developer','Atlas',${"https://example.org/" + crypto.randomUUID()},${date},${source},${score},${cv},${status}) RETURNING id`;
  return a.id as number;
}
test("outcomes count once per application and group by the submission date in Stockholm",async () => {
  const one = await add("2026-06-30T22:00Z","lever",92,"Builder v1");
  await recordStage(one,"Screening");
  await recordStage(one,"Technical interview");
  await recordStage(one,"Rejected");
  const two = await add("2026-07-01T10:00Z","manual",82,"Builder v2");
  await recordStage(two,"Final interview");
  await recordStage(two,"Offer");
  await recordStage(two,"Accepted");
  await add("2026-07-15T12:00Z","lever",78,"Builder v1");
  await add("2026-06-30T21:59Z","manual",null,null);
  await add(null,"legacy",null,null);
  await add("2026-07-15T12:00Z","other",100,"Other","submitted_uncertain");
  await sql`UPDATE applications SET title='Designer' WHERE user_id=current_user_id() AND id=${two}`;
  const report = await conversionReport(30,"",now);
  assert.deepEqual(report.roles,["Designer","Developer"]);
  assert.deepEqual(report.titles.map(r=>[r.label,r.rate]),[["Developer",50],["Designer",100]]);
  const filtered = await conversionReport(30,"lever",now,"Developer");
  assert.equal(filtered.cvs.length,1);
  assert.equal(filtered.total.confirmed,2);
  assert.equal((await conversionReport(30,"lever",now,"Designer")).total.confirmed,0);
  assert.deepEqual(report.available,["legacy","lever","manual"]);
  assert.equal(report.total.confirmed,3);
  assert.equal(report.total.rate,67);
  assert.equal(report.total.offers,1);
  assert.deepEqual(report.months.map(m=>m.label),["2026-07"]);
  assert.deepEqual(report.scores.map(s=>s.rate),[100,100,0]);
  assert.equal(report.cvs[0].rate,50);
  assert.equal((await conversionReport(30,"lever",now)).total.rate,50);
  assert.equal((await conversionReport(30,"legacy",now)).total.rate,null);
  const all = await conversionReport(0,"",now);
  assert.equal(all.total.confirmed,5);
  assert.equal(all.total.rate,(await recruitmentSummary()).rate);
  await withUser(await newAccount(),async () => {
    const empty = await conversionReport(0,"",now);
    assert.deepEqual(empty.available,[]);
    assert.equal(empty.total.rate,null);
  });
});
