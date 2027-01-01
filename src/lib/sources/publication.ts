import { z } from "zod";

const timestamp = z.iso.datetime({ offset: true });
const local = z.iso.datetime({ local: true });

// Ignore malformed optional metadata without losing a valid listing. A timezone-less
// Platsbanken date is interpreted in Stockholm by Postgres, independent of host TZ.
export function publicationDate(value: unknown, swedish = false) {
  if (typeof value !== "string") return null;
  if (timestamp.safeParse(value).success && Number.isFinite(Date.parse(value))) return new Date(value).toISOString();
  if (swedish && local.safeParse(value).success) return value;
  return null;
}
