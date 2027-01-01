import Link from "next/link";
import { Icon } from "@/components/ui/icons";
import { analyzeMatch } from "@/lib/engine/analysis";
import { scoreJob } from "@/lib/engine/scoring";
import { evaluateCases } from "@/lib/engine/matching-cases";
import { evaluateEvidence } from "@/lib/engine/evaluate-evidence";
import { emptyCv } from "@/lib/cv/schema";
import { suggestEdits } from "@/lib/cv/rewrite";
import { prepareInterview } from "@/lib/prep/interview";
import { applicationProfileSchema } from "@/lib/schemas";
import { Tour } from "./tour";

export const metadata = {
  title:"Try JobPilot AI · Interactive demo",
  description:"Compare a fictional CV with two engineering roles, revise a bullet and prepare for an interview.",
};

// Entirely static examples. No account lookup, provider or database dependency.
export default async function Demo() {
  const profile = applicationProfileSchema.parse({skills:"React, TypeScript, PostgreSQL", yearsExperience:"4"});
  const cv = emptyCv();
  const bullets = [
    "I built a React dashboard in order to track 12 delivery routes.",
    "I developed TypeScript reports for a team of 8 dispatchers.",
    "I created PostgreSQL views for weekly delivery summaries.",
  ];
  cv.experience.push({role:"Software Developer",company:"Parcel Studio",location:"Stockholm",start:"2022",end:"2026",bullets});
  const examples = await Promise.all([
    { title:"Frontend Developer", company:"Fjordline Studio", description:"Required: React and TypeScript. Docker is preferred." },
    { title:"Backend Developer", company:"Birch Harbour", description:"Krav: PostgreSQL och Java. Meriterande: Docker." },
  ].map(async job => {
    const { score, components } = scoreJob({...job,location:"Stockholm",employmentType:"Full time"},profile,{
      targetRoles:["Frontend Developer","Backend Developer"], allowedLocations:["Stockholm"],allowedEmploymentTypes:["Full time"],
    });
    const analysis = await analyzeMatch(job.description,profile,cv);
    const { edits } = await suggestEdits(cv,job.description);
    const practice = await prepareInterview(job.description,bullets.join("\n"));
    return {...job,score,components,findings:analysis.rows,edit:edits[0],question:practice?.cards[0]};
  }));
  const benchmark = evaluateCases(scoreJob);
  const checks = await evaluateEvidence();
  return <main className="mx-auto max-w-6xl px-5 pb-16 sm:px-8">
    <header className="flex items-center justify-between border-b border-border py-5">
      <div className="flex items-center gap-2 text-lg font-bold tracking-tight">
        <span className="bg-brand grid size-9 place-items-center rounded-xl text-white"><Icon name="plane" className="size-5"/></span>
        JobPilot AI
      </div>
      <Link href="/login" className="rounded-full border border-border bg-surface px-5 py-2 text-sm font-medium hover:border-primary">Sign in →</Link>
    </header>
    <section className="max-w-3xl py-10 md:py-14">
      <p className="text-xs font-bold tracking-[0.17em] text-primary uppercase">Interactive demo · Fictional candidate</p>
      <h1 className="mt-4 text-4xl font-semibold tracking-tight text-balance sm:text-6xl">Which role fits <span className="text-gradient">your experience?</span></h1>
      <p className="mt-5 max-w-2xl text-base leading-relaxed text-muted sm:text-lg">Explore two listings with Alex, a developer in Stockholm. Check the evidence, tighten a CV bullet and try an interview question.</p>
    </section>
    <Tour examples={examples} />
    <section className="mt-10 border-t border-border pt-8" aria-labelledby="evaluation">
      <h2 id="evaluation" className="text-xl font-semibold">How we test matching</h2>
      <p className="mt-2 max-w-3xl text-sm leading-6 text-muted">The local rules check English and Swedish postings for required skills, alternatives, language levels and experience. These curated regression cases measure the rules on specific examples. They cannot predict interview outcomes or assess a live AI model.</p>
      <dl className="mt-5 grid grid-cols-2 gap-3 md:grid-cols-4">
        {[["Cases passed",benchmark.passed+" / "+benchmark.total],["Gaps identified",benchmark.tp],["False alarms",benchmark.fp],["Missed gaps",benchmark.fn]].map(([label,value]) =>
          <div className="rounded-2xl border border-border bg-surface p-4" key={label}>
            <dt className="text-sm text-muted">{label}</dt><dd className="mt-1 text-2xl font-semibold tabular-nums">{value}</dd>
          </div>)}
      </dl>
      <details className="mt-4 rounded-2xl border border-border bg-surface p-5 text-sm">
        <summary className="cursor-pointer font-semibold">Simulated AI response checks · {checks.filter(c=>c.passed).length} / {checks.length} passed</summary>
        <p className="my-3 text-muted">Each test feeds a fixed response into the same evidence checks used by the app.</p>
        {checks.map(check=><p key={check.label} className="py-1">
          <strong className={check.passed ? "text-success" : "text-danger"}>{check.passed ? "Pass" : "Fail"}</strong> · {check.label}
        </p>)}
      </details>
      <p className="mt-6 text-xs text-muted">This demo runs on precomputed examples. No sign-in, paid AI calls or application submissions.</p>
    </section>
  </main>;
}
