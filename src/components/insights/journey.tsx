"use client";

import Link from "next/link";
import { useState } from "react";
import { layoutFlow } from "@/lib/journey";
import type { Journey } from "@/server/intelligence";

const panel = "min-w-0 space-y-4 rounded-2xl border border-border bg-surface p-5 text-sm card-shadow";
const control = "rounded-xl border border-border bg-surface px-3 py-2";
const link = "text-primary font-medium hover:underline";

function Diagram({jobs}:{jobs:Journey["jobs"]}) {
  const [key,select] = useState("");
  const {nodes,edges,height} = layoutFlow(jobs);
  const selected = [...nodes.flat(),...edges].find(n=>n.key===key);
  const ids = new Set(selected?.ids);
  const count = (n:number)=>n+(n===1 ? " job" : " jobs");
  function interactive(item:{key:string;label:string;ids:number[]}) {
    const toggle = ()=>select(key===item.key ? "" : item.key);
    return {role:"button",tabIndex:0,"aria-label":item.label+" · "+count(item.ids.length),"aria-pressed":key===item.key,
      onClick:toggle,onKeyDown:(e:React.KeyboardEvent)=>{
        if (e.key==="Enter" || e.key===" ") {e.preventDefault();toggle();}
      }};
  }
  return <>
    <div className="overflow-x-auto">
      <svg viewBox={"0 0 960 "+(height+40)} className="block w-full min-w-[790px]" aria-label="Job flow by source, score, status and recruitment stage">
        {["Source","Match score","Current status","Latest stage"].map((s,i)=>
          <text key={s} x={[14,230,443,805][i]} y={20} className="fill-muted text-sm font-medium">{s}</text>)}
        <g transform="translate(0 34)">
          {edges.map(edge=><path key={edge.key} d={edge.path} fill={edge.color} {...interactive(edge)}
            opacity={key===edge.key ? 0.85 : !selected || edge.ids.some(id=>ids.has(id)) ? 0.32 : 0.06}
            className="cursor-pointer hover:opacity-70 focus-visible:opacity-80">
            <title>{edge.label+" · "+count(edge.ids.length)}</title>
          </path>)}
          {nodes.map((group,i)=>group.map(n=>{
            const last = i===3;
            const x = last ? 22 : -10;
            return <g key={n.key} {...interactive(n)} className="group cursor-pointer" transform={"translate("+n.x+" "+(n.y+n.height/2)+")"}>
              <rect y={-Math.max(2,n.height)/2} height={Math.max(2,n.height)} width={12} rx={2} fill={n.color}/>
              <rect x={last ? 17 : -136} y={-21} width={last ? 158 : 131} height={42} rx={7}
                fill="var(--surface)" fillOpacity={0.9} stroke={key===n.key ? n.color : "transparent"} className="group-hover:stroke-primary"/>
              <text x={x} y={-3} textAnchor={last ? "start" : "end"} className="fill-foreground text-sm font-semibold">{n.label}</text>
              <text x={x} y={14} textAnchor={last ? "start" : "end"} className="fill-muted text-[13px] tabular-nums">{n.ids.length+" · "+Math.round(100*n.ids.length/jobs.length)+"%"}</text>
            </g>;
          }))}
          {!nodes[3].length && <text x={805} y={height/2} className="fill-muted text-sm">No confirmed sends</text>}
        </g>
      </svg>
    </div>
    {selected && <div className="rounded-xl bg-surface-2 p-4">
      <div className="flex items-center justify-between gap-3">
        <h3 aria-live="polite" className="font-semibold">{selected.label} · {ids.size} matching</h3>
        <button onClick={()=>select("")} className={link}>Clear selection</button>
      </div>
      <ul className="mt-2 max-h-64 divide-y divide-border overflow-y-auto">
        {jobs.filter(j=>ids.has(j.id)).map(j=><li className="flex flex-wrap justify-between gap-2 py-2 [overflow-wrap:anywhere]" key={j.id}>
          <Link prefetch={false} className={link} href={"/jobs?job="+j.id}>{j.title} · {j.company}</Link>
          {j.app ? <Link prefetch={false} className={link} href={"/applications?app="+j.app+"#app-"+j.app}>{j.stage ?? "Application"} →</Link> : <span>{j.decision}</span>}
        </li>)}
      </ul>
    </div>}
  </>;
}

function Performance({data}:{data:Journey["performance"]}) {
  const [minutes,setMinutes] = useState("15");
  const saved = Math.round(Math.max(0,Math.min(180,Number(minutes)))*data.assisted.count);
  return <section className={panel}>
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h2 className="text-lg font-semibold">Apply with AI performance</h2>
      <Link href="/applications" className={link}>Review applications →</Link>
    </div>
    <p className="text-muted">All time · {data.drafts} prepared · {data.waiting} awaiting approval · {data.attention} need attention, including {data.uncertain} unverified</p>
    <div className="grid gap-3 md:grid-cols-3">
      {([["Mac worker",data.assisted],["Candidate confirmed",data.manual]] as const).map(([name,row])=>
        <div key={name} className="space-y-2 rounded-xl bg-surface-2 p-4">
          <h3 className="font-medium">{name}</h3>
          <p><strong className="text-2xl tabular-nums">{row.count}</strong> confirmed</p>
          <p className="text-xs text-muted">{row.interviews} {row.interviews===1 ? "interview" : "interviews"} {row.count ? "("+Math.round(100*row.interviews/row.count)+"%)" : ""} · {row.offers} {row.offers===1 ? "offer" : "offers"}</p>
        </div>)}
      <div className="space-y-2 rounded-xl bg-primary/10 p-4">
        <h3 className="font-medium">Estimated time saved</h3>
        <p className="text-2xl font-semibold text-primary">{Math.floor(saved/60)}h {saved%60}m</p>
        <label className="text-xs"><input value={minutes} onChange={e=>setMinutes(e.target.value)} onBlur={()=>setMinutes(String(Math.max(0,Math.min(180,Math.round(Number(minutes))))))} type="number" min={0} max={180} className="w-16 rounded-lg bg-surface p-1.5"/> minutes per worker send</label>
      </div>
    </div>
    <p className="text-xs text-muted">The estimate uses your assumption. Time isn’t tracked. Candidate confirmations exclude automated attempts. {data.other} confirmed with another or unknown method. Drafts may also need review.</p>
  </section>;
}

export function JourneyPanels({report,limit}:{report:Journey;limit:number}) {
  const [run,setRun] = useState("");
  const [filter,setFilter] = useState("");
  const batch = report.runs.find(r=>r.id===run);
  const recent = report.runs.reduce((totals,r)=>({
    discovered:totals.discovered+r.discovered,newJobs:totals.newJobs+r.newJobs,
    duplicates:totals.duplicates+r.duplicates,invalid:totals.invalid+r.invalid,
  }),{discovered:0,newJobs:0,duplicates:0,invalid:0});
  const jobs = report.jobs.filter(j=>(!run || j.run===run) && (filter==="strong" ? (j.score ?? 0)>=80 : filter==="saved" ? j.saved : true));
  return <>
    <section className={panel}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-semibold">From discovery to offer</h2>
        <div className="flex flex-wrap gap-2">
          <select aria-label="Discovery run" className={control} value={run} onChange={e=>setRun(e.target.value)}>
            <option value="">All runs & manual</option>
            {report.runs.map(r=><option key={r.id} value={r.id}>{r.date} · {r.newJobs} new</option>)}
          </select>
          <select aria-label="Journey selection" className={control} value={filter} onChange={e=>setFilter(e.target.value)}>
            <option value="">All jobs</option><option value="strong">Score 80+</option><option value="saved">Saved jobs</option>
          </select>
        </div>
      </div>
      {!batch && report.runs.length>0 && <details className="rounded-xl bg-surface-2 p-3">
        <summary className="cursor-pointer">Recent runs · {recent.discovered} found · {recent.newJobs} new · {recent.duplicates} duplicates · {recent.invalid} invalid</summary>
        <p className="mt-2 text-xs text-muted">Full discovery counts before chart filters. Select a run to see its new listings.</p>
        <ul className="mt-2 divide-y divide-border">{report.runs.map(r=><li key={r.id}>
          <button type="button" className="flex w-full cursor-pointer flex-wrap items-center justify-between gap-2 py-2 text-left" onClick={()=>setRun(r.id)}>
            <span className={link}>{r.date}</span>
            <span className="flex h-2 min-w-20 flex-1 overflow-hidden rounded-full bg-surface">
              <span className="bg-emerald-500" style={{width:100*r.newJobs/Math.max(1,r.discovered)+"%"}}/>
              <span className="bg-violet-400" style={{width:100*r.duplicates/Math.max(1,r.discovered)+"%"}}/>
            </span>
            <span className="text-xs tabular-nums">{r.discovered} found · {r.newJobs} new · {r.duplicates} duplicates · {r.invalid} invalid</span>
          </button>
        </li>)}</ul>
      </details>}
      {batch && <p className="rounded-xl bg-surface-2 p-3">Full run · {batch.discovered} found · {batch.newJobs} new · {batch.duplicates} duplicates · {batch.invalid} invalid　<Link className={link} href={"/jobs?run="+encodeURIComponent(batch.id)}>View run →</Link></p>}
      <p className="text-muted"><strong className="text-foreground">{jobs.length}</strong> unique {jobs.length===1 ? "job" : "jobs"} · {jobs.filter(j=>j.saved).length} saved · {jobs.filter(j=>j.stage).length} confirmed</p>
      {jobs.length ? <Diagram key={run+":"+filter} jobs={jobs}/> : <Link className={link} href="/jobs">No matching jobs here. Open Jobs →</Link>}
      <p className="text-xs text-muted">Select a label or band to see the records. Percentages use the filtered selection from your latest {limit} jobs. Only confirmed applications continue to the latest stage.</p>
    </section>
    <Performance data={report.performance}/>
  </>;
}
