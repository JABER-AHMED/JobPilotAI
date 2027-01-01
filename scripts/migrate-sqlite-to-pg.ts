import { DatabaseSync } from "node:sqlite";
import bcrypt from "bcryptjs";
import postgres from "postgres";

// Ignore unrelated or obsolete SQLite columns. The import is atomic and never replaces an account.
const fields = {
  settings: "key value updated_at",
  reusable_answers: "question kind answer profile_field approved created_at updated_at",
  jobs: "source external_id url company title location employment_type description match_score status discovered_at dedupe_key score_breakdown decision_reasons evaluated_at run_id",
  runs: "id trigger started_at finished_at status stats_json",
  applications: "job_id company title url source job_external_id application_external_id status status_reason match_score cv_version cover_letter answers_json documents_json confirmation_text confirmation_number submitted_at created_at attempts",
  cvs: "name version file_path text is_default created_at",
  review_queue: "job_id application_id title reason detail status created_at resolved_at",
  audit_log: "run_id ts actor action detail job_id application_id",
  cv_documents: "name template data created_at updated_at",
};

async function migrate() {
  const { DATABASE_URL, SQLITE_PATH, MIGRATION_USER_PASSWORD } = process.env;
  const email = process.env.MIGRATION_USER_EMAIL?.trim().toLowerCase();
  if (!DATABASE_URL || !email || !MIGRATION_USER_PASSWORD) {
    throw new Error("Set DATABASE_URL, MIGRATION_USER_EMAIL and MIGRATION_USER_PASSWORD before importing.");
  }
  const sqlite = new DatabaseSync(SQLITE_PATH ?? "data/jobpilot.db", { readOnly: true });
  const pg = postgres(DATABASE_URL, { ssl: process.env.DATABASE_SSL === "true" });
  try {
    sqlite.exec("BEGIN");
    const hash = await bcrypt.hash(MIGRATION_USER_PASSWORD, 12);
    await pg.begin(async (tx) => {
      const [user] = await tx`INSERT INTO users (email, password_hash) VALUES (${email}, ${hash}) RETURNING id`;
      await tx`SELECT set_config('app.current_user_id', ${user.id}, true)`;
      const jobs = new Map<number, string>();
      const applications = new Map<number, string>();
      for (const [table, columns] of Object.entries(fields)) {
        const ids = table === "jobs" ? jobs : table === "applications" ? applications : null;
        const names = columns.split(" ");
        const selection = ids ? ["id", ...names] : names;
        const rows = sqlite.prepare(`SELECT ${selection.join(", ")} FROM ${table}`).iterate();
        let count = 0;
        for (const row of rows) {
          const values: Record<string, string | boolean | number | null> = { user_id: user.id };
          for (const key of names) {
            const value = row[key];
            if (value !== null && typeof value !== "string" && typeof value !== "number") throw new Error("Unsupported SQLite value");
            if (key === "approved" || key === "is_default") values[key] = value === 1;
            else if (key === "job_id" || key === "application_id") {
              const mapping = key === "job_id" ? jobs : applications;
              values[key] = mapping.get(Number(value)) ?? null;
            } else values[key] = value;
          }
          const [inserted] = await tx`INSERT INTO ${tx(table)} ${tx(values)} RETURNING id`;
          if (ids) ids.set(Number(row.id), inserted.id);
          count++;
        }
        console.log(`${table} · ${count} rows`);
      }
    });
    console.log("Import complete. Sign in with the migration account.");
  } finally {
    sqlite.close();
    await pg.end();
  }
}

migrate().catch((error) => {
  console.error("Import failed", error.message);
  process.exitCode = 1;
});
