import { canonical, negated, postingLines, requirementGaps, requirementLines, technologies } from "./requirements";
import { isSwedenJob } from "./region";
import type { ApplicationProfile } from "@/lib/schemas";
import { normalizeText, splitList } from "./normalize";
import type { Preferences, RawJob, ScoreComponent, ScoreResult } from "./types";

type JobLike = Pick<RawJob, "title" | "location" | "employmentType" | "description">;
type ProfileLike = Pick<ApplicationProfile, "skills" | "yearsExperience"> & { languages?: string };

const SYNONYMS: [RegExp, string][] = [
  [/\b(?:system|mjukvaru|programvaru)utvecklare\b/g, "software developer"],
  [/\b(full ?stack|front ?end|back ?end) ?utvecklare\b/g, "$1 developer"],
  [/\butvecklare\b/g, "developer"],
  [/\bfull ?stack\b/g, "fullstack"],
  [/\bfront ?end\b/g, "frontend"],
  [/\bback ?end\b/g, "backend"],
  [/\b(engineer|engineers|programmer|developers)\b/g, "developer"],
  [/\bsr\b/g, "senior"],
  [/\bjr\b/g, "junior"],
];
const STOP = new Set(["a", "an", "and", "of", "the", "for", "in", "at", "to", "remote", "m", "f", "d", "w", "x"]);
const JUNIOR = new Set(["junior", "intern", "internship", "trainee", "graduate", "entry"]);
const LEVELS = new Set([...JUNIOR, "senior", "lead", "staff", "principal", "associate"]);

function canon(s: string): string[] {
  let t = normalizeText(s);
  for (const [re, rep] of SYNONYMS) t = t.replace(re, rep);
  return t.split(" ").filter(Boolean);
}
const core = (tokens: string[]) => tokens.filter((t) => !STOP.has(t) && !LEVELS.has(t));

export function roleMatch(title: string, roles: string[]): { ratio: number; best: string | null } {
  const tt = canon(title);
  const titleCore = new Set(core(tt));
  const titleJunior = tt.some((t) => JUNIOR.has(t));
  let best = { ratio: 0, role: null as string | null };
  for (const role of roles) {
    const rt = canon(role);
    const rc = core(rt);
    if (rc.length === 0) continue;
    let ratio = rc.filter((t) => titleCore.has(t)).length / rc.length;
    if (titleJunior && !rt.some((t) => JUNIOR.has(t))) ratio = 0;
    if (ratio > best.ratio) best = { ratio, role };
  }
  return { ratio: best.ratio, best: best.role };
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export function matchSkills(text: string, skills: string[]): string[] {
  const hay = text.toLowerCase();
  const tools = new Set(technologies(text).map(canonical));
  const seen = new Set<string>();
  return skills.filter(s => {
    const key = canonical(s);
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return tools.has(key) || new RegExp(`(?<![a-z0-9+#])${escapeRe(s.toLowerCase())}(?![a-z0-9+#])`).test(hay);
  });
}

export function canonEmployment(s: string | null | undefined): string | null {
  if (!s) return null;
  const t = s.toLowerCase();
  if (/intern/.test(t)) return "internship";
  if (/part[\s_-]?time/.test(t)) return "part-time";
  if (/full[\s_-]?time|permanent/.test(t)) return "full-time";
  if (/contract|freelance|consult/.test(t)) return "contract";
  return null;
}

export function isRemote(job: Pick<RawJob, "title" | "location">): boolean {
  return /remote|worldwide|anywhere/i.test(`${job.location ?? ""} ${job.title}`);
}

function locationFit(job: JobLike, allowed: string[]): { fit: number; ok: boolean; note: string } {
  if (allowed.length === 0) return { fit: 1, ok: true, note: "No location restriction configured" };
  const loc = (job.location ?? "").toLowerCase();
  const remote = isRemote(job);
  if (!loc && !remote) return { fit: 0.5, ok: true, note: "Job location unknown" };
  for (const a of allowed) {
    const al = a.toLowerCase();
    if (["sweden", "sverige"].includes(al) && isSwedenJob({ source: "", location: loc }))
      return { fit: 1, ok: true, note: "Swedish workplace" };
    if (/remote/.test(al)) {
      if (!remote) continue;
      const rest = al.replace(/remote|[()\-,]/g, " ").trim();
      const regionOk =
        !rest ||
        !loc ||
        /worldwide|anywhere/.test(loc) ||
        loc.includes(rest) ||
        (rest === "eu" && /europe|\beu\b|emea/.test(loc));
      if (regionOk) return { fit: 1, ok: true, note: `Matches "${a}"` };
    } else if (loc.includes(al)) {
      return { fit: 1, ok: true, note: `Matches "${a}"` };
    }
  }
  return { fit: 0, ok: false, note: `Location "${job.location ?? "remote"}" is not in your allowed locations` };
}

export function requiredYears(description: string): number | null {
  const re = /(\d{1,2})\s*(?:\+|[-–]\s*\d{1,2})?\s*(?:years?|yrs?|års?)\b[^\n]{0,55}?\b(?:experience|erfarenhet)/gi;
  let max: number | null = null;
  for (const { text } of requirementLines(description)) for (const m of text.matchAll(re)) {
    const n = Number(m[1]);
    if (n <= 25) max = Math.max(max ?? 0, n);
  }
  return max;
}

const MAX_EXTRA_YEARS = 2;

export function scoreJob(job: JobLike, profile: ProfileLike, prefs: Preferences): ScoreResult {
  const positive = postingLines(job.description ?? "").filter(line => !negated.test(line.text));
  const text = [job.title, ...positive.map(line => line.text)].join("\n");
  const components: ScoreComponent[] = [];

  // Role (30)
  const role = roleMatch(job.title, prefs.targetRoles);
  const roleOk = role.ratio >= 0.75;
  components.push({
    key: "role",
    label: "Role match",
    max: 30,
    points: Math.round(role.ratio * 30),
    note: role.best ? `Closest target role: "${role.best}"` : prefs.targetRoles.length ? "No target role matched" : "No target roles configured",
  });

  // Skills (35)
  const skills = [...new Map(splitList(profile.skills).map(s => [canonical(s),s.toLowerCase()])).values()];
  const gaps = requirementGaps(job.description ?? "", skills, profile.languages ?? "");
  const matched = matchSkills(text, skills);
  const denom = Math.min(Math.max(skills.length, 1), 6);
  const skillRatio = skills.length ? Math.min(1, matched.length / denom) : 0;
  const skillsOk = skills.length > 0 && matched.length >= Math.min(2, skills.length);
  components.push({
    key: "skills",
    label: "Skills",
    max: 35,
    points: Math.round(skillRatio * (gaps.length ? 18 : 35)),
    note: [skills.length ? `Matched ${matched.length}/${skills.length} · ${matched.join(", ") || "none"}` : "No skills configured", ...gaps].join(" · "),
  });

  // Location (15)
  const loc = locationFit(job, prefs.allowedLocations);
  components.push({ key: "location", label: "Location", max: 15, points: Math.round(loc.fit * 15), note: loc.note });

  // Experience (12)
  const req = requiredYears(job.description ?? "");
  const years = profile.yearsExperience === "" ? null : Number(profile.yearsExperience);
  let experience: ScoreResult["signals"]["experience"] = "ok";
  let expNote = "No experience requirement stated";
  if (req !== null) {
    if (years === null) {
      experience = "unknown";
      expNote = `Requires ${req}+ years; your years of experience are not configured`;
    } else if (req > years + MAX_EXTRA_YEARS) {
      experience = "too_high";
      expNote = `Requires ${req}+ years; you have ${years}`;
    } else if (req > years) {
      experience = "unknown";
      expNote = `Check experience · posting requests ${req}+ years, profile lists ${years}`;
    } else expNote = `Requires ${req}+ years; you have ${years}`;
  }
  components.push({
    key: "experience",
    label: "Experience",
    max: 12,
    points: experience === "ok" ? 12 : experience === "unknown" ? 6 : 0,
    note: expNote,
  });

  // Employment type (8)
  const jobType = canonEmployment(job.employmentType);
  const allowedTypes = prefs.allowedEmploymentTypes.map((t) => canonEmployment(t) ?? t.toLowerCase());
  let empFit = 1;
  let employmentOk = true;
  let empNote = "No employment type restriction configured";
  if (allowedTypes.length) {
    if (!jobType) {
      empFit = 0.5;
      empNote = "Employment type unknown";
    } else if (allowedTypes.includes(jobType)) empNote = `${jobType} is allowed`;
    else {
      empFit = 0;
      employmentOk = false;
      empNote = `${jobType} is not in your allowed employment types`;
    }
  }
  components.push({ key: "employment", label: "Employment type", max: 8, points: Math.round(empFit * 8), note: empNote });

  return {
    score: components.reduce((n, c) => n + c.points, 0),
    components,
    signals: {
      roleOk,
      locationOk: loc.ok,
      employmentOk,
      skillsOk,
      skillsMatched: matched,
      requirementGaps: gaps,
      requiredYears: req,
      experience,
    },
  };
}
