# JobPilot AI · From local Docker to Neon and a private HTTPS site

For personal hosting on Vercel, follow the [Vercel and Neon guide](VERCEL.md) after the database and PDF migration. Skip the VPS, Caddy and Docker deployment steps below.

This is a walkthrough. Reading it makes no changes. The example uses a Mac, a private Ubuntu VPS and a new Neon project. Replace sample hostnames and usernames. Run Mac commands from the JobPilot project directory, keeping the same terminal open. Run server commands over SSH. Use a password manager. Never send anyone a database connection string or commit a dump, PDF, password, invite code or environment file.

## 1. Choose what to move

| Component | Current setup | Suggested production setup |
| --- | --- | --- |
| Accounts, jobs, applications, settings, CV text, document paths | Local PostgreSQL 17 in Docker | Neon PostgreSQL 17 |
| App, CV rendering, scheduled work | Next.js on the developer machine | One always-on Docker app on a small VPS |
| Private PDF attachments | Files on the Mac | Neon `cv_files` and a private on-demand cache under `/app/data` |
| HTTPS and access gate | Local browser | Caddy in front of Next.js |

Neon is optional. For local use, keep the current database. For remote use, the alternative is to operate PostgreSQL on your server with its own persistent storage, upgrades and backups. Moving to Neon leaves the local database intact. There is no automatic synchronization.

### Locate the local database

In Docker Desktop open **Containers → postgres → Inspect**. The mount with destination `/var/lib/postgresql/data` holds the PostgreSQL cluster. On macOS the Docker volume lives inside Docker Desktop's Linux environment. The SQLite file `data/jobpilot.db` is separate legacy storage. Do not copy raw PostgreSQL volume files between hosts. The following commands show only the volume and port mapping.

```bash
docker inspect postgres --format '{{range .Mounts}}{{.Name}} -> {{.Destination}}{{println}}{{end}}'
docker port postgres 5432
```

If you see `0.0.0.0:5432`, Docker is publishing the database on all IPv4 interfaces. That alone does not establish internet reachability. Keep your firewall restrictive. For local-only access, plan to use `127.0.0.1:5432:5432` when you next configure the container. Preserve the existing volume and take a verified backup before replacing any container. [Docker port publishing](https://docs.docker.com/engine/network/port-publishing/) explains the difference.

**Choose one path.** For a private replacement of your local installation, follow **Move existing data**. This copies every account's personal data. Confirm you have authority to move it. For a recruiter demo, use **Start empty** with a separate project, fictional records, no live mail credentials and submissions disabled. Keep the real site private.

## 2. Create the production database

1. Open the [Neon console](https://console.neon.tech/), create a project such as `jobpilot-prod`, choose PostgreSQL 17 and a region close to the server, for example AWS Frankfurt. Keep the default database such as `neondb`. This app already manages its own users.
2. Select **Connect**, select your production branch, database and owner, and turn connection pooling off. Record the direct hostname, database, owner username and password separately. A direct hostname does not have `-pooler`. Keep the owner password on the operator machine.
3. Check the project's restore window, available compute and costs before uploading real data. JobPilot's Docker health check queries PostgreSQL every 30 seconds. When enabled the scheduler checks accounts every minute. That polling can keep [Neon compute active](https://neon.com/docs/introduction/scale-to-zero) even without visitors. Do not assume a free tier will cover continuous use.

See [project creation](https://neon.com/docs/manage/projects), [regions](https://neon.com/docs/introduction/regions), [connection details](https://neon.com/docs/connect/connect-from-any-app) and [migration guidance](https://neon.com/docs/import/migrate-from-postgres).

### Shortcut for a Docker export on this Mac

If you already have a trusted custom-format JobPilot dump, use the [restore helper](../scripts/restore-neon.mjs) from the project root. It reads the direct Neon owner `DATABASE_URL` from `.env` only. Keep the local Docker connection in `.env.local`. It needs Docker Desktop, the `postgres:17` image and the macOS CA bundle. Replace the filename with your own export.

```bash
DUMP="data/backups/REPLACE-WITH-YOUR-EXPORT.dump"
node scripts/restore-neon.mjs --check "$DUMP"
```

Confirm the printed host, database and owner match the intended Neon branch. The check reads database metadata. The next command uploads all accounts in the snapshot. Confirm you have permission to move them and stop writes before a final export. If local records changed since the dump, make a fresh one first.

```bash
node scripts/restore-neon.mjs --restore "$DUMP"
```

The helper stops if public tables, views or sequences already exist. It restores in a transaction and prints counts after commit. If verification fails after commit, inspect the target before taking any further action. This command replaces the manual restore below. For an existing installation, still define `MOVE`, `neon_client` and `local_jobpilot` as shown below, then follow sections 3 and 4 for PDF paths and permissions. Do not initialize the schema or restore twice.

### Mac terminal setup

Use Docker Desktop and the PostgreSQL 17 utilities already in the local database image. A temporary client container connects to Neon. It prompts for the owner password. The CA file comes from macOS. Leave the local `.env.local` unchanged.

```bash
umask 077
MOVE="$(mktemp -d "$HOME/jobpilot-move.XXXXXXXX")"
printf 'Private staging directory %s\n' "$MOVE"
cp /etc/ssl/cert.pem "$MOVE/ca.pem"
cp src/server/runtime-grants.sql src/server/schema.sql "$MOVE/"
NEON_HOST='ep-REPLACE.eu-central-1.aws.neon.tech'
NEON_DB='neondb'
NEON_OWNER='neondb_owner'

neon_client() {
  docker run --rm -it -v "$MOVE:/transfer:ro" \
    -e PGHOST="$NEON_HOST" -e PGPORT=5432 -e PGDATABASE="$NEON_DB" \
    -e PGUSER="$NEON_OWNER" -e PGSSLMODE=verify-full \
    -e PGSSLROOTCERT=/transfer/ca.pem -e PGCONNECT_TIMEOUT=20 \
    postgres:17 "$@"
}
neon_client psql -X -W -v ON_ERROR_STOP=1 -c \
  "SELECT current_database(), current_user, version(), to_regclass('public.users');"
```

Check the target against Neon. **Stop if `public.users` exists** or the target contains other app tables. Pick a fresh database. Use [certificate verification](https://www.postgresql.org/docs/17/libpq-ssl.html). If that fails, check the project hostname, clock and CA bundle.

### Start empty

For a fresh installation only, run the following command and then proceed to section 4. Skip all export, restore and PDF migration steps.

```bash
neon_client psql -X -W -v ON_ERROR_STOP=1 -1 -f /transfer/schema.sql
```

### Move existing data

Stop the local Next.js app and any workers or scheduled writes before exporting. Keep the PostgreSQL container running. Keep local writes paused through cutover. The older backup made before the access upgrade is a recovery copy. Use a new export here.

```bash
docker ps --filter name=postgres
local_jobpilot() {
  docker exec postgres sh -c 'exec psql -X -q -v ON_ERROR_STOP=1 -U "${POSTGRES_USER:-postgres}" -d jobpilot "$@"' sh "$@"
}
local_jobpilot -c "SELECT current_database(), version();"
local_jobpilot -c "SELECT (SELECT count(*) FROM users) AS accounts,
  (SELECT count(*) FROM jobs) AS jobs, (SELECT count(*) FROM applications) AS applications,
  (SELECT count(*) FROM cvs) AS cvs;"
docker exec postgres sh -c 'exec pg_dump -U "${POSTGRES_USER:-postgres}" -d jobpilot -Fc --no-owner --no-privileges --exclude-table-data=public.registration_invites --exclude-table-data=public.auth_attempts' > "$MOVE/jobpilot.dump"
docker exec -i postgres pg_restore -l < "$MOVE/jobpilot.dump" > "$MOVE/archive-list.txt"
grep 'TABLE DATA' "$MOVE/archive-list.txt"
```

Stop on any error. Keep the export private. Confirm the archive includes the account, application and job tables. Outstanding invitations and temporary login counters are intentionally omitted.

```bash
neon_client pg_restore -W --exit-on-error --single-transaction --no-owner \
  --no-privileges --no-tablespaces -d "$NEON_DB" /transfer/jobpilot.dump
```

This [restores](https://www.postgresql.org/docs/17/app-pgrestore.html) both schema and rows. Do not also apply `schema.sql`, `db:import` or the already-installed access upgrade. If a restore fails, inspect the first error, verify the target and use a new empty target before retrying. Never use `--clean` against a live database.

## 3. Preserve PDF links when moving existing data

### Preferred for Neon · Store PDF contents in PostgreSQL

**If the migration has already been verified, skip to section 4.** A populated `cv_files` table with matching references means the upload is complete. Do not run both methods or change paths a second time.

For an initial migration, restore the Docker database into Neon first. The helper uses container `postgres`, database `jobpilot` and the direct Neon owner URL in `.env`. Stop writes to both databases for the migration. Ensure the source database is trusted and the referenced PDFs belong to the correct accounts. On your Mac, run from the project root:

```bash
node scripts/neon-cvs.mjs --stage
```

Staging copies files into private, Git-ignored `data/neon-cv-transfer/` and checks that every account, CV and application link matches. Inspect `mapping.json` privately. Only proceed if the listed files are intended for this database.

```bash
node scripts/neon-cvs.mjs --apply
node scripts/neon-cvs.mjs --verify
```

The upload writes PDF bytes, updates the two kinds of references and checks all bytes inside a transaction. The follow-up check uses a read-only transaction. Both checks expect the same snapshot of links. After the app starts adding new records, use the following read-only query on Neon as the operator for an ongoing check. Expect zero missing references.

```sql
WITH refs AS (
  SELECT user_id, file_path AS path FROM cvs
  UNION ALL
  SELECT user_id, d->>'path' FROM applications
  CROSS JOIN LATERAL jsonb_array_elements(documents_json::jsonb) d
  WHERE d->>'type'='cv'
)
SELECT (SELECT count(*) FROM cv_files) AS stored_pdfs,
       count(*) AS total_links, count(*) FILTER (WHERE f.file_path IS NULL) AS missing
FROM refs r LEFT JOIN cv_files f ON f.user_id=r.user_id AND f.file_path=r.path;
```

Set `CV_STORAGE=postgres` and `DATABASE_SSL=true` on the production app. Use `sslmode=verify-full&channel_binding=require` in the Neon URL. The runtime role needs SELECT and INSERT on `cv_files`. The app retrieves the signed-in account’s PDF on demand and writes a private copy under `CV_DIR`. The default Docker path is `/app/data/cvs/<user-id>/<file-id>.pdf`. The cache may start empty. Skip the file transfer in section 7. Database backups now include PDF contents. Keep the staging folder secure and remove redundant copies after verifying external backups.

For Docker development using a different database, keep its local settings together in `.env.local` with `CV_STORAGE=local` and the appropriate local TLS setting. Do not deploy the Mac environment files. A separate production environment uses the restricted role from section 4.

### Alternative · Store files on a VPS only

Follow this alternative only for a filesystem-only installation. Set `CV_STORAGE=local` in section 6. Do not use it after the PostgreSQL PDF migration.

The two places that use absolute paths are `cvs.file_path` and the CV entries in `applications.documents_json`. Old application records can refer to files no longer listed under Settings. Run the following in the same **Mac** terminal. It generates an account-specific file map from local PostgreSQL. Read the list privately and check every source before copying anything. Do not regenerate this mapping after copying the files.

```bash
local_jobpilot -c "COPY (
  WITH refs AS (
    SELECT user_id, file_path AS old_path FROM cvs
    UNION
    SELECT a.user_id, d->>'path' FROM applications a
    CROSS JOIN LATERAL jsonb_array_elements(coalesce(a.documents_json::jsonb,'[]'::jsonb)) d
    WHERE d->>'type' = 'cv' AND d->>'path' IS NOT NULL
  )
  SELECT user_id,old_path,gen_random_uuid() AS file_id FROM refs ORDER BY user_id,old_path
) TO STDOUT WITH (FORMAT csv, HEADER true)" > "$MOVE/paths.csv"
cat "$MOVE/paths.csv"
```

Confirm the paths refer to the correct PDFs for these accounts. This next block checks for regular PDF files under your Mac home directory, rejects symlinks, then copies the reviewed files to per-account folders under the private staging directory. It does not send anything over the network. If a file is missing, find the correct original first. Do not substitute a newer CV for a historical attachment.

```bash
python3 - "$MOVE" <<'PY'
import csv, pathlib, shutil, sys, uuid
root = pathlib.Path(sys.argv[1])
home = pathlib.Path.home().resolve()
with (root / "paths.csv").open(newline="") as stream:
    rows = list(csv.DictReader(stream))
for row in rows:
    source = pathlib.Path(row["old_path"])
    if not source.is_absolute() or source.resolve() != source or home not in source.parents:
        raise ValueError("Review the path manually")
    if not source.is_file() or source.suffix.lower() != ".pdf":
        raise ValueError("Missing or unexpected file")
    with source.open("rb") as stream:
        if b"%PDF-" not in stream.read(1024):
            raise ValueError("Check PDF format")
    folder = root / "cvs" / str(uuid.UUID(row["user_id"]))
    folder.mkdir(mode=0o700, parents=True, exist_ok=True)
    target = folder / (str(uuid.UUID(row["file_id"])) + ".pdf")
    with source.open("rb") as src, target.open("xb") as dst:
        shutil.copyfileobj(src, dst)
    target.chmod(0o600)
print("Staged PDF references", len(rows))
PY
```

Create a transaction script locally. It will update only the **new Neon copy**. It preserves CV snapshot text, other JSON fields and attachment order. A remaining unmapped CV path aborts the transaction.

```bash
cat > "$MOVE/paths.sql" <<'SQL'
BEGIN;
CREATE TEMP TABLE pdf_map (
  user_id uuid, old_path text, file_id uuid NOT NULL UNIQUE,
  PRIMARY KEY (user_id,old_path)
) ON COMMIT DROP;
\copy pdf_map FROM '/transfer/paths.csv' WITH (FORMAT csv, HEADER true)
CREATE TEMP VIEW paths AS
SELECT user_id,old_path,'/app/data/cvs/' || user_id || '/' || file_id || '.pdf' AS new_path FROM pdf_map;

UPDATE cvs c SET file_path=p.new_path
FROM paths p WHERE c.user_id=p.user_id AND c.file_path=p.old_path;

WITH rebuilt AS (
  SELECT a.id, jsonb_agg(
    CASE WHEN p.new_path IS NULL THEN item
      ELSE jsonb_set(item,'{path}',to_jsonb(p.new_path)) END ORDER BY pos
  ) AS docs
  FROM applications a
  CROSS JOIN LATERAL jsonb_array_elements(a.documents_json::jsonb) WITH ORDINALITY AS d(item,pos)
  LEFT JOIN paths p ON a.user_id=p.user_id AND item->>'type'='cv' AND item->>'path'=p.old_path
  GROUP BY a.id HAVING count(p.new_path)>0
)
UPDATE applications a SET documents_json=r.docs::text FROM rebuilt r WHERE a.id=r.id;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM cvs c WHERE NOT EXISTS (
      SELECT 1 FROM paths p WHERE p.user_id=c.user_id AND p.new_path=c.file_path)
  ) OR EXISTS (
    SELECT 1 FROM applications a CROSS JOIN LATERAL jsonb_array_elements(a.documents_json::jsonb) d
    WHERE d->>'type'='cv' AND d->>'path' IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM paths p WHERE p.user_id=a.user_id AND p.new_path=d->>'path')
  ) THEN RAISE EXCEPTION 'Unmapped CV path, rolling back'; END IF;
END $$;
DROP VIEW paths;
COMMIT;
SQL
neon_client psql -X -W -v ON_ERROR_STOP=1 -f /transfer/paths.sql
```

The Mac paths and files stay unchanged. Keep `paths.csv` private and transfer only the staged `cvs/` directory in section 7.

## 4. Verify data and separate database privileges

```bash
neon_client psql -X -W -v ON_ERROR_STOP=1
```

At the **Neon psql prompt**, run the following. Compare counts to the Mac export. A fresh database should be empty. Create the role via SQL to avoid default console admin privileges, as described in [Neon role management](https://neon.com/docs/manage/roles).

```sql
SELECT current_database(), current_user,
  (SELECT count(*) FROM users) AS accounts,
  (SELECT count(*) FROM jobs) AS jobs,
  (SELECT count(*) FROM applications) AS applications,
  (SELECT count(*) FROM cvs) AS cvs;
CREATE ROLE jobpilot_runtime LOGIN;
\password jobpilot_runtime
\i /transfer/runtime-grants.sql
SELECT rolname, rolsuper, rolbypassrls FROM pg_roles WHERE rolname='jobpilot_runtime';
\q
```

Use a new long random runtime password. A 64-character hexadecimal password is convenient for a URL. Both role flags should be false. The app uses this role. Keep the owner credentials separate for upgrades and issuing invitations. If the role already exists, confirm its privileges and ownership before using it. Pick the same direct endpoint for the app. A single app instance already maintains a small connection pool.

## 5. Prepare a private app server

Example using [Hetzner Cloud](https://docs.hetzner.com/cloud/servers/getting-started/creating-a-server/). Any equivalent always-on Linux server works. Creating a server and using Neon can incur charges.

1. Choose **Servers → Add server**, an EU location close to the database, an x86-64 Ubuntu 24.04 image, public IPv4 and your SSH public key. I would start with 2 vCPU and 4 GB RAM for one user. Monitor memory during builds and PDF generation.
2. In the provider firewall allow inbound SSH on TCP 22 only from your admin IP. Allow TCP 80 and 443 for Caddy. Deny other unsolicited inbound traffic, including 3000 and 5432, for both IPv4 and IPv6. Allow outbound HTTPS and PostgreSQL to Neon. Apply the firewall to the server. Check [Docker's port publishing behaviour](https://docs.docker.com/engine/network/port-publishing/).
3. In your domain provider's DNS, add an A record for `jobs` pointing to the server IPv4. Use DNS only for initial setup. Add AAAA only if IPv6 points to the same working server. Check `dig +short jobs.example.com` on your Mac. Use your actual domain throughout.
4. Sign in with SSH and verify the host fingerprint. Use a non-root account with sudo, called `deploy` below. If the provider gave you only a root login with your SSH key, create the account first, then test a second SSH session before closing the original one.

```bash
# Only on a new server as root, if deploy does not exist
adduser deploy
usermod -aG sudo deploy
install -d -m 700 -o deploy -g deploy /home/deploy/.ssh
install -m 600 -o deploy -g deploy /root/.ssh/authorized_keys /home/deploy/.ssh/authorized_keys
```

As **deploy on the server**, follow the [official Docker Engine Ubuntu instructions](https://docs.docker.com/engine/install/ubuntu/) if Docker is missing. For a clean Ubuntu 24.04 host the repository installation is:

```bash
sudo apt-get update
sudo apt-get install -y ca-certificates curl rsync openssl
sudo install -m 0755 -d /etc/apt/keyrings
sudo curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
sudo chmod a+r /etc/apt/keyrings/docker.asc
echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu noble stable" | sudo tee /etc/apt/sources.list.d/docker.list >/dev/null
sudo apt-get update
sudo apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
sudo systemctl enable --now docker
sudo docker compose version
mkdir -m 700 ~/jobpilot ~/jobpilot-incoming
```

## 6. Transfer code and configure production

### Mac terminal

The working tree includes source files that may not be committed. Use this explicit list from the project root for the first transfer. It leaves out local credentials, backups, SQLite, PDFs, Git history, caches and dependencies. For subsequent releases use a reviewed private Git commit or a new staging directory. Never sync the whole project directory blindly.

```bash
SERVER='deploy@YOUR_SERVER_IP'
rsync -az src scripts public package.json package-lock.json tsconfig.json next.config.ts \
  Dockerfile docker-compose.yml Caddyfile .dockerignore "$SERVER:jobpilot/"
```

### Server terminal

```bash
cd ~/jobpilot
umask 077
printf '%s\n' 'DOMAIN=jobs.example.com' > .env
```

Replace the example domain in `.env`. Keep the hostname free of a scheme or trailing slash. Review the Node version and database TLS settings in the uploaded copy before building.

- The Dockerfile and CI use Node 24. Review [Node release support](https://nodejs.org/en/about/previous-releases) before deploying.
- The app and database scripts use verified TLS with `DATABASE_SSL=true`. Keep that flag set for Neon. See [Neon TLS guidance](https://neon.com/docs/connect/connect-securely).

```bash
grep '^FROM' Dockerfile
grep -n 'ssl:' src/server/pg.ts scripts/upgrade.mjs scripts/invite.mjs
```

Create the environment file **once**. Subsequent deployments should reuse it. Do not copy the development secrets. The Compose file uses `.env` for `DOMAIN` and [loads `.env.production` into the app](https://docs.docker.com/compose/how-tos/environment-variables/set-environment-variables/).

```bash
if [ ! -e .env.production ]; then
  printf 'AUTH_SECRET=%s\n' "$(openssl rand -hex 32)" > .env.production
  chmod 600 .env.production
fi
nano .env.production
```

Keep the generated `AUTH_SECRET`. Add these lines, replacing the host, database name, password and app URL. Use the runtime login from section 4 and its hex password. If using a different password, URL-encode special characters.

```dotenv
DATABASE_URL=postgresql://jobpilot_runtime:REPLACE_PASSWORD@REPLACE_DIRECT_HOST:5432/neondb?sslmode=verify-full
DATABASE_SSL=true
APP_URL=https://jobs.example.com
REGISTRATION_MODE=closed
AUTOMATION_MODE=manual
ENABLE_BROWSER_SUBMISSION=false
DISABLE_SCHEDULER=true
DISABLE_BUILTIN_BACKUPS=true
CV_STORAGE=postgres
CV_DIR=/app/data/cvs
TZ=Europe/Stockholm
```

Existing users can sign in with registration closed. For an empty installation see section 8 for the first account. Leave `INSECURE_COOKIES` and `JOBPILOT_ALLOW_PRIVATE_URLS` unset. Saved per-user automation settings take precedence over the default mode. Keep the two separate safety switches for submission and scheduling off during validation. Set up verified managed or external backups before accepting real traffic. The restricted account cannot run a complete database dump.

### Add a private gate before exposing the app

The provided Caddyfile currently sends all traffic to Next.js. Protect the private instance with an additional [Caddy access gate](https://caddyserver.com/docs/caddyfile/directives/basic_auth) or an equivalent private network. Use a different password from JobPilot and Neon. Generate a hash interactively and paste only the hash into the file.

```bash
sudo docker run --rm -it caddy:2 caddy hash-password
nano Caddyfile
```

```caddyfile
{$DOMAIN} {
    encode gzip
    basic_auth {
        operator PASTE_HASH_HERE
    }
    reverse_proxy app:3000 {
        header_up -Authorization
    }
}
```

Keep this server-specific file private and do not overwrite it on later uploads. For multiple users give each authorised person their own access gate entry. Caddy manages [HTTPS certificates and renewals](https://caddyserver.com/docs/automatic-https) when DNS and ports are correct.

```bash
sudo docker compose config --quiet
sudo docker compose run --rm --no-deps caddy caddy validate --config /etc/caddy/Caddyfile
sudo docker compose build --pull app
```

Check for errors before continuing. Avoid sharing the output of a full `docker compose config` because it may display secrets.

## 7. Transfer the PDFs and start the app

Skip both PDF copy commands for PostgreSQL storage or a fresh database. Go directly to `sudo docker compose up -d app` below. **Mac terminal**, after reviewing the staged files:

```bash
find "$MOVE/cvs" -type f -name '*.pdf' | wc -l
rsync -az "$MOVE/cvs/" "$SERVER:jobpilot-incoming/cvs/"
```

**Server terminal**, from `~/jobpilot`. The app uses a Compose named volume, so copying files into the source directory will not populate it. Use a one-off container with a read-only input directory. This is a first-time import and refuses to overwrite an existing CV folder.

```bash
sudo docker compose run --rm --no-deps --user root \
  -v "$HOME/jobpilot-incoming/cvs:/incoming:ro" app sh -ec '
  test ! -e /app/data/cvs
  mkdir -m 700 /app/data/cvs
  cp -R /incoming/. /app/data/cvs/
  chown -R node:node /app/data/cvs
  find /app/data/cvs -type d -exec chmod 700 {} +
  find /app/data/cvs -type f -exec chmod 600 {} +
  find /app/data/cvs -type f -name "*.pdf" | wc -l'
```

Match this count with the Mac count. Now start only the web app. Wait for startup before running the health check.

```bash
sudo docker compose up -d app
sudo docker compose ps
curl -fsS http://127.0.0.1:3000/api/health
```

Expect `{"status":"ok"}`. A 503 indicates a configuration, access, permission, schema or connectivity problem. Check `sudo docker compose logs --tail=80 app` privately. Verify the direct endpoint, password, database, TLS, grants and a stable production secret. Do not switch to the owner login to get around a permissions error.

Check file readability as the app user. An empty cache is normal with PostgreSQL storage. Use the query in section 3 to verify stored PDFs. The following counts distinct PDF paths and prints no filenames:

```bash
sudo docker compose exec -T app node -e '
const fs = require("node:fs");
const root = "/app/data/cvs";
const files = fs.existsSync(root) ? fs.readdirSync(root,{recursive:true}).filter(x=>x.endsWith(".pdf")) : [];
for(const f of files) fs.accessSync(root+"/"+f,fs.constants.R_OK);
console.log("Readable PDFs",files.length);
'
sudo docker compose up -d caddy
sudo docker compose ps
```

From your Mac, once DNS resolves, check the gate. The first request should return 401. The second prompts for the Caddy password and should return the health JSON.

```bash
curl -sS -o /dev/null -w '%{http_code}\n' https://jobs.example.com/api/health
curl -fsS -u operator https://jobs.example.com/api/health
```

## 8. First login and release checks

**Existing data** — Visit the site in a new private browser window, pass the Caddy gate and use an existing JobPilot account. A fresh production session secret means you need to sign in again. Account passwords are preserved.

**Empty database** — Set `REGISTRATION_MODE=invite` in the server's `.env.production`, then run `sudo docker compose up -d --force-recreate app`. Generate the invitation **on the Mac** using your Neon owner session. This avoids installing an operator password on the web server. The following uses the same random-code and digest format as the current `scripts/invite.mjs`.

```bash
# Mac, in the same terminal as section 2
INVITE="$(openssl rand -base64 32 | tr '+/' '-_' | tr -d '=')"
printf 'Save this invitation code privately %s\n' "$INVITE"
DIGEST="$(printf %s "$INVITE" | openssl dgst -sha256 -r | awk '{print $1}')"
neon_client psql -X -W -v ON_ERROR_STOP=1 -c \
  "INSERT INTO registration_invites(email,token_hash,expires_at)
   VALUES ('replace-me@example.org','$DIGEST',now()+interval '48 hours')
   ON CONFLICT(email) DO UPDATE SET token_hash=excluded.token_hash,expires_at=excluded.expires_at"
unset INVITE DIGEST
```

Replace the sample email with the intended lowercase email before running that command. Open `/register` with that email and invitation within 48 hours. After registration you can switch back to `closed` and recreate the app. No email is sent.

### Validate before relying on it

- Sign out and sign back in. Check that the expected profile, jobs, applications, recruiter contacts and interview history are present. The dashboard shows only the signed-in account. The SQL counts cover all accounts.
- Open **Jobs → Compare requirements**, **Applications** and **Insights**. Check a previous application and its selected CV. Create a test CV and publish a PDF to verify Chromium and storage. No application submission is needed.
- Restart the app with `sudo docker compose restart app`. Confirm that sign-in and the new PDF still work. Check **Settings → Automation** for every account before turning on scheduled runs.
- Keep the original local database stopped for writes or use it only as a separate development environment. Keep real submission disabled on both installations. The current Mac settings may have browser submission enabled.
- Add optional AI and mail settings only after this works. For Gmail register `https://jobs.example.com/api/mail/gmail`. For Outlook register `https://jobs.example.com/api/mail/outlook`. The values must use the same domain as `APP_URL`. See [the integration notes](DEPLOY.md#optional-mailbox-checks). Recreate the app after editing the environment file.
- To enable scheduled work set `DISABLE_SCHEDULER=false` on one instance only, then recreate the app. Check Neon usage and server logs. Keep automatic submission off until separately reviewed.

## 9. Backups, updates and rollback

- Confirm Neon restore history and take periodic independent database backups using an authorised connection. For filesystem storage, back up the CV volume separately. For PostgreSQL storage, ensure backups include `cv_files`. Store both encrypted off the VPS, with restricted access. Test a restore into an isolated database and volume before you depend on them.
- To take a CV archive on the server, use a protected directory and check that the command succeeds before transferring the archive. The archive is unencrypted until you encrypt it.

```bash
umask 077
sudo docker compose exec -T app tar -C /app/data -czf - cvs > "$HOME/jobpilot-cvs-$(date -u +%Y%m%dT%H%M%SZ).tgz"
```

- For later releases, preserve `.env`, `.env.production`, the server's Caddyfile and the same Compose project directory. Keep the volume. Reapply the Node/TLS changes if replacing the uploaded sources. Build and test a versioned release before switching. Never run `docker compose down -v` on the live stack.
- For an environment-only change use `sudo docker compose up -d --force-recreate app`. For source changes use `sudo docker compose up -d --build app`. Verify health and sign-in after changes.
- If the initial cutover fails **before new writes**, stop the new stack with `sudo docker compose stop` and restart the original local app using its original environment. If production already has new writes, pause both, make fresh backups and reconcile those records before switching. The two databases do not merge on their own.
- Once verified, protect or remove redundant transfer files, including the private Mac staging directory and the VPS incoming folder. Retain recovery copies according to your backup policy. Do not delete the original Docker volume as part of this migration.

