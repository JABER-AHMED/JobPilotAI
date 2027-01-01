import { execFileSync, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, writeFileSync, rmSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { createServer } from "node:net";
import postgres from "postgres";
import { provision, verify } from "./vercel-runtime.mjs";

// Never use the developer's configured database, API keys or submission settings.
if (process.env.PG_BIN) process.env.PATH = process.env.PG_BIN + ":" + process.env.PATH;
else if (process.platform === "darwin" && existsSync("/Library/PostgreSQL/16/bin/postgres")
  && spawnSync("postgres", ["-V"]).status !== 0) {
  process.env.PATH = "/Library/PostgreSQL/16/bin:" + process.env.PATH;
}
const root = mkdtempSync("/tmp/jobpilot-tests-");
const cluster = join(root, "cluster");
const password = randomBytes(24).toString("hex");
const port = await new Promise((resolve, reject) => {
  const socket = createServer().on("error", reject);
  socket.listen(0, "127.0.0.1", () => {
    const { port } = socket.address();
    socket.close(() => resolve(port));
  });
});
const url = `postgres://jobpilot:${password}@127.0.0.1:${port}/postgres`;
let running = false;
try {
  writeFileSync(join(root, "password"), password, { mode: 0o600 });
  execFileSync("initdb", ["-D", cluster, "-U", "jobpilot", "--auth=scram-sha-256", "--pwfile=" + join(root, "password"), "--locale=C", "-E", "UTF8"]);
  execFileSync("pg_ctl", ["start", "-w", "-D", cluster, "-l", join(root, "log"), "-o", `-h 127.0.0.1 -p ${port} -k ${root} -F`]);
  running = true;
  const schema = readFileSync("src/server/schema.sql", "utf8");
  const migration = ["001-access.sql","002-cv-files.sql", "003-job-publication.sql"].map(name => readFileSync("src/server/migrations/" + name,"utf8")).join("\n");
  if (!schema.includes(migration)) throw new Error("Keep the access migration and fresh schema in sync");
  const install = sql => execFileSync("psql",[url,"-X","-v","ON_ERROR_STOP=1","-1","-f","-"],{input:sql});
  let runtime = url;
  let invitation = "";
  if (process.argv.includes("--portal")) {
    install(schema);
    const secret = randomBytes(24).toString("hex");
    const owner = postgres(url, { max:1, prepare:false });
    try { await provision(owner,secret,()=>{}); } finally { await owner.end(); }
    runtime = `postgres://jobpilot_runtime:${secret}@127.0.0.1:${port}/postgres`;
    const login = postgres(runtime, { max:1, prepare:false });
    try { await verify(login); } finally { await login.end(); }
    invitation = execFileSync(process.execPath, ["scripts/invite.mjs","pilot@example.org"], {
      encoding:"utf8", env:{...process.env,DATABASE_URL:url,DATABASE_SSL:"false"},
    }).trim().split("\n").at(-1);
  }
  else {
    install(schema.replace(migration,""));
    for (let i=0;i<2;i++) execFileSync(process.execPath, ["scripts/upgrade.mjs"],
      {env:{...process.env,DATABASE_URL:url,DATABASE_SSL:"false"}});
  }
  execFileSync("psql", [url, "-X", "-v", "ON_ERROR_STOP=1", "-c",
    "CREATE ROLE jobpilot_rls_test NOLOGIN; GRANT SELECT, UPDATE ON settings TO jobpilot_rls_test; GRANT SELECT ON cv_files TO jobpilot_rls_test;"]);
  const files = process.argv.includes("--portal") ? ["tests/portal.e2e.mjs"] : readdirSync("tests").filter(f => /\.test\.m?ts$/.test(f)).map(f => join("tests", f));
  const result = spawnSync(process.execPath, ["--import", "tsx", "--conditions=react-server", "--test", ...files], {
    stdio: "inherit", env: {
      ...process.env, VERCEL: "", CRON_SECRET: randomBytes(32).toString("hex"), ENABLE_DAILY_DISCOVERY: "false",
      AI_ENABLED: "false", REGISTRATION_MODE: "open", JOBPILOT_TEST_INVITATION: invitation, DATABASE_URL: runtime, DATABASE_SSL: "false", AUTH_SECRET: randomBytes(32).toString("hex"),
      JOBPILOT_TEST_DIR: root, CV_DIR: join(root, "cvs"), CV_STORAGE: process.argv.includes("--portal") ? "postgres" : "local", DISABLE_SCHEDULER: "true", DISABLE_BUILTIN_BACKUPS: "false", ENABLE_BROWSER_SUBMISSION: "false", ANTHROPIC_API_KEY: "", AUTOMATION_MODE: "approval",
    },
  });
  process.exitCode = result.status ?? 1;
} finally {
  if (running) execFileSync("pg_ctl", ["stop", "-w", "-m", "fast", "-D", cluster]);
  rmSync(root, { recursive: true, force: true });
}
