import type { RawJob } from "./types";

/** Cities, and the Swedish word for county ("län"), that identify a Swedish workplace. Unicode-aware boundaries (JS \b is ASCII-only). */
const PLACES =
  "sweden|sverige|län|stockholm|göteborg|gothenburg|goteborg|malmö|malmo|uppsala|linköping|linkoping|västerås|vasteras|örebro|orebro|helsingborg|jönköping|jonkoping|norrköping|norrkoping|lund|umeå|umea|gävle|gavle|borås|boras|södertälje|sodertalje|eskilstuna|karlstad|täby|taby|sundsvall|solna|kista|lidingö|nacka|halmstad|växjö|vaxjo|luleå|lulea|kalmar|östersund|ostersund|visby|kiruna";
const SWEDEN = new RegExp(`(?<![\\p{L}])(?:${PLACES})(?![\\p{L}])`, "iu");

/**
 * True when the job is located in Sweden (the home market, ranked first everywhere).
 * Platsbanken is Sweden's national board, so a Platsbanken job with no location at all is treated as Swedish.
 */
export function isSwedenJob(job: Pick<RawJob, "source" | "location">): boolean {
  const loc = job.location ?? "";
  if (!loc.trim()) return job.source === "jobtech";
  return SWEDEN.test(loc);
}

/** Sweden first, then best score, then newest. For `Array.prototype.sort`. */
export function byHomeMarket<T extends { domestic: boolean; score: number | null; id: number }>(a: T, b: T): number {
  return Number(b.domestic) - Number(a.domestic) || (b.score ?? -1) - (a.score ?? -1) || b.id - a.id;
}
