"use client";

import { useState, useTransition } from "react";
import { rewriteAction } from "@/app/intelligence";
import type { CvData } from "@/lib/cv/schema";
import { Button } from "@/components/ui";

export function RewritePanel({ id, jobId, ai, data, edit, dirty }: {
  id: number; jobId: number; ai?: boolean; data: CvData; dirty: boolean; edit: (fn: (d: CvData) => void) => void;
}) {
  const [result, setResult] = useState<Awaited<ReturnType<typeof rewriteAction>>>();
  const [pending, start] = useTransition();
  function run(useAI: boolean) {
    start(async () => {
      try { setResult(await rewriteAction(jobId, id, useAI)); }
      catch { setResult(null); }
    });
  }
  return <section className="space-y-3 rounded-2xl border border-border bg-surface p-5 text-sm">
    <h2 className="font-semibold">Refine experience bullets</h2>
    <p>Review each suggestion for accuracy before saving. Local edits shorten phrases in bullets that share a technology with the posting.</p>
    {ai && <p>AI edits send the job description and saved experience bullets to the configured provider.</p>}
    <div className="flex flex-wrap gap-2">
      <Button disabled={pending || dirty} onClick={() => run(false)}>Suggest edits</Button>
      {ai && <Button disabled={pending || dirty} onClick={() => run(true)}>Suggest with AI</Button>}
    </div>
    <div role="status">{pending ? "Checking your saved CV…" : dirty ? "Save changes to generate fresh suggestions." :
      result === null ? "Unable to load the CV or job." : result &&
      <>{result.mode === "fallback" && "No verifiable AI edits. Showing local results. "}
        {!result.edits.length && "No edits found. Check your experience bullets and job description."}</>}</div>
    {result?.edits.map(({ role, index, original, suggestion, requirement }) => {
      const current = data.experience[role]?.bullets[index];
      const accepted = current === suggestion;
      return <article key={role + ":" + index} className="space-y-3 border-t border-border pt-3 break-words">
        <p>Job requirement · “{requirement}”</p>
        <div className="grid gap-3 md:grid-cols-2">
          <div className="min-w-0 rounded-xl bg-background p-3"><strong>Original · Role {role + 1}</strong><p>{original}</p></div>
          <div className="min-w-0 rounded-xl bg-primary/5 p-3"><strong>Suggestion</strong><p>{suggestion}</p></div>
        </div>
        {current === original || accepted ? <Button onClick={() => edit(d => {
          if (d.experience[role]?.bullets[index] === current) d.experience[role].bullets[index] = accepted ? original : suggestion;
        })}>{accepted ? "Undo edit" : "Use suggestion"}</Button> : <p>Bullet changed. Regenerate to compare.</p>}
      </article>;
    })}
  </section>;
}
