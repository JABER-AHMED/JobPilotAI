import { z } from "zod";
import type { AIProvider } from "@/lib/ai/provider";
import { redact, structured } from "@/lib/ai/structured";
import { canonical, postingLines, technologies } from "@/lib/engine/requirements";

const questions = z.object({questions:z.array(z.object({
  question:z.string().trim().min(10).max(320), followUp:z.string().trim().min(5).max(240),
  requirement:z.number().int().nonnegative(), evidence:z.number().int().nonnegative().nullable(),
})).min(1).max(6)});

export async function prepareInterview(posting:string, snapshot:string, ai?:AIProvider|null) {
  const facts = snapshot.split(/\r?\n/).map(s => s.trim())
    .filter(s => s.length >= 8 && redact(s) === s && !/^(?:work experience|professional summary|education|certifications|languages|projects|skills)$/i.test(s))
    .sort((a,b) => Number(/^[-•] /.test(b)) - Number(/^[-•] /.test(a)))
    .map(s => s.replace(/^[-•] /, "").slice(0,400)).slice(0,60);
  const requirements = postingLines(redact(posting)).filter(l => l.text.length > 4)
    .sort((a,b) => Number(b.priority === "required") - Number(a.priority === "required"))
    .map(l => l.text.slice(0,350)).slice(0,40);
  if (!requirements.length || !facts.length) return null;
  if (ai) {
    try {
      const result = await structured(ai,"interview",
        'Write 4-6 concise behavioural, technical and gap questions with follow-ups. No invented accomplishments or sample answers. Return {"questions":[{"question":"...","followUp":"...","requirement":0,"evidence":0}]} using zero-based indexes into requirements and facts. For gaps set evidence to null. Include at least one CV-based question.',
        {requirements,facts},questions);
      const cards = result.questions.flatMap(q => {
        if (!requirements[q.requirement] || (q.evidence !== null && !facts[q.evidence])) return [];
        return [{question:q.question,followUp:q.followUp,requirement:requirements[q.requirement],evidence:q.evidence === null ? null : facts[q.evidence]}];
      });
      if (cards.some(c => c.evidence)) return {mode:"ai",cards};
    } catch { /* Local practice remains available. */ }
  }
  const cards = requirements.map(requirement => {
    const tools = technologies(requirement);
    const evidence = facts.find(f => technologies(f).some(t => tools.map(canonical).includes(canonical(t)))) ?? null;
    return {requirement,evidence,
      question: evidence ? "How did you apply " + tools.filter(t => technologies(evidence).map(canonical).includes(canonical(t))).join(", ") + " in this work?"
        : "Which experience transfers to this requirement, and what would you still need to learn?",
      followUp: evidence ? "What trade-off did you make and how did you measure the result?" : "What would you do in your first month to close the gap?"};
  }).sort((a,b) => Number(!!b.evidence)-Number(!!a.evidence)).slice(0,4);
  cards.push({requirement:cards[0].requirement,evidence:cards[0].evidence ?? facts[0],
    question:"Tell me about a difficult decision in this work. How did you bring others along?",
    followUp:"What would you do differently in this role?"});
  return {mode:ai ? "fallback" : "local",cards};
}
