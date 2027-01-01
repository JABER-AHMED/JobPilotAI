import { publicationDate } from "./publication";
import { z } from "zod";
import { htmlToText } from "@/lib/engine/normalize";
import type { RawJob } from "@/lib/engine/types";
import type { SourceAdapter } from "./types";

const item = z.object({
  publication_date: z.unknown().optional(),
  id: z.union([z.number(), z.string()]),
  url: z.string(),
  title: z.string(),
  company_name: z.string(),
  job_type: z.string().nullish(),
  candidate_required_location: z.string().nullish(),
  description: z.string().nullish(),
});

export function mapRemotiveJob(raw: unknown): RawJob | null {
  const p = item.safeParse(raw);
  if (!p.success) return null;
  const j = p.data;
  return {
    source: "remotive",
    publishedAt: publicationDate(j.publication_date),
    externalId: String(j.id),
    url: j.url,
    company: j.company_name,
    title: j.title,
    location: j.candidate_required_location ?? "Remote",
    employmentType: j.job_type ?? null,
    description: j.description ? htmlToText(j.description) : null,
  };
}

/**
 * Remotive public API (https://remotive.com/api/remote-jobs). Their terms ask clients to poll sparingly,
 * so this adapter declares a 6 hour minimum interval and makes one request per search query.
 */
export const remotiveSource: SourceAdapter = {
  id: "remotive",
  name: "Remotive",
  minIntervalMs: 6 * 60 * 60 * 1000,
  async fetch({ queries }) {
    const out: RawJob[] = [];
    for (const q of queries) {
      const res = await fetch(`https://remotive.com/api/remote-jobs?limit=50&search=${encodeURIComponent(q)}`, {
        headers: { "User-Agent": "JobPilotAI/0.1 (personal job search)", Accept: "application/json" },
        signal: AbortSignal.timeout(15_000),
      });
      if (!res.ok) throw new Error(`Remotive responded ${res.status}`);
      const body = (await res.json()) as { jobs?: unknown[] };
      for (const j of body.jobs ?? []) {
        const m = mapRemotiveJob(j);
        if (m) out.push(m);
      }
    }
    return out;
  },
};
