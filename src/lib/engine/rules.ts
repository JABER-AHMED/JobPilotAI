import type { ApplicationProfile, AutomationSettings } from "@/lib/schemas";
import { dedupeKey, normalizeCompany, splitList } from "./normalize";
import type { ScoreResult } from "./types";

export type ReviewFlag = { title: string; reason: string };

export type Evaluation = {
  outcome: "qualified" | "skipped" | "review";
  /** Human-readable explanation (skip reasons, or review reasons, or pass notes). */
  reasons: string[];
  reviewFlags: ReviewFlag[];
};

type EvalJob = { title: string; description?: string | null };

// ---------- safety scans ----------

const PAYMENT: RegExp[] = [
  /\b(registration|application|processing|training|background[- ]check|equipment|starter[- ]kit|admin(istration)?) fee\b/i,
  /\b(pay|send|transfer|deposit)\s+(us\s+)?(a\s+|an\s+|the\s+)?(fee|deposit|\$\s?\d+|€\s?\d+)/i,
];

const SUSPICIOUS: RegExp[] = [
  /\bwire transfer\b|\bwestern union\b|\bmoneygram\b/i,
  /\bgift cards?\b/i,
  /\b(bitcoin|crypto(currency)?)\s+(payment|payout|wallet)/i,
  /\b(whatsapp|telegram|signal)\b[^.\n]{0,40}\b(apply|contact|interview|message|text)/i,
  /\binterview[^.\n]{0,40}\b(whatsapp|telegram|signal)\b/i,
  /\b(send|provide|submit)\b[^.\n]{0,30}\b(passport|bank (account|details)|social security|ssn|credit card)/i,
  /\bguaranteed (income|earnings|salary)\b/i,
];

// ---------- information the system may not know ----------

const CERT_REQUIRED = [/\b(must|required|requires?|need|mandatory)\b[^.\n]{0,80}\bcertif/i, /\bcertif\w*[^.\n]{0,40}\b(required|mandatory|must)\b/i];
const SALARY_ASKED = /\b(salary (expectations?|requirements?)|expected (salary|compensation)|desired (salary|compensation)|compensation expectations?)\b/i;
const REFERENCES_ASKED = /\breferences?\b[^.\n]{0,40}\b(required|provide|submit|contact|include)|\b(provide|submit|include)\b[^.\n]{0,30}\breferences?\b/i;
const WORK_AUTH = /\b(work authori[sz]ation|authori[sz]ed to work|right to work|eligib\w+ to work|visa sponsorship|work permit)\b/i;
const LEGAL = /\b(security clearance|criminal (record|background)|background check|drug test|declare under|sworn)\b/i;

export function configWarnings(profile: ApplicationProfile, settings: AutomationSettings): string[] {
  const w: string[] = [];
  if (splitList(settings.targetRoles).length === 0) w.push("Target roles are not configured (Settings → Automation & Limits).");
  if (splitList(profile.skills).length === 0) w.push("Skills are not configured (Settings → Application Profile).");
  return w;
}

export function evaluateJob(input: {
  job: EvalJob;
  score: ScoreResult;
  profile: ApplicationProfile;
  settings: AutomationSettings;
  alreadyApplied?: boolean;
}): Evaluation {
  const { job, score, profile, settings } = input;
  const s = score.signals;
  const skip: string[] = [];

  if (input.alreadyApplied) skip.push("Already applied to this job");
  for (const w of configWarnings(profile, settings)) skip.push(w);
  if (!s.roleOk) skip.push("Position is not relevant to your target roles");
  if (!s.locationOk) skip.push("Location does not meet your preferences");
  if (!s.employmentOk) skip.push("Employment type does not meet your preferences");
  if (score.score < settings.minMatchScore) skip.push(`Match score ${score.score} is below the minimum ${settings.minMatchScore}`);
  if (!s.skillsOk) skip.push("Required skills are not reasonably compatible with your skills");
  if (s.experience === "too_high") skip.push(`Requires ${s.requiredYears}+ years of experience, more than you have`);

  if (skip.length) return { outcome: "skipped", reasons: skip, reviewFlags: [] };

  // Job is otherwise suitable: anything we cannot safely decide goes to manual review.
  const text = `${job.title}\n${job.description ?? ""}`;
  const flags: ReviewFlag[] = s.requirementGaps.map(reason => ({ title: "Check a mandatory requirement", reason }));

  if (PAYMENT.some((re) => re.test(text))) flags.push({ title: "Payment appears to be required", reason: "The posting mentions a fee or payment. JobPilot never pays to apply." });
  if (SUSPICIOUS.some((re) => re.test(text))) flags.push({ title: "Job appears suspicious", reason: "The posting contains patterns typical of fraudulent offers (off-platform contact, payment methods, sensitive documents)." });

  if (CERT_REQUIRED.some((re) => re.test(text))) {
    const certs = splitList(profile.certifications).map((c) => c.toLowerCase());
    if (certs.length === 0) flags.push({ title: "Required certification unclear", reason: "The posting requires a certification and none are configured in your profile." });
    else if (!certs.some((c) => text.toLowerCase().includes(c))) flags.push({ title: "Required certification unclear", reason: "The posting requires a certification that does not match your configured certifications." });
  }
  if (SALARY_ASKED.test(text) && !profile.preferredSalary) flags.push({ title: "Salary question requires configuration", reason: "The posting asks for salary expectations; preferred salary is not configured." });
  if (REFERENCES_ASKED.test(text) && !profile.references) flags.push({ title: "References requested", reason: "The posting asks for references; none are configured." });
  if (WORK_AUTH.test(text) && !profile.workAuthorization) flags.push({ title: "Work authorization question unclear", reason: "The posting mentions work authorization; your answer is not configured." });
  if (LEGAL.test(text)) flags.push({ title: "Legal declaration or background requirement", reason: "The posting mentions a background check, clearance or legal declaration that cannot safely be answered automatically." });
  if (s.experience === "unknown") flags.push({ title: "Experience requirement cannot be checked", reason: "Check the years of experience requested against your profile." });

  if (flags.length) return { outcome: "review", reasons: flags.map((f) => f.reason), reviewFlags: flags };
  return { outcome: "qualified", reasons: [`Match score ${score.score} meets the minimum ${settings.minMatchScore}`, "All suitability checks passed"], reviewFlags: [] };
}

// ---------- limits ----------

export type SentApp = { company: string; title: string; submittedAt: string | null };

export type LimitState = {
  today: number;
  week: number;
  perCompanyWeek: Map<string, number>;
  perRoleCompany: Map<string, number>;
};

export function buildLimitState(sent: SentApp[], usage: { today: number; week: number }, weekStart: Date): LimitState {
  const perCompanyWeek = new Map<string, number>();
  const perRoleCompany = new Map<string, number>();
  for (const a of sent) {
    const rk = dedupeKey(a.company, a.title);
    perRoleCompany.set(rk, (perRoleCompany.get(rk) ?? 0) + 1);
    if (a.submittedAt && new Date(a.submittedAt) >= weekStart) {
      const ck = normalizeCompany(a.company);
      perCompanyWeek.set(ck, (perCompanyWeek.get(ck) ?? 0) + 1);
    }
  }
  return { today: usage.today, week: usage.week, perCompanyWeek, perRoleCompany };
}

export type Candidate = { id: number; company: string; title: string; score: number; domestic?: boolean };

/**
 * Picks qualified jobs without ever exceeding a configured limit: Swedish jobs first, then best score.
 * Jobs that do not fit are deferred (not discarded) with the limit that blocked them.
 */
export function selectWithinLimits(candidates: Candidate[], state: LimitState, settings: AutomationSettings) {
  let today = state.today;
  let week = state.week;
  const company = new Map(state.perCompanyWeek);
  const role = new Map(state.perRoleCompany);
  const selected: Candidate[] = [];
  const deferred: { job: Candidate; reason: string }[] = [];

  for (const c of [...candidates].sort((a, b) => Number(!!b.domestic) - Number(!!a.domestic) || b.score - a.score || a.id - b.id)) {
    const ck = normalizeCompany(c.company);
    const rk = dedupeKey(c.company, c.title);
    let reason: string | null = null;
    if (today >= settings.maxPerDay) reason = "Daily application limit reached";
    else if (week >= settings.maxPerWeek) reason = "Weekly application limit reached";
    else if ((company.get(ck) ?? 0) >= settings.maxPerCompanyPerWeek) reason = "Weekly limit for this company reached";
    else if ((role.get(rk) ?? 0) >= settings.maxPerRoleCompany) reason = "Limit for this role at this company reached";
    if (reason) {
      deferred.push({ job: c, reason });
      continue;
    }
    selected.push(c);
    today++;
    week++;
    company.set(ck, (company.get(ck) ?? 0) + 1);
    role.set(rk, (role.get(rk) ?? 0) + 1);
  }
  return { selected, deferred };
}
