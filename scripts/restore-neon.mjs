// Operator tool. Read only .env, even when Next.js uses a local Docker database.
import { spawnSync } from "node:child_process";
import { readFileSync, realpathSync, statSync } from "node:fs";
import { parseEnv } from "node:util";

const client = `
set -eu
IFS= read -r PGPASSWORD
export PGPASSWORD
umask 077
head -n "$CA_LINES" > /tmp/ca.pem
export PGSSLROOTCERT=/tmp/ca.pem
pg_restore --list /backup.dump > /tmp/contents
for table in users jobs applications cvs; do
  grep -q "TABLE DATA public $table " /tmp/contents || { echo "Missing archive table $table" >&2; exit 1; }
done
count=$(psql -X -w -v ON_ERROR_STOP=1 -Atc "SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind IN ('r','p','v','m','S','f')")
if [ "$count" != 0 ]; then
  echo "Stopped. The target public schema contains objects. Choose an empty Neon database." >&2
  exit 1
fi
echo "Archive checked. The target public schema has no tables, views or sequences."
if [ "$1" = "--check" ]; then exit 0; fi
pg_restore -w --exit-on-error --single-transaction --no-owner --no-privileges --no-tablespaces -d "$PGDATABASE" /backup.dump
echo "Restore committed. Verifying counts..."
psql -X -w -v ON_ERROR_STOP=1 -c 'SELECT (SELECT count(*) FROM users) AS accounts,
  (SELECT count(*) FROM jobs) AS jobs, (SELECT count(*) FROM applications) AS applications,
  (SELECT count(*) FROM cvs) AS cvs'
`;

function run() {
  const [mode, file, ...extra] = process.argv.slice(2);
  if (!["--check","--restore"].includes(mode) || !file || extra.length)
    throw new Error("Usage: node scripts/restore-neon.mjs --check|--restore path/to/jobpilot.dump");
  const raw = parseEnv(readFileSync(".env","utf8")).DATABASE_URL;
  if (!raw || !URL.canParse(raw)) throw new Error("Set the Neon owner DATABASE_URL in .env");
  const url = new URL(raw);
  if (!["postgresql:", "postgres:"].includes(url.protocol) || !/^ep-[a-z0-9.-]+\.neon\.tech$/.test(url.hostname)
      || url.hostname.split(".")[0].endsWith("-pooler") || (url.port && url.port !== "5432"))
    throw new Error("Use a direct Neon Postgres endpoint on port 5432 in .env");
  const user = decodeURIComponent(url.username);
  const database = decodeURIComponent(url.pathname.slice(1));
  const password = decodeURIComponent(url.password);
  if (!user || !password || /[\r\n\0]/.test(password) || !/^[\w-]+$/.test(database))
    throw new Error("Check the username, password and database in .env");
  const archive = realpathSync(file);
  if (!archive.endsWith(".dump") || !statSync(archive).isFile() || archive.includes(","))
    throw new Error("Choose a trusted JobPilot .dump file without commas in the path");
  const ca = readFileSync("/etc/ssl/cert.pem","utf8").trimEnd() + "\n";
  console.log("Neon target", url.hostname, database, "as", user);
  // Pass the password via stdin, keeping it out of process arguments and Docker inspect.
  const result = spawnSync("docker", [
    "run","--rm","-i","--pull","never",
    "--mount", "type=bind,src=" + archive + ",dst=/backup.dump,readonly",
    "-e","PGHOST=" + url.hostname,"-e","PGDATABASE=" + database,"-e","PGUSER=" + user,
    "-e","PGSSLMODE=verify-full","-e","PGCONNECT_TIMEOUT=20",
    "-e","PGCHANNELBINDING=" + (url.searchParams.get("channel_binding") === "require" ? "require" : "prefer"),
    "-e","CA_LINES=" + (ca.split("\n").length-1),
    "postgres:17","bash","-ec",client,"jobpilot",mode,
  ],{input:password + "\n" + ca, stdio:["pipe","inherit","inherit"]});
  if (result.error) throw result.error;
  process.exitCode = result.status ?? 1;
}

try { run(); }
catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
