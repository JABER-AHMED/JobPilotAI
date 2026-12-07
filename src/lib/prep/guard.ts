import type { ApplicationProfile } from "@/lib/schemas";

/**
 * Deterministic guard for AI-generated text. The AI proposes; this decides.
 * Returns a problem description, or null when the text is acceptable.
 */
export function checkGenerated(text: string, profile: ApplicationProfile, max = 3000): string | null {
  const t = text.trim();
  if (!t) return "Empty text";
  if (t.length > max) return "Text too long";
  if (/[[\]{}<>]/.test(t)) return "Contains placeholder or markup";

  const known = [profile.email, profile.linkedin, profile.github, profile.portfolio].filter(Boolean).map((s) => s.toLowerCase());
  for (const m of t.matchAll(/https?:\/\/\S+|[\w.+-]+@[\w-]+\.[\w.]+/gi)) {
    const u = m[0].replace(/[.,;)]+$/, "").toLowerCase();
    if (!known.some((k) => k === u || k.startsWith(u) || u.startsWith(k))) return `Contains unknown link or address: ${u}`;
  }

  const have = profile.yearsExperience === "" ? null : Number(profile.yearsExperience);
  for (const m of t.matchAll(/(\d{1,2})\+?\s*(?:years?|yrs?)/gi)) {
    if (have === null || Number(m[1]) > have) return "Claims more experience than configured";
  }
  return null;
}
