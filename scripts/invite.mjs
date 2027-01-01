import { createHash, randomBytes } from "node:crypto";
import { z } from "zod";
import postgres from "postgres";

const email = z.email().max(254).safeParse(process.argv[2]?.trim().toLowerCase()).data;
if (!email || !process.env.DATABASE_URL) {
  console.error("Set DATABASE_URL and run npm run invite -- candidate@example.org");
  process.exitCode = 1;
} else {
  const db = postgres(process.env.DATABASE_URL, { ssl: process.env.DATABASE_SSL === "true", max: 1 });
  try {
    const code = randomBytes(32).toString("base64url");
    const digest = createHash("sha256").update(code).digest("hex");
    await db.begin(async tx => {
      await tx`DELETE FROM registration_invites WHERE expires_at <= now()`;
      const rows = await tx`INSERT INTO registration_invites (email,token_hash,expires_at)
        SELECT ${email}::text,${digest}::text,now() + interval '48 hours'
        WHERE NOT EXISTS (SELECT 1 FROM users WHERE email = ${email})
        ON CONFLICT (email) DO UPDATE SET token_hash = EXCLUDED.token_hash, expires_at = EXCLUDED.expires_at
        RETURNING email`;
      if (!rows.length) throw new Error("Account already exists");
    });
    console.log("Private invitation code for " + email + " (expires in 48 hours)");
    console.log(code);
  } catch (error) {
    console.error(error.message === "Account already exists" ? error.message : "Invitation failed. Check database access and the access migration.");
    process.exitCode = 1;
  } finally { await db.end(); }
}
