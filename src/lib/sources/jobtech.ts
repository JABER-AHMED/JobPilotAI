import { publicationDate } from "./publication";
import { z } from "zod";
import type { RawJob } from "@/lib/engine/types";
import type { SourceAdapter } from "./types";

const label = z.object({ label: z.string().nullish() }).nullish();
const hit = z.object({
  publication_date: z.unknown().optional(),
  id: z.union([z.string(), z.number()]),
  headline: z.string(),
  webpage_url: z.string().nullish(),
  employer: z.object({ name: z.string().nullish() }).nullish(),
  workplace_address: z
    .object({ municipality: z.string().nullish(), region: z.string().nullish(), country: z.string().nullish() })
    .nullish(),
  employment_type: label,
  working_hours_type: label,
  application_details: z.object({ url: z.string().nullish() }).nullish(),
  description: z.object({ text: z.string().nullish() }).nullish(),
  remote_work: z.boolean().nullish(),
});

const COUNTRY: Record<string, string> = { sverige: "Sweden", norge: "Norway", danmark: "Denmark", finland: "Finland" };

/** Arbetsförmedlingen's labels are Swedish; map them to the terms the scoring engine understands. */
export function canonSwedishEmployment(hours?: string | null, type?: string | null): string | null {
  const h = (hours ?? "").toLowerCase();
  if (h.includes("heltid")) return "full_time";
  if (h.includes("deltid")) return "part_time";
  const t = (type ?? "").toLowerCase();
  if (t.includes("vanlig")) return "permanent";
  if (/tidsbegr|behov|sommar|vikariat/.test(t)) return "contract";
  return null;
}

export function mapJobTechHit(raw: unknown): RawJob | null {
  const p = hit.safeParse(raw);
  if (!p.success) return null;
  const j = p.data;
  const a = j.workplace_address;
  const country = a?.country ? (COUNTRY[a.country.toLowerCase()] ?? a.country) : null;
  const location = [a?.municipality, a?.region, country, j.remote_work ? "Remote" : null].filter(Boolean).join(", ") || null;
  // Prefer the employer's own application page (that is where the form is); fall back to the Platsbanken ad.
  const apply = j.application_details?.url;
  const url = apply && /^https:\/\//i.test(apply) ? apply : j.webpage_url;
  if (!url || !j.employer?.name) return null;
  return {
    source: "jobtech",
    publishedAt: publicationDate(j.publication_date, true),
    externalId: String(j.id),
    url,
    company: j.employer.name,
    title: j.headline,
    location,
    employmentType: canonSwedishEmployment(j.working_hours_type?.label, j.employment_type?.label),
    description: j.description?.text ?? null,
  };
}

/**
 * Arbetsförmedlingen "JobSearch" open API (Platsbanken, Sweden's national job board). Free, no key, open data.
 * https://jobsearch.api.jobtechdev.se
 */
export const jobtechSource: SourceAdapter = {
  id: "jobtech",
  name: "Platsbanken (Arbetsförmedlingen)",
  minIntervalMs: 60 * 60 * 1000,
  async fetch({ queries }) {
    const out: RawJob[] = [];
    for (const q of queries) {
      const res = await fetch(`https://jobsearch.api.jobtechdev.se/search?limit=50&q=${encodeURIComponent(q)}`, {
        headers: { "User-Agent": "JobPilotAI/0.1 (personal job search)", Accept: "application/json" },
        signal: AbortSignal.timeout(15_000),
      });
      if (!res.ok) throw new Error(`JobTech responded ${res.status}`);
      const body = (await res.json()) as { hits?: unknown[] };
      for (const h of body.hits ?? []) {
        const m = mapJobTechHit(h);
        if (m) out.push(m);
      }
    }
    return out;
  },
};
