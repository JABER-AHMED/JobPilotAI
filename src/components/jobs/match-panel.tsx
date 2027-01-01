"use client";

import { useState, useTransition } from "react";
import { analyzeJobAction } from "@/app/intelligence";
import type { Analysis } from "@/lib/engine/analysis";
import { Badge, Button } from "@/components/ui";

const labels = { supported: "Evidence found", related: "Transferable", missing: "No evidence", check: "Verify" };
const tones = { supported: "success", related: "primary", missing: "warning", check: "neutral" } as const;

export function MatchPanel({ jobId, docs, ai }: { jobId: number; docs: { id: number; name: string }[]; ai: boolean }) {
  const [pending, start] = useTransition();
  const [result, setResult] = useState<Analysis | null>();
  const [doc, setDoc] = useState(0);
  function run(useAI: boolean) {
    start(async () => {
      try { setResult(await analyzeJobAction(jobId, doc, useAI)); }
      catch { setResult(null); }
    });
  }
  return <details className="mt-4 rounded-xl border border-border p-4 text-sm">
    <summary className="cursor-pointer font-semibold text-primary">Compare requirements</summary>
    <p className="mt-2 text-xs text-muted">Check your evidence against the posting. This comparison never changes your application status or score.</p>
    <div className="my-3 flex flex-wrap gap-2">
      <select aria-label="Comparison evidence" disabled={pending} className="max-w-full rounded-xl border border-border bg-surface px-2 py-2" value={doc}
        onChange={e => { setDoc(Number(e.target.value)); setResult(undefined); }}>
        <option value="0">Profile only</option>
        {docs.map(d => <option key={d.id} value={d.id}>Profile + {d.name}</option>)}
      </select>
      <Button disabled={pending} onClick={() => run(false)}>Compare locally</Button>
      {ai && <Button disabled={pending} variant="primary" onClick={() => run(true)}>Compare with AI</Button>}
    </div>
    {ai && <p className="text-xs text-muted">AI comparison sends the posting and selected professional evidence to the configured AI provider.</p>}
    <div aria-live="polite">
      {pending ? "Checking requirements…" : result === null ? "Could not load the job or CV. Refresh and retry." : result && <>
        <p className="my-3 font-medium">{result.mode === "ai" ? "AI assessment with local checks" : result.mode === "fallback" ? "AI unavailable or unverifiable. Showing local matches." : "Local evidence check"} · {result.rows.length} items</p>
        {!result.rows.length && <p>No clear requirements identified. Check the original description.</p>}
        {result.truncated && <p>Partial analysis. Check the full posting before applying.</p>}
        <ul className="divide-y divide-border">{result.rows.map((r,i) => <li key={i} className="grid gap-2 py-3 break-words md:grid-cols-2 md:gap-5">
          <div className="min-w-0"><span className="text-xs font-semibold uppercase text-muted">{r.priority}</span>
            <p className="mt-1 font-semibold">{r.requirement}</p>
            {r.quote !== r.requirement && <p className="mt-1 text-xs text-muted">“{r.quote}”</p>}
          </div>
          <div className="min-w-0"><Badge tone={tones[r.status]}>{labels[r.status]}</Badge>
            {r.evidence && <p className="mt-1">{r.evidence.source} · {r.evidence.text}</p>}
            <p className="mt-1 text-xs text-muted">{r.note}</p>
          </div>
        </li>)}</ul>
      </>}
    </div>
  </details>;
}
