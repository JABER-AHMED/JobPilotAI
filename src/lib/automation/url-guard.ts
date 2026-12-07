/**
 * SSRF guard for URLs received from external sources. Returns a problem description, or null when allowed.
 * Literal-host checks only (no DNS resolution): see TECHNICAL_DEBT.md.
 */
export function checkUrl(raw: string, allowPrivate = false): string | null {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return "Invalid URL";
  }
  if (u.protocol !== "https:" && !(allowPrivate && u.protocol === "http:")) return "Only https URLs are allowed";
  if (u.username || u.password) return "URLs with credentials are not allowed";
  if (allowPrivate) return null;

  const host = u.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (host === "localhost" || /\.(local|internal|localdomain|lan|home)$/.test(host) || !host.includes(".") && !host.includes(":"))
    return "Internal hostname";
  const v4 = host.match(/^(\d+)\.(\d+)\.(\d+)\.(\d+)$/);
  if (v4) {
    const [a, b] = [Number(v4[1]), Number(v4[2])];
    if (a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127))
      return "Private IP address";
  }
  if (host.includes(":") && (host === "::1" || host === "::" || /^f[cd]/.test(host) || /^fe[89ab]/.test(host) || host.startsWith("::ffff:")))
    return "Private IP address";
  return null;
}
