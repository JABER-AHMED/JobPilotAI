import { z } from "zod";
import type { AIProvider } from "./provider";
import { structured } from "./structured";
import { priorityGaps, type Demand } from "../market";

const step = z.object({
  skill:z.string(),practice:z.string().trim().min(1).max(350),verify:z.string().trim().min(1).max(250),
});
export type Step = z.infer<typeof step>;

function exercise(name:string):[string,string] {
  switch (name) {
    case "Docker": return ["Containerise a small API and its database with Compose.","Start from a fresh checkout. Show that a restart preserves records and the health check recovers."];
    case "Kubernetes": return ["Deploy a demo service to a local cluster with readiness probes and two replicas.","Replace one pod during a test request loop and document recovery time."];
    case "GitHub Actions": case "CI/CD": case "Jenkins":
      return ["Build a "+name+" pipeline for tests and a preview build.","Show a failing change blocking the build, then fix it and capture the passing run."];
    case "Linux": case "Prometheus": case "Grafana":
      return ["Track latency and resource usage for a local service using "+name+".","Reproduce a slowdown and document the metrics that helped you find its cause."];
    case "AWS": case "GCP": case "Azure": case "Terraform":
      return ["Design a small web service using "+name+". Diagram access permissions, storage and backups without provisioning paid resources.","Walk through a failure and explain how you would restore service and limit costs."];
    case "PostgreSQL": case "MySQL": case "SQL": case "MongoDB": case "Redis": case "Elasticsearch":
      return ["Use "+name+" to store and search a sample job catalogue. Add a suitable index or lookup key.","Compare results and response times before and after the change on the same dataset."];
    case "React": case "Vue": case "Angular": case "Next.js": case "Svelte": case "CSS": case "HTML": case "Tailwind CSS":
      return ["Use "+name+" to build a searchable vacancy list with keyboard navigation and a mobile layout.","Test keyboard-only use, a narrow screen and a search with no results."];
    default: return ["Use "+name+" to prototype a job tracker that groups fictional applications by stage.","Show how the prototype handles duplicate records and missing stages. Document one design trade-off."];
  }
}

export function localPlan(skills:Demand[]): Step[] {
  return priorityGaps(skills).map(({name})=>{
    const [practice,verify] = exercise(name);
    return {skill:name,practice,verify};
  });
}

export async function careerPlan(ai:AIProvider, skills:Demand[]) {
  const gaps = priorityGaps(skills).map(({name,required,preferred})=>({skill:name,required,preferred}));
  if (!gaps.length) return [];
  const schema = z.array(step).length(gaps.length).refine(rows=>rows.every((r,i)=>r.skill===gaps[i].skill));
  return structured(ai,"career",
    'Return an array of {"skill":"exact input skill","practice":"a specific one-week portfolio project","verify":"a test and evidence to show in an interview"}. One item per gap in order. Connect to listed strengths where useful. Do not invent experience, statistics, links or job offers.',
    {gaps,strengths:skills.filter(s=>s.known).slice(0,8).map(s=>s.name)},schema);
}
