import "server-only";
import { createHash, createHmac } from "node:crypto";
import { pool } from "./pg";
import { validHostingConfig } from "./hosting";
import { hashPassword } from "@/lib/auth/session";
import { registrationMode } from "./registration";

export { registrationMode };

export function configured() {
  const secret = process.env.AUTH_SECRET;
  const mode = process.env.REGISTRATION_MODE;
  return validHostingConfig() && !!process.env.DATABASE_URL && !!secret &&
    (process.env.NODE_ENV !== "production" || Buffer.byteLength(secret.trim()) >= 32) &&
    (mode === undefined || ["open","invite","closed"].includes(mode));
}

export async function ready() {
  if (!configured()) return false;
  const db = pool();
  if (process.env.VERCEL === "1") {
    const [role] = await db`SELECT NOT (rolsuper OR rolbypassrls OR rolcreaterole OR rolcreatedb)
      AND row_security_active('settings') AND row_security_active('cv_files')
      AND row_security_active('applications') AS restricted FROM pg_roles WHERE rolname=current_user`;
    if (!role?.restricted) return false;
  }
  await db`SELECT u.id, a.bucket, i.token_hash, j.published_at, current_user_id()
    FROM users u, auth_attempts a, registration_invites i, jobs j LIMIT 0`;
  if (process.env.CV_STORAGE === "postgres") {
    const [files] = await db`SELECT has_table_privilege('cv_files','SELECT')
      AND has_table_privilege('cv_files','INSERT') AS usable`;
    if (!files.usable) return false;
  }
  const [rights] = await db`SELECT
    has_table_privilege('auth_attempts','INSERT') AND has_table_privilege('auth_attempts','UPDATE')
    AND has_table_privilege('auth_attempts','DELETE') AND has_table_privilege('registration_invites','DELETE')
    AND has_table_privilege('users','INSERT') AS usable`;
  return rights.usable === true;
}

function bucket(email: string, register: boolean) {
  return createHmac("sha256",process.env.AUTH_SECRET!)
    .update((register ? "register:" : "login:") + email.trim().toLowerCase()).digest("hex");
}

// Reserve a slot before expensive verification, including parallel requests on other app servers.
export async function reserveAttempt(email: string, register: boolean) {
  return reserveBucket(bucket(email, register));
}

// Keep the address bucket separate from the per-email bucket. Signing up with
// another address or completing registration must not reset this limit.
export async function reserveSignupAddress(address: string) {
  return reserveBucket(createHmac("sha256", process.env.AUTH_SECRET!)
    .update("signup-address:" + address).digest("hex"));
}

async function reserveBucket(id: string) {
  const db = pool();
  const result = await db`INSERT INTO auth_attempts AS a (bucket, attempts, expires_at)
    VALUES (${id}, 1, now() + interval '15 minutes')
    ON CONFLICT (bucket) DO UPDATE SET
      attempts = CASE WHEN a.expires_at <= now() THEN 1 ELSE a.attempts + 1 END,
      expires_at = CASE WHEN a.expires_at <= now() THEN EXCLUDED.expires_at ELSE a.expires_at END
    WHERE a.expires_at <= now() OR a.attempts < 5
    RETURNING bucket`;
  await db`DELETE FROM auth_attempts WHERE bucket IN
    (SELECT bucket FROM auth_attempts WHERE expires_at <= now() LIMIT 50) AND expires_at <= now()`;
  return result.length > 0;
}

export async function resetAttempts(email: string, register: boolean) {
  await pool()`DELETE FROM auth_attempts WHERE bucket = ${bucket(email,register)}`;
}

export async function registerAccount(email: string, password: string, code: string) {
  const mode = registrationMode();
  if (mode === "closed") return null;
  const digest = createHash("sha256").update(code.trim()).digest("hex");
  return pool().begin(async tx => {
    if (mode === "invite") {
      const rows = await tx`DELETE FROM registration_invites
        WHERE email = ${email} AND token_hash = ${digest} AND expires_at > now() RETURNING email`;
      if (!rows.length) return null;
    }
    const passwordHash = await hashPassword(password);
    const [user] = await tx<{id:string;email:string}[]>`INSERT INTO users (email, password_hash, name)
      VALUES (${email}, ${passwordHash}, ${email.split("@")[0]})
      ON CONFLICT (email) DO NOTHING RETURNING id, email`;
    return user ?? null;
  });
}
