import { z } from "zod";
import type { AIProvider } from "@/lib/ai/provider";
import { redact, structured } from "@/lib/ai/structured";
import { canonical, postingLines, technologies } from "@/lib/engine/requirements";
import type { CvData } from "./schema";

const output = z.object({ edits: z.array(z.object({
  bullet: z.number().int().nonnegative(), requirement: z.number().int().nonnegative(),
  suggestion: z.string().trim().min(5).max(400),
})).max(8) });

const verbs: Record<string,string> = {
  building: "Built", developing: "Developed", creating: "Created", implementing: "Implemented",
  supporting: "Supported", testing: "Tested", maintaining: "Maintained", designing: "Designed",
};

function tighten(text: string) {
  return text.replace(/^I (built|developed|created|implemented|supported|tested|maintained|designed)\b/i,
    (_, verb: string) => verb[0].toUpperCase() + verb.slice(1))
    .replace(/^I was (\w+)\b/i, (match, verb: string) => verbs[verb.toLowerCase()] ?? match)
    .replace(/\bin order to\b/gi, "to").replace(/\butili[sz]ed\b/gi, "used");
}

function safeEdit(original: string, suggestion: string) {
  const anchors = (s: string) => [
    ...technologies(s).map(canonical),
    ...s.match(/\b[A-Z]{2,}\b/g) ?? [],
    ...s.match(/\d+(?:[.,]\d+)*%?|\b(?:assisted|supported|helped|contributed|co-led|never|no|not|without|inte|led|owned|managed|architected|spearheaded|increased|reduced|doubled|tripled)\b/gi) ?? [],
  ].map(t => t.toLowerCase()).sort().join("|");
  const addedNames = suggestion.split(/\s+/).slice(1).some(word =>
    /^\p{Lu}/u.test(word) && !original.toLowerCase().includes(word.toLowerCase().replace(/[^\p{L}\d]+$/u, "")));
  return !addedNames && suggestion !== original && !suggestion.includes("[redacted]") && redact(suggestion) === suggestion &&
    anchors(original) === anchors(suggestion);
}

export async function suggestEdits(data: CvData, posting: string, ai?: AIProvider | null) {
  const bullets = data.experience.flatMap((e, role) => e.bullets.map((original, index) => ({ role, index, original })))
    .filter(b => b.original.trim() && redact(b.original) === b.original).slice(0, 40);
  const requirements = postingLines(redact(posting)).map(l => l.text.slice(0, 300)).slice(0, 50);
  function edit(bullet: number, requirement: number, suggestion: string) {
    const b = bullets[bullet];
    if (!b || !requirements[requirement] || !safeEdit(b.original, suggestion)) return [];
    return [{ ...b, requirement: requirements[requirement], suggestion }];
  }
  if (ai && bullets.length && requirements.length) {
    try {
      const result = await structured(ai, "rewrite",
        'Return {"edits":[{"bullet":0,"requirement":0,"suggestion":"..."}]} with zero-based indexes. Select up to eight relevant bullets. Tighten each using ONLY facts from that single bullet. Preserve language, tools, ownership, qualifiers and numbers exactly. Never add facts from the requirement.',
        { bullets: bullets.map(b => b.original), requirements }, output);
      const edits = result.edits.flatMap(e => edit(e.bullet, e.requirement, e.suggestion))
        .filter((e,i,all) => all.findIndex(x => x.role === e.role && x.index === e.index) === i);
      if (edits.length) return { edits, mode: "ai" };
    } catch { /* Use local edits if generation fails. */ }
  }
  const edits = bullets.flatMap((b,i) => {
    const tools = technologies(b.original).map(canonical);
    const line = requirements.findIndex(r => technologies(r).some(t => tools.includes(canonical(t))));
    return edit(i, line, tighten(b.original));
  });
  return { edits, mode: ai ? "fallback" : "local" };
}
