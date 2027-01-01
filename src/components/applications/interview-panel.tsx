"use client";

import { useState, useTransition } from "react";
import { interviewAction } from "@/app/intelligence";
import { Button } from "@/components/ui";

export function InterviewPanel({id,ai}:{id:number;ai:boolean}) {
  const [pending,start] = useTransition();
  const [index,setIndex] = useState(0);
  const [notes,setNotes] = useState<Record<number,string>>({});
  const [result,setResult] = useState<Awaited<ReturnType<typeof interviewAction>>>();
  function run(useAI:boolean) {
    start(async () => {
      setIndex(0);
      setNotes({});
      try { setResult(await interviewAction(id,useAI)); }
      catch { setResult(null); }
    });
  }
  return <details className="mt-4 rounded-xl border border-border p-4 text-sm">
    <summary className="cursor-pointer font-semibold text-primary">Interview practice</summary>
    <p className="mt-3">Practice with the job description and the CV saved with this application. For external applications, check that you submitted the same version.</p>
    {ai && <p className="mt-2 text-muted">AI practice sends job and CV excerpts to your configured provider. Excerpts may contain personal details.</p>}
    <div className="my-3 flex flex-wrap gap-2">
      <Button disabled={pending} onClick={() => run(false)}>Practice locally</Button>
      {ai && <Button disabled={pending} onClick={() => run(true)}>Prepare with AI</Button>}
    </div>
    <div aria-live="polite">
      {pending ? "Preparing questions…" : result === null ? "Unable to prepare questions. A saved CV text snapshot and job description are required." : result && <>
        {result.mode === "fallback" && <p>AI unavailable or unverifiable. Showing local questions.</p>}
        <p>Question {index+1} of {result.cards.length} · {Object.values(notes).filter(note=>note.trim()).length} with notes</p>
        {result.cards.map((c,i) => i !== index ? null : <article key={c.question+i} className="mt-3 space-y-2 border-t border-border pt-3 break-words">
          <h3 className="font-semibold">{i+1}. {c.question}</h3>
          <p>Posting · {c.requirement}</p>
          <p className="text-muted">{c.evidence ? "CV · " + c.evidence : "No direct example selected. Be candid about your experience."}</p>
          <label className="block font-medium">Practice notes
            <textarea className="mt-1 block w-full rounded-lg border border-border bg-background p-3 font-normal"
              rows={4} maxLength={4000} placeholder="What happened, what did you do, and how did you measure the result?"
              value={notes[i] ?? ""} onChange={event => setNotes({...notes,[i]:event.target.value})} />
          </label>
          <p className="text-xs text-muted">Notes stay in this tab until you leave the page or start a new session.</p>
          <details><summary className="cursor-pointer font-medium text-primary">Follow-up question</summary><p>{c.followUp}</p></details>
          <div className="flex flex-wrap gap-2">
            <Button disabled={!index} onClick={()=>setIndex(index-1)}>Previous question</Button>
            <Button disabled={index+1 === result.cards.length} onClick={()=>setIndex(index+1)}>Next question</Button>
          </div>
        </article>)}
      </>}
    </div>
  </details>;
}
