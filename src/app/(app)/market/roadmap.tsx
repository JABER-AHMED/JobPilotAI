"use client";

import { useState, useTransition } from "react";
import { Button } from "@/components/ui";
import type { Step } from "@/lib/ai/career";
import { generatePlan } from "./actions";

export function Roadmap({local,sweden,strong,enabled}:{local:Step[];sweden:boolean;strong:boolean;enabled:boolean}) {
  const [ai,setAi] = useState<Step[]|null>();
  const [pending,start] = useTransition();
  return <>
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h2 className="text-lg font-semibold">Learning roadmap</h2>
      {enabled && !!local.length && <Button disabled={pending} onClick={()=>start(async()=>{
        const result = await generatePlan(sweden,strong).catch(()=>null);
        setAi(result?.length===local.length && result.every((s,i)=>s.skill===local[i].skill) ? result : null);
      })}>{pending ? "Planning…" : "Personalise with AI"}</Button>}
    </div>
    {!local.length ? <p>No missing required or preferred technologies found in this selection.</p> : <>
      <p className="text-muted">Ranked by required jobs, then preferred jobs. {enabled ? "AI uses your daily allowance and sends only skill names and counts." : "Local plan · Enable AI in Settings for tailored projects."}</p>
      <p role="status" className="text-primary">{ai===null ? "AI unavailable or results changed. Showing the local plan." : ai ? "AI suggestions · Review before use" : ""}</p>
      <ol className="grid gap-3 md:grid-cols-3">
        {(ai ?? local).map((s,i)=><li className="space-y-2 rounded-xl bg-surface-2 p-4" key={s.skill}>
          <h3 className="font-semibold text-primary">Week {i+1} · {s.skill}</h3>
          <p>{s.practice}</p><p className="text-muted">{s.verify}</p>
        </li>)}
      </ol>
    </>}
  </>;
}
