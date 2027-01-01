import { z } from "zod";
import { htmlToText, isHttpUrl } from "@/lib/engine/normalize";
import { roleMatch } from "@/lib/engine/scoring";
import type { RawJob } from "@/lib/engine/types";
import type { SourceAdapter } from "./types";

export const boardSchema = z.object({
  company: z.string().trim().min(1).max(100),
  platform: z.enum(["greenhouse", "lever", "lever-eu"]),
  slug: z.string().trim().regex(/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,79}$/),
});
export type Board = z.infer<typeof boardSchema>;
const greenhouse = z.object({
  id: z.number(), title: z.string(), absolute_url: z.string(), content: z.string().nullish(),
  location: z.object({name: z.string().nullish()}).nullish(),
});
const lever = z.object({
  id: z.string(), text: z.string(), hostedUrl: z.string(), descriptionPlain: z.string().nullish(),
  categories: z.object({location: z.string().nullish(), commitment: z.string().nullish()}).nullish(),
  lists: z.array(z.object({text: z.string(), content: z.string()})).nullish(), additionalPlain: z.string().nullish(),
});

export function boardId(b: Board) {
  return b.platform + ":" + b.slug;
}

export function boardSource(input: Board, request = fetch): SourceAdapter {
  const b = boardSchema.parse(input);
  const gh = b.platform === "greenhouse";
  const host = b.platform === "lever-eu" ? "api.eu.lever.co" : "api.lever.co";
  const url = gh ? `https://boards-api.greenhouse.io/v1/boards/${b.slug}/jobs?content=true`
    : `https://${host}/v0/postings/${b.slug}?mode=json`;
  return {
    id: boardId(b), name: b.company + " · " + b.platform, minIntervalMs: 3600000,
    async fetch({queries}) {
      const res = await request(url, { signal: AbortSignal.timeout(12000), redirect: "error", cache: "no-store" });
      if (!res.ok) throw new Error("Board unavailable (" + res.status + ")");
      const body = await res.json();
      const items = z.array(z.unknown()).parse(gh ? body?.jobs : body);
      const jobs: RawJob[] = [];
      for (const raw of items) {
        const base = {company: b.company, source: gh ? "greenhouse" : "lever"};
        if (gh) {
          const j = greenhouse.safeParse(raw).data;
          if (!j || !isHttpUrl(j.absolute_url)) continue;
          jobs.push({...base, externalId: boardId(b) + ":" + j.id, title: j.title, url: j.absolute_url,
            location: j.location?.name, description: htmlToText(htmlToText(j.content ?? ""))});
        } else {
          const j = lever.safeParse(raw).data;
          if (!j || !isHttpUrl(j.hostedUrl)) continue;
          jobs.push({...base, externalId: boardId(b) + ":" + j.id, title: j.text, url: j.hostedUrl,
            location: j.categories?.location, employmentType: j.categories?.commitment,
            description: [j.descriptionPlain, ...(j.lists ?? []).map(l => l.text + ":\n" + htmlToText(l.content)), j.additionalPlain].filter(Boolean).join("\n")});
        }
      }
      return jobs.filter(j => !queries.length || roleMatch(j.title, queries).ratio > 0);
    },
  };
}
