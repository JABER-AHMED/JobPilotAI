"use client";

import { useState, useTransition } from "react";
import { refreshMatchesAction, runDiscoveryAction } from "@/app/actions";
import { Button, Card } from "@/components/ui";
import type { DiscoveryResult } from "@/server/discovery";

export function DiscoveryControls() {
  const [pending, start] = useTransition();
  const [preview, setPreview] = useState(false);
  const [summary, setSummary] = useState("");
  const refresh = (previewOnly: boolean) => start(async () => {
    const r = await refreshMatchesAction(previewOnly);
    setPreview(previewOnly && r.changed > 0);
    setSummary(`${previewOnly ? "Preview" : "Updated"} · ${r.checked} checked · ${r.changed} changes · ${r.promoted} newly qualified · ${r.removed} no longer qualified · ${r.toReview} for review`);
  });
  const [result, setResult] = useState<DiscoveryResult | null>(null);

  return (
    <Card title="Discovery">
      <div className="flex flex-wrap items-center gap-3">
        <Button
          variant="primary"
          disabled={pending}
          onClick={() => start(async () => setResult(await runDiscoveryAction()))}
        >
          {pending ? "Running…" : "Run discovery now"}
        </Button>
        <Button disabled={pending} onClick={() => refresh(true)}>Preview score changes</Button>
        {preview && <Button disabled={pending} onClick={() => refresh(false)}>Apply changes</Button>}
        <p className="text-xs text-muted">Rescoring leaves applications and reviews untouched.</p>
      </div>
      {summary && <p role="status" className="mt-3 text-sm">{summary}</p>}
      {result && (
        <div role="status" className="mt-3 text-sm">
          <p className={result.ok ? "text-success" : "text-danger"}>{result.message}</p>
          {result.stats && (
            <p className="mt-1 text-muted">
              Skipped {result.stats.skipped} · Ready to apply within limits {result.stats.readyToApply}
              {result.stats.averageScore !== null && ` · Average score ${result.stats.averageScore}`}
            </p>
          )}
          {result.errors.map((e) => (
            <p key={e} className="mt-1 text-warning">
              ⚠ {e}
            </p>
          ))}
        </div>
      )}
    </Card>
  );
}
