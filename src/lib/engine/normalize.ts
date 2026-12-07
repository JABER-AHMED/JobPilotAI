const TRACKING_PARAM = /^(utm_|ref$|referrer$|source$|gclid$|fbclid$|trk|gh_src$|lever-source)/i;

export function isHttpUrl(raw: string): boolean {
  try {
    const u = new URL(raw.trim());
    return u.protocol === "http:" || u.protocol === "https:";
  } catch {
    return false;
  }
}

/** Canonical form of a job URL: https, no www, no hash, no tracking params, no trailing slash. */
export function normalizeUrl(raw: string): string {
  try {
    const u = new URL(raw.trim());
    u.protocol = "https:";
    u.hash = "";
    u.hostname = u.hostname.toLowerCase().replace(/^www\./, "");
    for (const k of [...u.searchParams.keys()]) if (TRACKING_PARAM.test(k)) u.searchParams.delete(k);
    u.searchParams.sort();
    u.pathname = u.pathname.replace(/\/+$/, "") || "/";
    let s = u.toString();
    if (s.endsWith("/")) s = s.slice(0, -1);
    return s;
  } catch {
    return raw.trim().toLowerCase();
  }
}

export function normalizeText(s: string): string {
  return s
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9+#\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const COMPANY_SUFFIX = /\s(inc|llc|ltd|limited|gmbh|ab|corp|corporation|plc|oy|bv|ag)$/;

export function normalizeCompany(s: string): string {
  let t = normalizeText(s);
  while (COMPANY_SUFFIX.test(t)) t = t.replace(COMPANY_SUFFIX, "");
  return t;
}

export function normalizeTitle(s: string): string {
  return normalizeText(s.replace(/\([^)]*\)|\[[^\]]*\]/g, " "));
}

/** Same company + same role = same posting, regardless of source or URL. */
export function dedupeKey(company: string, title: string): string {
  return `${normalizeCompany(company)}|${normalizeTitle(title)}`;
}

export function splitList(s: string): string[] {
  return s
    .split(/[,;\n]+/)
    .map((x) => x.trim().replace(/^[-*•]\s+/, ""))
    .filter(Boolean);
}

export function htmlToText(html: string): string {
  return html
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<br\s*\/?>|<\/(p|div|li|h\d|ul|ol)>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/[ \t]+/g, " ")
    .replace(/[ \t]*\n\s*/g, "\n")
    .trim();
}
