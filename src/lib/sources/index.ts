import { arbeitnowSource } from "./arbeitnow";
import { jobtechSource } from "./jobtech";
import { remotiveSource } from "./remotive";
import type { SourceAdapter } from "./types";

/** Each source enforces its own minimum fetch interval. */
export const SOURCES: SourceAdapter[] = [jobtechSource, remotiveSource, arbeitnowSource];

export const SOURCE_LABELS: Record<string, string> = Object.fromEntries(SOURCES.map((s) => [s.id, s.name]));
