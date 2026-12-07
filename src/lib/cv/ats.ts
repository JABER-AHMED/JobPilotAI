import { splitItems, type CvData } from "./schema";

export type AtsStatus = "pass" | "warn" | "fail";
export type AtsCheck = { id: string; label: string; status: AtsStatus; tip: string; weight: number };
export type AtsReport = {
  score: number;
  checks: AtsCheck[];
  wordCount: number;
  keywords: { total: number; matched: string[]; missing: string[] } | null;
};

/** Plain-text version of the CV. Also stored with the CV so the agent can match it against jobs. */
export function cvToText(d: CvData): string {
  const b = d.basics;
  const L: string[] = [b.fullName, b.headline, [b.email, b.phone, b.location].filter(Boolean).join(" | ")];
  if (d.summary) L.push("", "Professional Summary", d.summary);
  if (d.skills.length) L.push("", "Skills", ...d.skills.map((s) => `${s.group ? `${s.group}: ` : ""}${s.items}`));
  if (d.experience.length) {
    L.push("", "Work Experience");
    for (const e of d.experience) L.push(`${e.role} | ${e.company} | ${[e.start, e.end].filter(Boolean).join(" - ")}`, ...e.bullets.map((x) => `- ${x}`));
  }
  if (d.projects.length) L.push("", "Projects", ...d.projects.map((p) => `${p.name}: ${p.description}`));
  if (d.education.length) L.push("", "Education", ...d.education.map((e) => `${e.degree} | ${e.school} | ${e.end}`));
  if (d.certifications.length) L.push("", "Certifications", ...d.certifications.map((c) => `${c.name} ${c.issuer} ${c.year}`));
  if (d.languages) L.push("", "Languages", d.languages);
  return L.filter((x, i, a) => x !== "" || a[i - 1] !== "").join("\n").trim();
}

const VERBS = new Set(
  `achieved administered analysed analyzed architected automated built championed collaborated completed configured coordinated created crafted debugged delivered deployed designed developed directed drove eliminated enabled engineered established evaluated executed expanded generated grew guided identified implemented improved increased initiated integrated introduced launched led maintained managed mentored migrated modernised modernized monitored negotiated optimised optimized orchestrated organised organized owned partnered planned produced programmed reduced refactored released remodeled replaced researched resolved restructured revamped scaled secured shipped simplified solved spearheaded streamlined strengthened supervised supported tested trained transformed upgraded validated wrote`.split(
    /\s+/,
  ),
);

const WEAK = [/responsible for/i, /worked on/i, /helped (with|to)/i, /duties included/i, /\betc\.?\b/i, /\bhard[- ]?working\b/i, /\bteam player\b/i, /\bresults[- ]driven\b/i];
const PRONOUN = /(^|\s)(i|my|me)\s/i;
const MONTH = "(jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\\.?";
const DATE_OK = new RegExp(`^((${MONTH})\\s+)?\\d{4}$|^\\d{4}-\\d{2}$|^\\d{1,2}/\\d{4}$|^(present|current|now|ongoing|nuvarande|pågående)$`, "i");

const STOP = new Set(
  `a about above after all also an and any are as at be been being but by can could do does each for from had has have he her his how i if in into is it its may more most must no not of on one or our out over per she should so some such than that the their them then there these they this those through to too up us was we were what when where which while who will with within without would you your able across additional all-around apply applicants applicant ability benefits candidate candidates career company culture day days degree environment equal experience including join looking like make need new offer opportunity others part people please position preferred qualifications required requirements responsibilities role skills strong team teams time using want well work working years year`.split(
    /\s+/,
  ),
);

function tokens(text: string): string[] {
  return (text.toLowerCase().match(/[a-z0-9][a-z0-9+#.\-]{1,}/g) ?? []).map((t) => t.replace(/[.\-]+$/, "")).filter((t) => t.length > 1);
}

/** The terms a job description stresses: repeated words and tech-looking tokens (c++, node.js, ci/cd). */
export function jobKeywords(jobText: string, limit = 25): string[] {
  const freq = new Map<string, number>();
  for (const t of tokens(jobText)) if (!STOP.has(t) && !/^\d+$/.test(t)) freq.set(t, (freq.get(t) ?? 0) + 1);
  return [...freq.entries()]
    .filter(([t, n]) => n >= 2 || /[+#.]|\d/.test(t))
    .sort((a, b) => b[1] - a[1] || b[0].length - a[0].length)
    .slice(0, limit)
    .map(([t]) => t);
}

export function checkAts(d: CvData, jobText = ""): AtsReport {
  const checks: AtsCheck[] = [];
  const add = (id: string, label: string, status: AtsStatus, tip: string, weight: number) => checks.push({ id, label, status, tip, weight });
  const b = d.basics;
  const text = cvToText(d);
  const wordCount = text.split(/\s+/).filter(Boolean).length;

  const missing = [!b.fullName && "name", !b.email && "email", !b.phone && "phone", !b.location && "location"].filter(Boolean);
  add(
    "contact",
    "Contact details",
    !b.fullName || !b.email ? "fail" : missing.length ? "warn" : "pass",
    missing.length ? `Add your ${missing.join(", ")}. Recruiters and ATS read these from the top of the page.` : "Name, email, phone and location are present.",
    10,
  );
  add(
    "email",
    "Email format",
    !b.email ? "fail" : /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(b.email) ? "pass" : "fail",
    "Use a plain, valid address such as name@example.com.",
    4,
  );

  const sl = d.summary.length;
  add(
    "summary",
    "Professional summary",
    sl === 0 ? "warn" : sl >= 150 && sl <= 700 ? "pass" : "warn",
    sl === 0 ? "Add a 2–4 sentence summary with your title, years of experience and top skills." : sl < 150 ? "Too short: aim for 150–600 characters." : sl > 700 ? "A bit long: aim for 150–600 characters." : "Good length.",
    6,
  );

  const jobs = d.experience.filter((e) => e.role || e.company);
  add("experience", "Work experience", jobs.length ? "pass" : "fail", jobs.length ? `${jobs.length} role(s) listed.` : "Add at least one role. ATS rank the experience section heavily.", 12);

  if (jobs.length) {
    const incomplete = jobs.filter((e) => !e.role || !e.company || !e.start);
    add("complete", "Role, company and start date", incomplete.length ? "warn" : "pass", incomplete.length ? `${incomplete.length} role(s) are missing a job title, company or start date.` : "Every role has a title, company and start date.", 6);

    const dateValues = [...jobs, ...d.education].flatMap((e) => [e.start, e.end]).filter(Boolean);
    const badDates = dateValues.filter((v) => !DATE_OK.test(v));
    add("dates", "Date format", badDates.length ? "warn" : "pass", badDates.length ? `Use formats like “Jan 2022”, “2022-01” or “Present”. Unclear: ${[...new Set(badDates)].slice(0, 3).join(", ")}.` : "Dates are in a format ATS understand.", 6);

    const counts = jobs.map((e) => e.bullets.filter(Boolean).length);
    const off = counts.filter((n) => n < 2 || n > 6).length;
    add("bulletcount", "Bullets per role", off ? "warn" : "pass", off ? "Aim for 2–6 bullet points per role." : "Each role has a readable number of bullets.", 5);
  }

  const bullets = d.experience.flatMap((e) => e.bullets).filter(Boolean);
  if (bullets.length) {
    const firstWord = (s: string) => s.replace(/^[\s•\-*]+/, "").split(/\s+/)[0]?.toLowerCase().replace(/[^a-z]/g, "") ?? "";
    const verbShare = bullets.filter((x) => VERBS.has(firstWord(x))).length / bullets.length;
    add("verbs", "Action verbs", verbShare >= 0.6 ? "pass" : verbShare >= 0.35 ? "warn" : "fail", `${Math.round(verbShare * 100)}% of bullets start with a strong verb (e.g. Built, Led, Reduced). Aim for 60%+.`, 8);

    const numShare = bullets.filter((x) => /\d/.test(x)).length / bullets.length;
    add("numbers", "Measurable results", numShare >= 0.3 ? "pass" : "warn", `${Math.round(numShare * 100)}% of bullets contain a number. Add figures (%, time saved, users, revenue) to at least a third.`, 8);

    const weak = bullets.filter((x) => WEAK.some((r) => r.test(x)) || PRONOUN.test(x)).length;
    add("weak", "Weak phrases", weak ? "warn" : "pass", weak ? `${weak} bullet(s) use filler (“responsible for”, “worked on”, “etc.”) or first person (“I”, “my”). Start with the action instead.` : "No filler phrases found.", 5);
  } else if (jobs.length) {
    add("bullets", "Achievements", "fail", "Describe what you did and achieved in each role using bullet points.", 12);
  }

  const skillCount = d.skills.reduce((n, s) => n + splitItems(s.items).length, 0);
  add("skills", "Skills section", skillCount >= 8 ? "pass" : skillCount >= 4 ? "warn" : "fail", `${skillCount} skill(s) listed. List 8+ concrete tools and technologies, one per comma-separated item.`, 10);

  add("education", "Education", d.education.some((e) => e.degree || e.school) ? "pass" : "warn", "Add your education, or a certification if you have no formal degree.", 4);

  add(
    "length",
    "Length",
    wordCount >= 250 && wordCount <= 900 ? "pass" : "warn",
    wordCount < 250 ? `${wordCount} words is thin. Aim for 250–900.` : wordCount > 900 ? `${wordCount} words may run past two pages. Trim older roles.` : `${wordCount} words (about ${wordCount > 550 ? "2 pages" : "1 page"}).`,
    5,
  );

  const hasProfileLink = b.links.some((l) => /linkedin|github|gitlab|portfolio/i.test(`${l.label} ${l.url}`));
  add("links", "Professional link", hasProfileLink ? "pass" : "warn", "Add your LinkedIn or GitHub URL. Many recruiters check it.", 3);

  let keywords: AtsReport["keywords"] = null;
  if (jobText.trim().length > 30) {
    const wanted = jobKeywords(jobText);
    const have = new Set(tokens(text));
    const lower = text.toLowerCase();
    const matched = wanted.filter((k) => have.has(k) || lower.includes(k));
    const share = wanted.length ? matched.length / wanted.length : 1;
    keywords = { total: wanted.length, matched, missing: wanted.filter((k) => !matched.includes(k)) };
    add(
      "keywords",
      "Job keywords",
      share >= 0.6 ? "pass" : share >= 0.35 ? "warn" : "fail",
      `${matched.length} of ${wanted.length} key terms from the job appear in your CV. Only add the missing ones that are true for you.`,
      16,
    );
  }

  const total = checks.reduce((n, c) => n + c.weight, 0);
  const earned = checks.reduce((n, c) => n + c.weight * (c.status === "pass" ? 1 : c.status === "warn" ? 0.5 : 0), 0);
  return { score: total ? Math.round((earned / total) * 100) : 0, checks, wordCount, keywords };
}
