"use client";

import { useState, useTransition } from "react";
import { runDiscoveryAction } from "@/app/actions";
import { Button, Card } from "@/components/ui";
import type { DiscoveryResult } from "@/server/discovery";

export function DiscoveryControls() {
  const [pending, start] = useTransition();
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
        <p className="text-sm text-muted">Searches enabled sources for your target roles, deduplicates, scores and evaluates every new job.</p>
      </div>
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
