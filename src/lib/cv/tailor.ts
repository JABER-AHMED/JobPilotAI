import { matchSkills } from "@/lib/engine/scoring";
import { splitItems, type CvData } from "./schema";

/** Reorder existing evidence only. Keep experience chronological and preserve the original document. */
export function tailorCv(master: CvData, jobText: string) {
  const data = structuredClone(master);
  const skills = matchSkills(jobText, [...new Set(master.skills.flatMap(s => splitItems(s.items)))]);
  const hits = (s: string) => matchSkills(s, skills).length;
  const rank = (a: string, b: string) => hits(b) - hits(a);
  for (const group of data.skills) group.items = splitItems(group.items).sort(rank).join(", ");
  data.skills.sort((a, b) => rank(a.items, b.items));
  data.projects.sort((a, b) => rank(a.name + " " + a.description, b.name + " " + b.description));
  for (const job of data.experience) job.bullets.sort(rank);
  const evidence = data.experience.flatMap(e => e.bullets).concat(data.projects.map(p => p.description));
  return { data, skills, evidence: evidence.filter(line => hits(line)).sort(rank).slice(0, 3) };
}
