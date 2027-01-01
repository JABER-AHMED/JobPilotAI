# Private deployment

For a complete Mac-to-server walkthrough, see [Move local PostgreSQL and CV files to Neon and a private Docker server](NEON_DEPLOYMENT.md). It includes a separate path for starting with an empty database.

JobPilot requires a PostgreSQL server reachable from the application container, a persistent volume for CVs and backups, and a private HTTPS endpoint. The supplied Compose file includes Caddy and the application. Provision PostgreSQL separately. Keep the deployment private and restrict access at the network or reverse proxy.

## Configure

1. Initialise an empty PostgreSQL database with `psql -X -v ON_ERROR_STOP=1 -1 -d "$DATABASE_URL" -f src/server/schema.sql`. For existing PostgreSQL installations, back up the database, stop application traffic and run `npm run db:upgrade` as the schema owner. This applies [001-access.sql](../src/server/migrations/001-access.sql), [002-cv-files.sql](../src/server/migrations/002-cv-files.sql) and [003-job-publication.sql](../src/server/migrations/003-job-publication.sql) in one transaction. It can be rerun. Both npm database commands and the invitation command read the shell environment, falling back to `.env.local`. Check the target before running them.
2. Create a dedicated login with `CREATE ROLE jobpilot_runtime LOGIN NOSUPERUSER NOBYPASSRLS` and set a password privately with `\password jobpilot_runtime` in psql. Run `psql -X -v ON_ERROR_STOP=1 -1 -d "$DATABASE_URL" -f src/server/runtime-grants.sql` as the schema owner. If using another role name, adapt the grants. Keep schema ownership and invitation issuance separate from the web process.
3. Copy `.env.production.example` to `.env.production`. Set the runtime `DATABASE_URL` with a host reachable **inside the container**. Generate `AUTH_SECRET` with `openssl rand -hex 32` (minimum 32 bytes in production) and configure TLS for the database connection as appropriate. Leave browser submission off. Set `TZ=Europe/Stockholm` if desired.
4. Set `DOMAIN` for Caddy in the Compose environment. Run `docker compose up -d --build` and inspect `docker compose ps` and `docker compose logs app`. Check `/api/health`. It returns 503 for invalid authentication settings, unavailable access tables or missing authentication permissions.
5. Issue an invitation as described below, register via HTTPS and configure your profile. Publish CVs in the builder or upload PDFs under Settings. Keep the volume mounted at `/app/data` when updating containers.

## Account access

Production defaults to `REGISTRATION_MODE=invite`. Choose `closed` to stop new registrations or `open` to allow signups without codes. Existing accounts can sign in in all three modes. Development defaults to `open`. Changes take effect after restart.

From a trusted terminal with an operator connection, run `npm run invite -- candidate@example.org`. The operator needs SELECT on users and SELECT, INSERT, UPDATE and DELETE on registration_invites. The command displays a code once and sends no email. Share it privately with the intended recipient. Enter it at `/register` with the invited email within 48 hours. Issuing another code for the same address invalidates the first. The server stores a digest and consumes the invitation inside the account creation transaction.

Sign-in and registration each have a separate five-attempt limit per email in a 15-minute window. A successful request clears its counter. PostgreSQL stores the counters across restarts. Apply request limits at your reverse proxy as well to cover traffic across many addresses.

## Operations

Use one scheduler instance. Each minute it checks account schedules using server time. Set `DISABLE_SCHEDULER=true` on additional instances. The scheduler attempts a daily SQL dump after 02:00 and retains the latest 14 files in `/app/data/backups`. Ensure the installed `pg_dump` supports your PostgreSQL server version and the backup connection has permission to read all intended rows. The restricted runtime role cannot dump all users’ rows. Use managed backups or a separate authorised backup job, and verify it independently. Once external backups are confirmed, set `DISABLE_BUILTIN_BACKUPS=true` to skip the built-in dump and keep scheduled discovery running. Check logs for failures.

Copy encrypted database backups and CV storage off the host. Database dumps contain account details, CV text, invitation digests and file paths. For `CV_STORAGE=local`, store PDF files separately. With `CV_STORAGE=postgres`, the database also contains the private PDF bytes. Verify that backups include `cv_files`. Deleting a CV listing does not remove its stored PDF or private cache copy. Historical applications may still reference it. Validate restoration into a new empty database using `psql -X -v ON_ERROR_STOP=1 -d "$RESTORE_URL" -f backup.sql`, then restore CV files at their previous paths. Keep submissions disabled throughout verification.

Review [known limits](../TECHNICAL_DEBT.md) before considering public hosting.

## Optional mailbox checks

Set `APP_URL` to the exact public HTTPS origin with no trailing slash. Local development can use `http://localhost:3000`. Set a strong random `AUTH_SECRET` and keep provider secrets on the server. Configure either or both integrations.

| Provider | Web callback path under APP_URL | Environment variables | Delegated scope |
| --- | --- | --- | --- |
| Gmail | `/api/mail/gmail` | `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | `https://www.googleapis.com/auth/gmail.metadata` |
| Outlook | `/api/mail/outlook` | `MICROSOFT_CLIENT_ID`, `MICROSOFT_CLIENT_SECRET` | `https://graph.microsoft.com/Mail.ReadBasic` |

For Gmail, enable the Gmail API, configure the [Google web client and consent screen](https://developers.google.com/identity/protocols/oauth2/web-server) and add test users where required. For Outlook, create a [Microsoft web application](https://learn.microsoft.com/en-us/entra/identity-platform/v2-oauth2-auth-code-flow) supporting personal and organisational accounts. Register the full callback URL with the provider. Restart the server. Verify **Network → Application replies** with a test mailbox before wider use. Ensure the proxy preserves the public origin and avoid logging OAuth query strings.

Each check requests up to 20 inbox messages using [Gmail metadata](https://developers.google.com/workspace/gmail/api/reference/rest/v1/users.messages/get) or [Microsoft Graph](https://learn.microsoft.com/en-us/graph/api/user-list-messages?view=graph-rest-1.0). Tokens are used during the callback only. Matched subject excerpts, dates, application IDs and stage suggestions are held in a size-limited encrypted HTTP-only cookie for up to ten minutes. The app does not fetch message bodies or send mail. A provider may retain the user's consent until revoked in their account settings.

## AI and document retention

Set `AI_ENABLED=true`, `ANTHROPIC_API_KEY` and `ANTHROPIC_MODEL` for AI comparison, editing and practice. On open registration or Vercel, set `AI_ACCOUNT_ID` to your own ID from Settings. Then choose a positive daily request limit in **Settings → AI usage**. See [budget controls](VERCEL.md#4-optional-anthropic-access). These buttons transmit posting and candidate excerpts. Filtering removes some contact information but does not anonymise CVs. Local checks remain available. Application preparation uses the provider only with `AI_AUTO_DRAFTS=true`. Review usage in Settings. CV text selected for applications is retained in the application record, including after deleting the source CV. Protect database backups accordingly.
