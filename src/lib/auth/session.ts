/**
 * Single-user session tokens: `<expiresAtSeconds>.<hmacSha256Hex>`. Web Crypto only, so it works in proxy and route handlers.
 * The signing key is AUTH_SECRET, falling back to APP_PASSWORD (changing either invalidates all sessions).
 */
export const SESSION_COOKIE = "jp_session";
export const SESSION_TTL_SECONDS = 60 * 60 * 24 * 7;

const enc = new TextEncoder();

export function authSecret(): string | null {
  return process.env.AUTH_SECRET || process.env.APP_PASSWORD || null;
}

async function hmacHex(data: string, secret: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode(data));
  return Array.from(new Uint8Array(sig), (b) => b.toString(16).padStart(2, "0")).join("");
}

/** Constant-time string comparison. */
function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export async function createSession(secret: string, nowMs = Date.now()): Promise<string> {
  const exp = Math.floor(nowMs / 1000) + SESSION_TTL_SECONDS;
  return `${exp}.${await hmacHex(String(exp), secret)}`;
}

export async function verifySession(token: string | undefined, secret: string, nowMs = Date.now()): Promise<boolean> {
  if (!token) return false;
  const [exp, sig, ...rest] = token.split(".");
  if (!exp || !sig || rest.length || !/^\d+$/.test(exp)) return false;
  if (Number(exp) * 1000 < nowMs) return false;
  return safeEqual(sig, await hmacHex(exp, secret));
}

/** Compares via HMAC digests so length and timing do not leak the password. */
export async function passwordMatches(input: string, expected: string): Promise<boolean> {
  return safeEqual(await hmacHex(input, "pw-compare"), await hmacHex(expected, "pw-compare"));
}

/** Global (single-user) brute-force lockout: after `max` failures within `windowMs`, all logins are refused. */
export class LoginLimiter {
  private failures: number[] = [];
  constructor(private max = 5, private windowMs = 15 * 60_000) {}
  private prune(now: number) {
    this.failures = this.failures.filter((t) => now - t < this.windowMs);
  }
  locked(now = Date.now()): boolean {
    this.prune(now);
    return this.failures.length >= this.max;
  }
  fail(now = Date.now()) {
    this.prune(now);
    this.failures.push(now);
  }
  reset() {
    this.failures = [];
  }
}
