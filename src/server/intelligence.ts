import "server-only";
import { z } from "zod";
import { sql } from "./pg";
import { getApplicationProfile } from "./repo";
import { queueView } from "./apply-queue";
import { stageEvent, interviewStages } from "./recruitment";
import { applicationUrl } from "@/lib/automation/boards";
import type { ApplicationStatus } from "@/lib/status";
import type { JobStatus } from "@/lib/engine/types";
import { isSwedenJob } from "@/lib/engine/region";
import { extractSkills, skillDemand } from "@/lib/market";

type Application = {
  id:number; job_id:number|null; company:string; title:string; status:ApplicationStatus;
  stage:string|null; interviewed:boolean; offered:boolean; channel:string|null; approved:boolean; manual:boolean; attempted:boolean;
};

// Aggregate before joining so repeated interview events never duplicate applications.
export async function applicationFacts() {
  return sql<Application[]>`
    WITH history AS (
      SELECT application_id,
        (array_agg(detail ORDER BY id DESC) FILTER (WHERE action=${stageEvent}))[1] AS stage,
        bool_or(action=${stageEvent} AND detail=ANY(${interviewStages})) AS interviewed,
        bool_or(action=${stageEvent} AND detail IN ('Offer','Accepted')) AS offered,
        (array_agg(detail ORDER BY id DESC) FILTER (WHERE action='Submitting application'))[1] AS channel,
        bool_or(action='Candidate approved reviewed application') AS approved,
        bool_or(action='Submitting application') AS attempted,
        bool_or(action='Submission confirmed by candidate') AS manual
      FROM audit_log WHERE user_id=current_user_id() AND application_id IS NOT NULL
        AND action IN (${stageEvent},'Submitting application','Candidate approved reviewed application','Submission confirmed by candidate')
      GROUP BY application_id
    )
    SELECT a.id, a.job_id, a.title, a.company, a.status, h.stage, h.channel,
      coalesce(h.interviewed,false) AS interviewed, coalesce(h.offered,false) AS offered,
      coalesce(h.approved,false) AS approved, coalesce(h.manual,false) AS manual, coalesce(h.attempted,false) AS attempted
    FROM applications a LEFT JOIN history h ON h.application_id=a.id
    WHERE a.user_id=current_user_id() ORDER BY a.id DESC`;
}

type Listing = {
  id:number; company:string; title:string; location:string|null; source:string; status:JobStatus;
  url:string; external_id:string|null; score:number|null; run_id:string|null; preference:string|null;
  discovered_at:string; published_at:string|null; description:string|null;
};
export const listingLimit = 500;

async function listings(descriptions:boolean) {
  return sql<Listing[]>`
    SELECT j.id,j.company,j.title,j.location,j.source,j.status,j.url,j.external_id,j.match_score AS score,
      j.run_id,s.value AS preference,j.discovered_at,j.published_at,
      CASE WHEN ${descriptions} THEN j.description END AS description
    FROM jobs j LEFT JOIN settings s ON s.user_id=j.user_id AND s.key='saved_job:' || j.id
    WHERE j.user_id=current_user_id() ORDER BY j.discovered_at DESC,j.id DESC LIMIT ${listingLimit}`;
}

export async function marketReport(sweden:boolean, strong:boolean) {
  const [rows, apps, profile] = await Promise.all([listings(true),applicationFacts(),getApplicationProfile()]);
  const linked = new Map(apps.map(a=>[a.job_id,a]));
  const jobs = rows.filter(j=>(!sweden || isSwedenJob(j)) && (!strong || (j.score ?? 0)>=80))
    .map(({description,...j})=>{
      const app = linked.get(j.id);
      return {...j, app, skills:extractSkills(j.title,description ?? ""),
        skipped:j.status==="skipped" || j.preference==="false" || app?.stage==="Rejected",
        assisted:process.env.CV_STORAGE==="postgres" && j.status==="qualified" && j.preference!=="false"
          && (!app || app.status==="prepared") && !!applicationUrl(j.url)};
    });
  const skills = skillDemand(jobs,profile.skills);
  return {jobs,skills,apps,sampled:rows.length};
}
export type MarketJob = Awaited<ReturnType<typeof marketReport>>["jobs"][number];

const stats = z.object({discovered:z.number(),newJobs:z.number(),duplicates:z.number(),invalid:z.number()});
async function recentRuns() {
  const runs = await sql<{id:string; started_at:string; stats_json:string}[]>`
    SELECT id,started_at,stats_json FROM runs WHERE user_id=current_user_id() AND trigger IN ('manual','schedule')
      AND stats_json IS NOT NULL ORDER BY started_at DESC LIMIT 10`;
  return runs.flatMap(r=>{
    try {
      const counts = stats.parse(JSON.parse(r.stats_json));
      return [{id:r.id, date:new Date(r.started_at).toLocaleString("en-GB",{timeZone:"Europe/Stockholm",day:"numeric",month:"short",hour:"2-digit",minute:"2-digit"}),...counts}];
    } catch { return []; }
  });
}

function decision(j:Listing, app?:Application) {
  if (app) {
    switch (app.status) {
      case "applied": return "Applied";
      case "submitted_uncertain": return "Unverified";
      case "failed": case "skipped_manual_review": return "Needs review";
      default: return "In progress";
    }
  }
  if (j.preference==="false") return "Dismissed";
  if (j.status==="skipped") return "Skipped";
  if (j.status==="review") return "Needs review";
  if (j.preference==="true") return "Saved";
  return j.status==="qualified" ? "Qualified" : "Other";
}

export async function journeyReport() {
  const [rows,apps,runs,tasks] = await Promise.all([listings(false),applicationFacts(),recentRuns(),queueView()]);
  const linked = new Map(apps.map(a=>[a.job_id,a]));
  const jobs = rows.map(j=>{
    const app = linked.get(j.id);
    return {id:j.id,title:j.title,company:j.company,source:j.source,score:j.score,run:j.run_id,
      saved:j.preference==="true",decision:decision(j,app),app:app?.id,
      stage:app?.status==="applied" ? app.stage ?? "Awaiting reply" : null};
  });
  const queue = new Map(tasks.map(t=>[t.id,t]));
  const confirmed = apps.filter(a=>a.status==="applied");
  const assisted = confirmed.filter(a=>a.channel==="Mac worker" || (!a.channel && a.approved && a.attempted));
  const manual = confirmed.filter(a=>a.manual && !a.attempted);
  const attention = apps.filter(a=>{
    const task = queue.get(a.id);
    return a.status!=="applied" && (["failed","skipped_manual_review","submitted_uncertain"].includes(a.status)
      || task?.expired || task?.state==="blocked");
  });
  const waiting = apps.filter(a=>{
    const task = queue.get(a.id);
    return a.status==="awaiting_approval" || (a.status==="prepared" && task?.state==="ready" && !task.expired);
  });
  const totals = (items:Application[])=>({count:items.length, interviews:items.filter(a=>a.interviewed).length,offers:items.filter(a=>a.offered).length});
  const performance = {
    drafts:apps.filter(a=>a.status==="prepared").length,waiting:waiting.length,attention:attention.length,
    uncertain:apps.filter(a=>a.status==="submitted_uncertain").length,
    assisted:totals(assisted),manual:totals(manual),other:confirmed.length-assisted.length-manual.length,
  };
  return {jobs,runs,performance};
}
export type Journey = Awaited<ReturnType<typeof journeyReport>>;
