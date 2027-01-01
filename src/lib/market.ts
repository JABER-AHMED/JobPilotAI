import { canonical, marketTechnology, negated, postingLines, technologyGroups, type Priority } from "./engine/requirements";
import { splitList } from "./engine/normalize";

const ranks = { required:3, preferred:2, mentioned:1 };
const names:Record<string,string> = {
  javascript:"JavaScript",typescript:"TypeScript",react:"React",nodejs:"Node.js",nextjs:"Next.js",vue:"Vue",
  postgresql:"PostgreSQL",mysql:"MySQL",sql:"SQL",aws:"AWS",gcp:"GCP",php:"PHP",graphql:"GraphQL",".net":".NET",
  "github actions":"GitHub Actions","ci/cd":"CI/CD",mongodb:"MongoDB",pytorch:"PyTorch",tensorflow:"TensorFlow",
  html:"HTML",css:"CSS","tailwind css":"Tailwind CSS","spring boot":"Spring Boot",fastapi:"FastAPI","power bi":"Power BI",
  "c++":"C++","c#":"C#",kubernetes:"Kubernetes",
};

export function extractSkills(title:string,description:string) {
  const found = new Map<string,Priority>();
  for (const {text,priority} of [{text:title,priority:"mentioned" as const},...postingLines(description)]) {
    if (negated.test(text)) continue;
    // Alternatives signal demand, but no single option is mandatory.
    for (const group of technologyGroups(text,marketTechnology)) {
      const keys = new Set(group.map(canonical));
      const level = keys.size>1 && priority==="required" ? "mentioned" : priority;
      for (const key of keys) {
        const previous = found.get(key);
        if (!previous || ranks[level]>ranks[previous]) found.set(key,level);
      }
    }
  }
  return found;
}

export type Demand = {key:string; name:string; known:boolean; count:number; skipped:number} & Record<Priority,number>;

export function skillDemand(jobs:{skills:Map<string,Priority>; skipped:boolean}[],profile:string) {
  const known = new Set(splitList(profile).map(canonical));
  const result = new Map<string,Demand>();
  for (const j of jobs) for (const [key,priority] of j.skills) {
    const row = result.get(key) ?? {
      key,name:names[key] ?? key[0].toUpperCase()+key.slice(1),known:known.has(key),
      count:0,skipped:0,required:0,preferred:0,mentioned:0,
    };
    row.count++;
    row[priority]++;
    if (j.skipped) row.skipped++;
    result.set(key,row);
  }
  return [...result.values()].sort((a,b)=>b.count-a.count || b.required-a.required || a.name.localeCompare(b.name));
}

export function priorityGaps(skills:Demand[]) {
  return skills.filter(s=>!s.known && s.required+s.preferred>0)
    .sort((a,b)=>b.required-a.required || b.preferred-a.preferred || b.count-a.count).slice(0,3);
}

export const weekdays = ["Mon","Tue","Wed","Thu","Fri","Sat","Sun"];
const clock = new Intl.DateTimeFormat("en-GB",{timeZone:"Europe/Stockholm",weekday:"short",hour:"2-digit",hourCycle:"h23"});
export function timing(jobs:{published_at:string|null;discovered_at:string;score:number|null}[],mode:"published_at"|"discovered_at") {
  const days = weekdays.map(day=>({day,total:0,strong:0,hours:Array<number>(24).fill(0)}));
  for (const j of jobs) {
    const date = j[mode];
    if (!date) continue;
    const parts = clock.formatToParts(new Date(date));
    const day = days.find(d=>d.day===parts.find(p=>p.type==="weekday")?.value)!;
    day.hours[Number(parts.find(p=>p.type==="hour")?.value)]++;
    day.total++;
    if ((j.score ?? 0)>=80) day.strong++;
  }
  return days;
}
