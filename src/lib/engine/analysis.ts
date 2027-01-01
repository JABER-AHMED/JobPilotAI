import { z } from "zod";
import type { AIProvider } from "@/lib/ai/provider";
import { redact, structured } from "@/lib/ai/structured";
import type { ApplicationProfile } from "@/lib/schemas";
import type { CvData } from "@/lib/cv/schema";
import { canonical, negated, postingLines, technologyGroups, technologies, type Priority } from "./requirements";
import { requiredYears } from "./scoring";

type Fact = { source: string; text: string };
type Status = "supported" | "related" | "missing" | "check";
type Finding = { requirement: string; quote: string; priority: Priority; status: Status; evidence: Fact | null; note: string };
export type Analysis = { rows: Finding[]; mode: "ai" | "local" | "fallback"; truncated: boolean };

function evidence(profile: ApplicationProfile, cv?: CvData) {
  const facts: Fact[] = [];
  function add(source: string, text?: string) {
    if (text?.trim()) facts.push({ source, text: redact(text.trim()).slice(0, 500) });
  }
  add("Profile · experience", profile.yearsExperience && profile.yearsExperience + " years overall");
  add("Profile · languages", profile.languages);
  add("Profile · role", profile.currentRole);
  add("Profile · certifications", profile.certifications);
  add("Profile · education", profile.education);
  cv?.experience.forEach((role, i) => role.bullets.forEach(t => add("CV · role " + (i + 1), t)));
  cv?.projects.forEach((p, i) => add("CV · project " + (i + 1), p.description));
  cv?.skills.forEach(g => add("CV · skills", g.items));
  add("CV · languages", cv?.languages);
  add("CV · summary", cv?.summary);
  cv?.certifications.forEach(cert => add("CV · certification", [cert.name, cert.issuer, cert.year].join(" ")));
  cv?.education.forEach(entry => add("CV · degree", [entry.degree, entry.details].join(" ")));
  cv?.experience.forEach((role,i) => add("CV · role " + (i + 1), role.role));
  add("Profile · skills", profile.skills);
  return facts;
}

const concepts: [string, RegExp][] = [
  ["Delivery pipelines", /\b(?:CI\s*\/\s*CD|GitHub Actions|Jenkins|GitLab CI|continuous delivery|continuous integration)\b/i],
  ["Infrastructure as code", /\b(?:IaC|infrastructure as code|Terraform|CloudFormation|Pulumi)\b/i],
  ["Relational databases", /\b(?:relational databases?|relationsdatabaser|Postgres(?:ql)?|MySQL|SQL Server)\b/i],
  ["Browser testing", /\b(?:end.to.end test\w*|E2E|Playwright|Cypress|Selenium)\b/i],
  ["Mentoring", /\b(?:mentor\w*|coach\w*|handledning|handleda)\b/i],
  ["Cloud platforms", /\b(?:cloud|molntjänster|AWS|Azure|GCP)\b/i],
];
const priorityOrder = { required: 0, preferred: 1, mentioned: 2 };
const decision = z.object({
  quote: z.string().trim().min(3).max(400),
  priority: z.enum(["required", "preferred", "mentioned"]),
  status: z.enum(["supported", "related", "missing", "check"]),
  fact: z.number().int().nonnegative().nullable(),
  note: z.string().trim().min(1).max(240),
});
const response = z.object({ findings: z.array(decision).min(1).max(16) });

export async function analyzeMatch(description: string, profile: ApplicationProfile, cv?: CvData, ai?: AIProvider | null): Promise<Analysis> {
  const facts = evidence(profile, cv);
  const local: Finding[] = [];
  const seen = new Set<string>();
  const lines = postingLines(description).sort((a,b) => priorityOrder[a.priority] - priorityOrder[b.priority]);
  for (const { text, priority } of lines) {
    if (negated.test(text)) continue;
    function add(requirement: string, status: Status, evidence: Fact | undefined, note: string) {
      if (seen.has(canonical(requirement))) return;
      seen.add(canonical(requirement));
      local.push({ requirement, quote: text.slice(0, 400), priority, status, evidence: evidence ?? null, note });
    }
    const before = local.length;
    const tech = technologies(text);
    const years = requiredYears(text);
    if (years) {
      const fact = facts.find(f => f.source === "Profile · experience");
      const enough = fact && Number(profile.yearsExperience) >= years;
      add(years + "+ years", !fact ? "missing" : enough && !tech.length ? "supported" : "check", fact,
        !fact ? "Add your experience to your profile." : !enough ? "The stated minimum exceeds your overall experience." :
        tech.length ? "Overall experience does not establish years with a particular technology." : "Your profile covers the stated years.");
    }
    if (/\b(svenska|swedish)\b/i.test(text)) {
      const fact = facts.find(f => f.source.endsWith("languages") && /\b(svenska|swedish)\b/i.test(f.text));
      add("Swedish", fact ? "check" : "missing", fact, "Confirm the level requested in the posting.");
    }
    for (const group of technologyGroups(text)) {
      const names = group.map(canonical);
      const exact = facts.find(f => technologies(f.text).some(t => names.includes(canonical(t))));
      const concept = concepts.find(([,re]) => group.some(t => re.test(t)));
      const related = concept && facts.find(f => concept[1].test(f.text));
      add(group.join(" or "), exact ? "supported" : related ? "related" : "missing", exact ?? related,
        exact ? "A requested technology appears in your evidence." : related && concept ? "Related experience in " + concept[0].toLowerCase() + ". Verify the specific tool." :
        "No direct evidence found. Add an example only if accurate.");
    }
    for (const [label, re] of concepts) {
      if (!re.test(text) || tech.some(t => re.test(t))) continue;
      const fact = facts.find(f => re.test(f.text));
      add(label, fact ? "related" : "missing", fact, "Check whether your example covers this responsibility.");
    }
    if (!tech.length && !years && priority !== "mentioned" && before === local.length && text.length > 4)
      add(text.slice(0, 90), "check", undefined, "Review this wording against your experience.");
  }

  const clean = redact(description);
  const posting = clean.slice(0, 14000);
  const inputFacts = facts.slice(0, 48);
  if (ai && posting.trim() && facts.length) {
    try {
      const result = await structured(ai, "match",
        'Compare English or Swedish requirements by meaning with numbered candidate facts. Distinguish transferable skills from direct evidence. Never infer proficiency or duration. Return {"findings":[{"quote":"verbatim contiguous job requirement","priority":"required|preferred|mentioned","status":"supported|related|missing|check","fact":0,"note":"brief reason in English"}]}. Use a zero-based fact index or null if absent. Up to 16 distinct requirements, prioritising mandatory ones.',
        { posting, facts: inputFacts }, response);
      const rows: Finding[] = [];
      for (const item of result.findings) {
        const fact = item.fact === null ? null : inputFacts[item.fact];
        if (!posting.includes(item.quote) || fact === undefined || rows.some(r => r.quote === item.quote)) continue;
        if (!fact && ["related", "supported"].includes(item.status)) continue;
        if (fact && item.status === "missing") continue;
        const line = lines.find(l => l.text.includes(item.quote));
        // A posting line may contain multiple independent skills. Check a single quoted skill
        // against its own evidence before considering conflicts on the whole line.
        const exact = local.find(r => canonical(r.requirement) === canonical(item.quote));
        if (exact?.priority === "required" && exact.status === "missing" && item.status !== "missing") continue;
        const conflicts = exact ? exact.priority === "required" && exact.status !== "supported" :
          local.some(r => r.priority === "required" && r.status !== "supported" && r.quote.includes(item.quote));
        const exactTool = technologies(item.quote).find(t => canonical(t) === canonical(item.quote));
        if (exactTool && item.status === "supported" &&
            !technologies(fact!.text).some(t => canonical(t) === canonical(exactTool))) continue;
        rows.push({ requirement: item.quote, quote: item.quote, priority: line?.priority === "required" ? "required" : item.priority,
          evidence: fact, status: conflicts && item.status === "supported" ? "check" : item.status, note: item.note });
      }
      if (rows.length) {
        for (const row of local) {
          const unresolved = row.priority === "required" && row.status !== "supported";
          const assessed = rows.some(r => r.quote === row.quote || r.requirement === row.requirement);
          if (!assessed || (unresolved && !rows.some(r => r.requirement === row.requirement && r.status !== "supported"))) rows.push(row);
        }
        return { mode: "ai", rows: rows.sort((a,b) => priorityOrder[a.priority] - priorityOrder[b.priority]).slice(0, 40),
          truncated: rows.length > 40 || posting.length < clean.length || inputFacts.length < facts.length || result.findings.length === 16 };
      }
    } catch { /* Invalid output or unavailable provider. Use the local evidence below. */ }
  }
  return { mode: ai ? "fallback" : "local", rows: local.slice(0, 30), truncated: local.length > 30 };
}
