"use client";

import { useState } from "react";
import { Badge, Button, cx } from "@/components/ui";
import type { Analysis } from "@/lib/engine/analysis";
import type { ScoreComponent } from "@/lib/engine/types";

type Example = {
  title:string; company:string; description:string; score:number; components:ScoreComponent[];
  findings:Analysis["rows"];
  edit?:{original:string;suggestion:string;requirement:string};
  question?:{question:string;followUp:string;evidence:string|null};
};
const steps = ["Match","Tailor CV","Interview"];

export function Tour({examples}:{examples:Example[]}) {
  const [selected,select] = useState(0);
  const [step,go] = useState(0);
  const [accepted,accept] = useState(false);
  const job = examples[selected];
  const {edit,question} = job;
  return <section aria-label="Job search walkthrough" className="card-shadow grid overflow-hidden rounded-3xl border border-border bg-surface md:grid-cols-[18rem_1fr]">
    <div className="bg-slate-950 p-5 text-white sm:p-7">
      <div className="flex items-center gap-3">
        <span className="grid size-11 shrink-0 place-items-center rounded-full bg-indigo-200 font-semibold text-indigo-950">AL</span>
        <div><h2 className="font-semibold">Alex Lind</h2><p className="text-xs text-slate-300">4 years · Stockholm</p></div>
      </div>
      <p className="mt-4 text-sm text-slate-300">React · TypeScript · PostgreSQL</p>
      <h3 className="mt-7 mb-3 text-xs font-medium tracking-widest text-slate-400 uppercase">Choose a role</h3>
      <div className="grid gap-3 sm:grid-cols-2 md:grid-cols-1">
        {examples.map((role,i)=><button key={role.title} aria-pressed={i===selected}
          onClick={()=>{ select(i);go(0);accept(false); }}
          className={cx("rounded-2xl border p-4 text-left transition",i===selected ? "border-indigo-400 bg-indigo-500/25" : "border-slate-700 hover:border-indigo-300")}>
          <span className="block font-medium">{role.title}</span>
          <span className="mt-1 block text-sm text-slate-300">{role.company}</span>
          <span className="mt-3 block text-sm font-semibold text-indigo-200">{role.score} / 100 match</span>
          <span className="mt-2 block h-1.5 rounded-full bg-slate-700"><span className="block h-full rounded-full bg-indigo-300" style={{width:role.score+"%"}} /></span>
        </button>)}
      </div>
    </div>
    <div className="min-w-0 p-5 sm:p-8">
      <div className="flex flex-wrap gap-x-5 gap-y-2 border-b border-border text-sm font-semibold">
        {steps.map((label,i)=><button key={label} aria-pressed={i===step} onClick={()=>go(i)}
          className={cx("border-b-2 pb-3",i===step ? "border-primary text-primary":"border-transparent text-muted hover:text-foreground")}>{i+1}. {label}</button>)}
      </div>
      <div key={job.title+step} aria-live="polite" className="my-6 space-y-4">
        <h2 className="text-xl font-semibold tracking-tight">{job.title}</h2>
        <p className="border-l-2 border-primary pl-3 text-sm text-muted">{job.description}</p>
        {step===0 && <>
          {job.findings.map(row=><div key={row.requirement} className="border-b border-border pb-3 text-sm">
            <div className="flex flex-wrap items-center justify-between gap-2"><strong>{row.requirement}</strong>
              <Badge tone={row.status==="supported"?"success":"warning"}>{row.status==="supported"?"Evidence found":"Check evidence"} · {row.priority}</Badge>
            </div>
            <p className="mt-1 leading-relaxed text-muted">{row.evidence?.text ?? row.note}</p>
          </div>)}
          <details className="text-sm"><summary className="cursor-pointer font-medium text-primary">Explore the score</summary>
            {job.components.map(c=><p key={c.key} className="mt-2">{c.label} · {c.points}/{c.max} · {c.note}</p>)}
          </details>
        </>}
        {step===1 && edit && <>
          <div className="grid gap-3 sm:grid-cols-2">{[edit.original,edit.suggestion].map((line,i)=>
            <div key={line} className={cx("rounded-2xl border p-4",Number(accepted)===i ? "border-primary bg-primary/5":"border-border")}>
              <h3 className="text-xs font-semibold tracking-wider text-muted uppercase">{i?"Suggestion":"Original"}</h3>
              <p className="mt-2 text-sm leading-relaxed">{line}</p>
            </div>)}</div>
          <p className="text-sm text-muted">The suggested edit shortens the sentence and preserves Alex’s tools and numbers.</p>
          <Button onClick={()=>accept(!accepted)}>{accepted?"Undo change":"Use this edit"}</Button>
        </>}
        {step===2 && question && <>
          <p className="text-lg font-medium">{question.question}</p>
          <p className="rounded-xl bg-surface-2 p-4 text-sm">CV evidence · {accepted && question.evidence===edit?.original ? edit?.suggestion : question.evidence}</p>
          <details className="text-sm"><summary className="cursor-pointer font-semibold text-primary">Reveal follow-up</summary>
            <p className="mt-3">{question.followUp}</p></details>
        </>}
      </div>
      <Button variant="primary" onClick={()=>{go((step+1)%3);if(step===2)accept(false);}}>
        {["Tailor the CV →","Practice an interview →","Start again"][step]}
      </Button>
    </div>
  </section>;
}
