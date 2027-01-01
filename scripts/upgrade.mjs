import { readFileSync } from "node:fs";
import postgres from "postgres";

if (!process.env.DATABASE_URL) throw new Error("Set DATABASE_URL for the intended JobPilot database.");
const db = postgres(process.env.DATABASE_URL, {
  ssl:process.env.DATABASE_SSL === "true",
  max:1, onnotice:() => {},
});
try {
  const migrations = ["001-access.sql", "002-cv-files.sql", "003-job-publication.sql"];
  await db.begin(async tx => {
    await tx`SELECT id, email FROM users LIMIT 0`;
    await tx`SELECT user_id, application_id FROM audit_log LIMIT 0`;
    for (const name of migrations) {
      const script = readFileSync(new URL("../src/server/migrations/" + name,import.meta.url),"utf8");
      await tx.unsafe(script).simple();
    }
  });
  console.log("JobPilot database migrations applied.");
} catch (error) {
  console.error("Access migration failed. Verify the database, schema and owner privileges.",error.code ?? "");
  process.exitCode = 1;
} finally {
  await db.end();
}
