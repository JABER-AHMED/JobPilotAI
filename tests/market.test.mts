import assert from "node:assert/strict";
import { test,newAccount } from "./account.mts";
import { withUser,sql } from "../src/server/pg.ts";
import { putSetting,appendAudit } from "../src/server/repo.ts";
import { recordStage } from "../src/server/recruitment.ts";
import { insertJob,startRun,finishRun,setJobSaved } from "../src/server/jobs-repo.ts";
import { journeyReport,marketReport } from "../src/server/intelligence.ts";
import { mapJobTechHit } from "../src/lib/sources/jobtech.ts";
import { mapRemotiveJob } from "../src/lib/sources/remotive.ts";
import { layoutFlow } from "../src/lib/journey.ts";
import { extractSkills,skillDemand,timing,priorityGaps } from "../src/lib/market.ts";
import { careerPlan,localPlan } from "../src/lib/ai/career.ts";
import type { AIProvider } from "../src/lib/ai/provider.ts";

test("skill demand deduplicates aliases and ranks explicit requirements above mentions",()=>{
  const skills = extractSkills("React.js developer","Krav: React, K8s och Kubernetes. Meriterande: Postgres. Java or Python required. Docker not required.");
  const demand = skillDemand([{skills,skipped:true},{skills:extractSkills("React developer","Node.js preferred."),skipped:false}],"React; PostgreSQL");
  assert.equal(demand.find(s=>s.key==="react")?.count,2);
  assert.deepEqual([...extractSkills("","Krav: Linux eller Windows. CI/CD preferred.")],[["linux","mentioned"],["windows","mentioned"],["ci/cd","preferred"]]);
  assert.equal(demand.find(s=>s.key==="react")?.skipped,1);
  assert.equal(demand.find(s=>s.key==="kubernetes")?.required,1);
  assert.equal(demand.find(s=>s.key==="postgresql")?.known,true);
  assert.equal(demand.some(s=>s.key==="docker"),false);
  assert.deepEqual(priorityGaps(demand).map(s=>s.name),["Kubernetes","Node.js"]);
});

test("roadmaps accept only ranked missing skills and send no raw job or profile text",async()=>{
  const skills = skillDemand([{skills:extractSkills("Secret job","Krav: Docker. React preferred. Email hidden@example.org"),skipped:false}],"React, Private");
  const plan = localPlan(skills);
  assert.equal(plan.length,1);
  const provider:AIProvider = {name:"fake",async generate(request){
    assert.equal(request.task,"career");
    assert.deepEqual(JSON.parse(request.user),{gaps:[{skill:"Docker",required:1,preferred:0}],strengths:["React"]});
    return {text:JSON.stringify(plan),provider:"fake",model:"test",promptName:"career",promptVersion:"v1"};
  }};
  assert.deepEqual(await careerPlan(provider,skills),plan);
  plan[0].skill="Invented skill";
  await assert.rejects(careerPlan(provider,skills));
  assert.deepEqual(await careerPlan(provider,[]),[]);
});

test("dates exclude unknown publication times and convert summer and winter boundaries to Stockholm",()=>{
  const base = {id:1,title:"Job",company_name:"Co",url:"https://example.org"};
  assert.equal(mapRemotiveJob({...base,publication_date:"2026-03-01T10:00:00+02:00"})?.publishedAt,"2026-03-01T08:00:00.000Z");
  for (const date of ["bad","2026-03-01T10:00:00",null,undefined]) assert.equal(mapRemotiveJob({...base,publication_date:date})?.publishedAt,null);
  const jobs = ["2026-07-12T22:30:00Z","2026-01-11T23:30:00Z",null].map((date,i)=>({
    published_at:date,discovered_at:"2026-01-11T11:00:00Z",score:i ? 79 : 80,
  }));
  const posted = timing(jobs,"published_at");
  assert.deepEqual([posted[0].total,posted[0].strong,posted[0].hours[0]],[2,1,2]);
  assert.equal(timing(jobs,"discovered_at")[6].hours[12],3);
});

test("flow preserves unique listing counts and only sends confirmed jobs to outcomes",()=>{
  const rows = [null,49,50,59,60,79,80,100].map((score,id)=>({id,score,source:id%2 ? "manual" : "unknown",
    decision:id>5 ? "Applied" : "Skipped",stage:id>5 ? "Offer" : null}));
  const {nodes,edges}=layoutFlow(rows);
  assert.deepEqual(nodes.map(col=>col.reduce((n,node)=>n+node.ids.length,0)),[8,8,8,2]);
  assert.deepEqual(nodes[1].map(n=>n.ids.length),[2,2,2,1,1]);
  for (const node of nodes.slice(1).flat()) {
    assert.deepEqual(edges.filter(e=>e.to===node.key).flatMap(e=>e.ids).sort(),[...node.ids].sort());
  }
});

test("reports respect ownership, filters, approval state and historical interviews",async()=>{
  const runId = crypto.randomUUID();
  await startRun(runId,"manual");
  await finishRun(runId,"completed",{discovered:4,newJobs:2,duplicates:1,invalid:1});
  await putSetting("application_profile",{skills:"React"});
  const raw = mapJobTechHit({id:"se1",headline:"Dev",employer:{name:"Atlas"},webpage_url:"https://example.org/1",
    description:{text:"Krav: React, Python."},publication_date:"2026-07-01T09:00:00"})!;
  const id = (await insertJob({...raw,runId,dedupeKey:"one"}))!;
  await setJobSaved(id,true);
  await sql`UPDATE jobs SET match_score=80 WHERE id=${id} AND user_id=current_user_id()`;
  await insertJob({source:"manual",company:"Atlas",title:"Other",dedupeKey:"two",location:"Paris",url:"https://example.org/2",runId});
  async function add(status:string,job:number|null=null) {
    const [a] = await sql`INSERT INTO applications (user_id,title,company,url,source,status,job_id)
      VALUES (current_user_id(),'Dev','Atlas',${"https://example.org/"+crypto.randomUUID()},'manual',${status},${job}) RETURNING id`;
    return a.id as number;
  }
  const worker = await add("applied",id);
  await appendAudit({applicationId:worker,action:"Submitting application",detail:"Mac worker"});
  await recordStage(worker,"Screening");
  await recordStage(worker,"Technical interview");
  await recordStage(worker,"Rejected");
  await appendAudit({applicationId:await add("applied"),action:"Submission confirmed by candidate"});
  await add("applied");
  await add("submitted_uncertain");
  await putSetting("assisted_queue_v1",[{id:await add("prepared"),state:"ready",until:Date.now()+60000}]);
  const all = await marketReport(false,false);
  assert.equal(all.jobs.length,2);
  const market = await marketReport(true,true);
  assert.equal(market.jobs.length,1);
  assert.equal(market.jobs[0].published_at,"2026-07-01T07:00:00.000Z");
  assert.equal(market.skills.find(s=>s.name==="React")?.known,true);
  assert.equal(market.skills.find(s=>s.name==="Python")?.skipped,1);
  const report = await journeyReport();
  assert.equal(report.runs[0].duplicates,1);
  assert.equal(report.jobs.find(j=>j.saved)?.stage,"Rejected");
  assert.deepEqual(report.performance,{drafts:1,waiting:1,attention:1,uncertain:1,
    assisted:{count:1,interviews:1,offers:0},manual:{count:1,interviews:0,offers:0},other:1});
  await withUser(await newAccount(),async()=>{
    assert.equal((await marketReport(false,false)).jobs.length,0);
    const empty = await journeyReport();
    assert.deepEqual([empty.runs.length,empty.performance.assisted.count,empty.jobs.length],[0,0,0]);
  });
});
