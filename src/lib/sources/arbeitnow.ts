import { z } from "zod";
import { htmlToText } from "@/lib/engine/normalize";
import type { RawJob } from "@/lib/engine/types";
import type { SourceAdapter } from "./types";

const item = z.object({
  slug: z.string(),
  company_name: z.string(),
  title: z.string(),
  description: z.string().nullish(),
  remote: z.boolean().nullish(),
  url: z.string(),
  location: z.string().nullish(),
  job_types: z.array(z.string()).nullish(),
});

/** The API returns HTML that is itself entity-escaped, so decode before stripping tags. */
const decode = (s: string) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&amp;/g, "&");

export function mapArbeitnowJob(raw: unknown): RawJob | null {
  const p = item.safeParse(raw);
  if (!p.success) return null;
  const j = p.data;
  return {
    source: "arbeitnow",
    externalId: j.slug,
    url: j.url,
    company: j.company_name,
    title: j.title,
    location: [j.location, j.remote ? "Remote" : null].filter(Boolean).join(", ") || null,
    employmentType: j.job_types?.[0] ?? null,
    description: j.description ? htmlToText(decode(j.description)) : null,
  };
}

/** Arbeitnow public job board API (Europe-focused, free, no key). The API has no search, so the pipeline scores everything. */
export const arbeitnowSource: SourceAdapter = {
  id: "arbeitnow",
  name: "Arbeitnow",
  minIntervalMs: 6 * 60 * 60 * 1000,
  async fetch() {
    const res = await fetch("https://www.arbeitnow.com/api/job-board-api", {
      headers: { "User-Agent": "JobPilotAI/0.1 (personal job search)", Accept: "application/json" },
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) throw new Error(`Arbeitnow responded ${res.status}`);
    const body = (await res.json()) as { data?: unknown[] };
    return (body.data ?? []).flatMap((j) => mapArbeitnowJob(j) ?? []);
  },
};
