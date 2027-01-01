import { splitList } from "./normalize";

const technology = /(?<![\p{L}\d+#])(?:JavaScript|TypeScript|React(?:\.js)?|Node\.?js|Next\.?js|Vue(?:\.js)?|Angular|Java|Python|Kotlin|Swift|C\+\+|C#|\.NET|Ruby|Rust|PHP|PostgreSQL|Postgres|MySQL|SQL|Redis|Docker|Kubernetes|K8s|Terraform|Azure|AWS|GCP|GraphQL)(?![\p{L}\d+#])/giu;
// Broader vocabulary for analytics only. Keep the application eligibility checks unchanged.
const marketExtras = /(?<![\p{L}\d+#])(?:Linux|Windows|Git|GitHub Actions|CI\/CD|Jenkins|Ansible|Prometheus|Grafana|Kafka|MongoDB|Elasticsearch|Snowflake|Pandas|PyTorch|TensorFlow|Figma|HTML|CSS|Tailwind CSS|Svelte|Spring Boot|Django|FastAPI|Laravel|Power BI)(?![\p{L}\d+#])/giu;
export const marketTechnology = new RegExp(technology.source + "|" + marketExtras.source,"giu");
const mandatory = /\b(?:krav|kräver|obligatoriska?|måste|minst|required|mandatory|must|requirements|minimum|essential)\b/i;
const preferred = /(?<!\p{L})(?:meriterande|önskvärt|plus|preferred|nice[- ]to[- ]have|optional|bonus|not required|inget krav)(?!\p{L})/iu;
export const negated = /\b(?:not required|inget krav|inte ett krav|not needed)\b/i;
export const canonical = (s: string) => s.toLowerCase().replace(/\.js$/, "js").replace(/^(react|vue)js$/, "$1")
  .replace(/^postgres$/, "postgresql").replace(/^k8s$/, "kubernetes");
const includesSwedish = /\b(?:svenska|swedish)\b/i;
const fluent = /\b(?:fluent|fluency|flytande|native|modersmål|c1|c2)\b/i;

export function technologies(text: string) {
  return [...new Set(text.match(technology) ?? [])];
}

// Keep alternatives local to adjacent technology names. A second clause can impose another obligation.
export function technologyGroups(text: string, vocabulary = technology): string[][] {
  const groups: string[][] = [];
  let end = 0;
  for (const match of text.matchAll(vocabulary)) {
    const join = text.slice(end, match.index).trim();
    if (groups.length && /^,?\s*(or|eller)$/i.test(join)) groups[groups.length - 1].push(match[0]);
    else groups.push([match[0]]);
    end = match.index + match[0].length;
  }
  return groups;
}

export type Priority = "required" | "preferred" | "mentioned";

function explicit(text: string): Priority | null {
  if (negated.test(text) || preferred.test(text)) return "preferred";
  if (mandatory.test(text) || (includesSwedish.test(text) && fluent.test(text))) return "required";
  return null;
}

function clauses(sentence: string) {
  // Keep comma-separated lists intact unless an explicit change of priority follows.
  const chunks: string[] = [];
  let start = 0;
  let previous = 0;
  let priority: Priority | null = null;
  for (const match of sentence.matchAll(/,\s*|\b(?:but|men|whereas|medan)\b\s+|$/gi)) {
    const next = explicit(sentence.slice(previous, match.index));
    if (priority && next && priority !== next) {
      chunks.push(sentence.slice(start, previous).replace(/(?:,|\b(?:but|men|whereas|medan))\s*$/i,""));
      start = previous;
    }
    priority = next ?? priority;
    previous = match.index + match[0].length;
  }
  return [...chunks, sentence.slice(start)];
}

export function postingLines(description: string) {
  let section: Priority = "mentioned";
  const lines: { text: string; priority: Priority }[] = [];
  const sentences = description.split(/\n+|(?<=[.!?;])\s+|(?=\b(?:meriterande|preferred|krav|requirements):)/i);
  for (const raw of sentences) {
    const sentence = raw.trim();
    if (!sentence) continue;
    const heading = /^(?:krav|requirements|required skills|preferred|meriterande|nice to have|qualifications|responsibilities|about us|vi erbjuder|om oss):?$/i.test(sentence);
    if (heading || (sentence.length < 45 && sentence.endsWith(":"))) {
      section = explicit(sentence) ?? "mentioned";
      continue;
    }
    for (const part of clauses(sentence)) {
      const text = part.trim();
      if (text) lines.push({ text, priority: explicit(text) ?? section });
    }
  }
  return lines;
}

export function requirementLines(description: string) {
  return postingLines(description).filter(line => line.priority !== "preferred")
    .map(({ text, priority }) => ({ text, required: priority === "required" }));
}

export function requirementGaps(description: string, skills: string[], languages: string) {
  const known = new Set(skills.map(canonical));
  const swedish = splitList(languages).find(x => includesSwedish.test(x));
  const gaps: string[] = [];
  for (const { text, required } of requirementLines(description)) {
    if (!required) continue;
    const missing = technologyGroups(text).filter(group => !group.some(t => known.has(canonical(t))));
    if (missing.length) {
      const labels = missing.map(group => group.join(" or "));
      gaps.push(`Confirm ${[...new Set(labels)].join(", ")} · “${text.slice(0, 180)}”`);
    }
    if (includesSwedish.test(text) && (!swedish || (fluent.test(text) && !fluent.test(swedish))))
      gaps.push(`Confirm Swedish proficiency · “${text.slice(0, 180)}”`);
  }
  return [...new Set(gaps)].slice(0, 6);
}
