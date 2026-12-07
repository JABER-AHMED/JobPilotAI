import type { RawJob } from "@/lib/engine/types";

export type SourceAdapter = {
  id: string;
  name: string;
  /** Minimum time between fetches; the pipeline enforces it so rate limits are never circumvented. */
  minIntervalMs: number;
  fetch(ctx: { queries: string[] }): Promise<RawJob[]>;
};
