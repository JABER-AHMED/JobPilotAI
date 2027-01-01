import assert from "node:assert/strict";
import { test, newAccount } from "./account.mts";
import { sql, withUser } from "../src/server/pg.ts";
import { insertJob, listJobs, searchJobs, setJobSaved, updateJobEvaluation } from "../src/server/jobs-repo.ts";
import { recordStage } from "../src/server/recruitment.ts";

const filters = { page:1, query:"", source:"", status:"", saved:false, recommended:true };

async function add(title:string, score:number, runId:string) {
  const company = crypto.randomUUID();
  const id = await insertJob({source:"manual",company,title,runId,url:"https://example.org/"+company,dedupeKey:company});
  assert.ok(id);
  await updateJobEvaluation(id,{score,status:"qualified",reasons:[],breakdown:[]});
  return id;
}

test("personal ordering respects feedback, ownership, the run filter and eligibility",async()=>{
  const developer = await add("Developer",80,"morning");
  const designer = await add("Designer",81,"morning");
  const saved = await add("developer",77,"prior");
  const morning = async () => (await searchJobs({...filters,run:"morning"})).jobs;
  assert.equal((await morning())[0].id,designer);
  await setJobSaved(saved,true);
  assert.equal((await morning())[0].id,developer);
  await setJobSaved(saved,"dismiss");
  assert.equal((await morning())[0].id,designer);
  assert.equal((await searchJobs(filters)).total,2);
  assert.equal((await searchJobs({...filters,recommended:false,saved:true})).total,0);
  assert.equal((await listJobs(10,"qualified")).length,2);
  await withUser(await newAccount(),async()=>{
    await setJobSaved(saved,true);
    assert.equal((await morning()).length,0);
    await add("Developer",80,"morning");
    assert.equal((await morning())[0].adjustment,0);
  });
  assert.equal((await morning())[1].adjustment,-2);
  await setJobSaved(saved,false);
  const [app] = await sql`INSERT INTO applications(user_id,job_id,company,title,url,source,status)
    VALUES(current_user_id(),${saved},'Example','Developer','https://example.org/1','manual','applied') RETURNING id`;
  await recordStage(app.id,"Screening");
  await recordStage(app.id,"Technical interview");
  const ranked = await morning();
  assert.deepEqual([ranked[0].id,ranked[0].matchScore,ranked[0].adjustment],[developer,80,4]);
  assert.equal((await searchJobs(filters)).total,2);
  assert.equal((await searchJobs({...filters,recommended:false})).jobs[0].id,designer);
});
