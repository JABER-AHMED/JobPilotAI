"use client";

import { useState } from "react";
import type { timing } from "@/lib/market";

type Days = ReturnType<typeof timing>;
export function Times({published,discovered}:{published:Days;discovered:Days}) {
  const coverage = published.reduce((n,d)=>n+d.total,0);
  const [posting,setPosting] = useState(coverage>0);
  const [cell,setCell] = useState<[number,number]>();
  const days = posting ? published : discovered;
  const peak = Math.max(...days.map(d=>d.total));
  const hourly = Math.max(...days.flatMap(d=>d.hours),1);
  const peakDays = days.filter(d=>d.total===peak).map(d=>d.day);
  return <>
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="text-lg font-semibold">When jobs appear</h2>
      <div className="flex rounded-xl bg-surface-2 p-1">
        {["Published","Discovered"].map((label,i)=><button type="button" key={label} aria-pressed={posting===(i===0)}
          onClick={()=>{setPosting(i===0);setCell(undefined);}}
          className="cursor-pointer rounded-lg px-3 py-1.5 aria-pressed:bg-surface aria-pressed:text-primary aria-pressed:shadow-sm">{label}</button>)}
      </div>
    </div>
    <p className="text-muted">Stockholm time · {coverage} of {discovered.reduce((n,d)=>n+d.total,0)} have publication timestamps.
      {!posting && " Discovery reflects your search schedule."}</p>
    {!peak ? <p>No publication timestamps available. New listings from supported sources can supply them.</p> :
    <div className="grid gap-6 xl:grid-cols-[2fr_3fr]">
      <div>
        <p className="font-medium">Most {posting ? "published" : "discovered"} · {peakDays.join(", ")} ({peak})</p>
        <div className="mt-3 flex gap-2">
          {days.map(d=><div key={d.day} className="flex min-w-0 flex-1 flex-col items-center gap-1 text-xs">
            <div className="flex h-40 w-full flex-col justify-end text-center">
              <span className="mb-1 tabular-nums">{d.total}</span>
              <div className="flex flex-col overflow-hidden rounded-t-md bg-sky-500" style={{height:(130*d.total/peak)+"px"}}
                title={d.strong+" strong of "+d.total}>
                <span className="bg-emerald-500" style={{height:130*d.strong/peak+"px"}}/>
                <span className="sr-only">{d.strong} strong</span>
              </div>
            </div>{d.day}
          </div>)}
        </div>
        <p className="mt-3 text-xs"><span className="text-emerald-500">●</span> Score 80+　<span className="text-sky-500">●</span> Other jobs</p>
      </div>
      <div className="min-w-0">
        <p className="mb-2 font-medium" aria-live="polite">{cell ? days[cell[0]].day+" · "+cell[1]+":00–"+cell[1]+":59 · "+days[cell[0]].hours[cell[1]]+" jobs" : "Jobs by hour · darker means more jobs"}</p>
        <div className="overflow-x-auto pb-2">
          <div className="grid min-w-[450px] grid-cols-[2rem_repeat(24,1fr)] items-center gap-0.5 text-xs">
            <span/>{days[0].hours.map((_,h)=><span key={h}>{h%3===0 ? h : ""}</span>)}
            {days.map((d,i)=><div className="contents" key={d.day}>
              <span>{d.day}</span>{d.hours.map((count,h)=><button key={h} type="button" disabled={!count}
                aria-label={d.day+" "+h+":00 · "+count+" jobs"} onFocus={()=>setCell([i,h])} onClick={()=>setCell([i,h])}
                onMouseEnter={()=>setCell([i,h])} className="h-6 rounded-sm bg-surface-2 enabled:cursor-pointer focus-visible:outline"
                style={count ? {backgroundColor:"color-mix(in srgb, var(--primary) "+(20+80*count/hourly)+"%, var(--surface))"} : undefined}/>)}
            </div>)}
          </div>
        </div>
      </div>
    </div>}
  </>;
}
