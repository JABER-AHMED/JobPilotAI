import { randomBytes } from "node:crypto";
import { readFileSync, writeFileSync, lstatSync, existsSync } from "node:fs";
import { parseEnv } from "node:util";
import postgres from "postgres";

const file = ".env.vercel.local";
const secret = () => randomBytes(32).toString("hex");
const options = { ssl:true, channel_binding:"require", max:1, prepare:false, connect_timeout:15, onnotice:()=>{} };
function check(ok, message) {
  if (!ok) throw new Error(message);
}

export async function provision(db, password, save) {
  const grants = readFileSync(new URL("../src/server/runtime-grants.sql", import.meta.url), "utf8");
  await db.begin(async tx => {
    await tx`SELECT id, email FROM users LIMIT 0`;
    await tx`SELECT file_path, pdf FROM cv_files LIMIT 0`;
    const existing = await tx`SELECT 1 FROM pg_roles WHERE rolname='jobpilot_runtime'`;
    check(!existing.length, "Runtime role already exists. No credentials were changed.");
    // Pass the secret as a parameter, never embed it in a shell command or the SQL text.
    await tx`SELECT set_config('jobpilot.new_password', ${password}, true)`;
    await tx.unsafe(`DO $$ BEGIN
      EXECUTE format('CREATE ROLE jobpilot_runtime LOGIN PASSWORD %L',current_setting('jobpilot.new_password'));
    END $$`);
    await tx.unsafe(grants).simple();
    const [role] = await tx`SELECT NOT (rolsuper OR rolbypassrls OR rolcreaterole OR rolcreatedb)
      AND NOT EXISTS (SELECT FROM pg_auth_members WHERE member=pg_roles.oid) AS restricted
      FROM pg_roles WHERE rolname='jobpilot_runtime'`;
    check(role?.restricted, "Unexpected role privileges. Rolling back.");
    save();
  });
}

export async function verify(db) {
  const [rights] = await db`SELECT current_user='jobpilot_runtime' AND NOT (rolsuper OR rolbypassrls OR rolcreaterole OR rolcreatedb)
    AND row_security_active('settings') AND row_security_active('cv_files') AND row_security_active('applications')
    AND has_table_privilege('auth_attempts','UPDATE') AND has_table_privilege('cv_files','INSERT')
    AND NOT has_table_privilege('users','DELETE') AS restricted FROM pg_roles WHERE rolname=current_user`;
  check(rights?.restricted, "Runtime permissions check failed.");
  await db`SELECT published_at FROM jobs LIMIT 0`;
  const [visible] = await db`SELECT EXISTS (SELECT FROM cv_files) OR EXISTS (SELECT FROM applications)
    OR EXISTS (SELECT FROM settings) AS unscoped`;
  check(!visible.unscoped, "Unscoped account data visible. Do not deploy.");
}

async function main(mode) {
  check(["--create","--verify"].includes(mode), "Choose --create or --verify.");
  if (mode === "--create") {
    check(!existsSync(file), "Private environment file already exists. No changes made.");
    const owner = new URL(parseEnv(readFileSync(".env","utf8")).DATABASE_URL);
    check(/^ep-[a-z0-9-]+\..+\.neon\.tech$/.test(owner.hostname) && !owner.hostname.includes("-pooler.")
      && owner.searchParams.get("sslmode") === "verify-full", "Use a direct Neon URL with certificate verification in .env.");
    const runtime = new URL(owner.href);
    runtime.username = "jobpilot_runtime";
    runtime.password = secret();
    runtime.hostname = owner.hostname.replace(".", "-pooler.");
    runtime.search = "?sslmode=verify-full&channel_binding=require";
    const env = {
      DATABASE_URL:runtime.href, DATABASE_SSL:"true", CV_STORAGE:"postgres", REGISTRATION_MODE:"closed",
      AUTH_SECRET:secret(), CRON_SECRET:secret(), ENABLE_DAILY_DISCOVERY:"false", ENABLE_BROWSER_SUBMISSION:"false",
      DISABLE_SCHEDULER:"true", DISABLE_BUILTIN_BACKUPS:"true", AUTOMATION_MODE:"manual", AI_ENABLED:"false",
    };
    const db = postgres(owner.href, options);
    try {
      await provision(db, runtime.password, () => writeFileSync(file,
        Object.entries(env).map(([k,v])=>k+"="+v+"\n").join(""),{mode:0o600,flag:"wx"}));
    } finally { await db.end(); }
    console.log("Created the runtime login and private .env.vercel.local file.");
  }
  const stat = lstatSync(file);
  check(stat.isFile() && !(stat.mode & 0o077), "Restrict the private environment file to its owner.");
  const target = new URL(parseEnv(readFileSync(file,"utf8")).DATABASE_URL);
  check(target.hostname.endsWith(".neon.tech") && target.username==="jobpilot_runtime"
    && target.searchParams.get("sslmode")==="verify-full","Invalid runtime URL.");
  const db = postgres(target.href, options);
  try { await verify(db); } finally { await db.end(); }
  console.log("Verified runtime privileges and account isolation without reading CV contents.");
}

if (import.meta.main) main(process.argv[2]).catch(error => {
  console.error("Runtime setup stopped.", error.code ?? (error.constructor === Error && !error.message.includes("://") ? error.message : "Check the connection and configuration."));
  process.exitCode = 1;
});
