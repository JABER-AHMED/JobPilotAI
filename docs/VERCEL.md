# JobPilot AI on Vercel and Neon

One Next.js project serves the website, server actions and API routes. Neon stores the account data and private PDFs. The personal deployment needs no Render service or VPS. Monitor [Vercel Hobby usage](https://vercel.com/docs/plans/hobby) and [Neon usage](https://neon.com/docs/introduction/plans). A public portfolio demo can run without any AI API calls.

## 1. Prepare private configuration

If `.env.vercel.local` already exists, run `npm run vercel:verify` and skip creation. Keep the file private and out of Git. The verifier checks the restricted login, row security and visibility without an account context. A successful response does not test your password or every CV attachment.

For a **new deployment only**, first finish [the database and PDF migration](NEON_DEPLOYMENT.md). Use the direct Neon schema owner URL in the ignored `.env` file with TLS verification. Run the following from the project directory on macOS or Linux using Node 24 or 26.

```bash
node scripts/vercel-runtime.mjs --create
npm run vercel:verify
```

The script creates a SQL login named `jobpilot_runtime`, applies [runtime grants](../src/server/runtime-grants.sql) and writes fresh authentication and cron secrets plus a [pooled Neon URL](https://neon.com/docs/connect/connection-pooling) to a new owner-readable `.env.vercel.local`. It refuses to overwrite a file or change an existing role. Keep a secure backup in a password manager. Losing this file requires recovering or rotating credentials. Use the direct owner for migrations and backups only. Never run schema creation against an existing populated database.

## 2. Configure one Vercel project

1. Review the Git changes and push the intended app files to your own repository. Keep `.env*`, the data directory, PDFs and database dumps private. Use a private repository if the project contains personal information. Ensure the new scripts, migrations, Next.js routes and lockfile are included.
2. In [Vercel](https://vercel.com/new), import the repository, or select the existing project connected to this repository. Choose Next.js, repository root, Node.js 24.x and the default npm build. Keep system environment variables exposed so `VERCEL=1` is available. The included [configuration](../vercel.json) targets Frankfurt near the EU Central Neon endpoint. Adjust the region if you move the database.
3. In the project's [Environment Variables](https://vercel.com/docs/environment-variables), enter the values from `.env.vercel.local` for **Production only**. Paste the individual values without surrounding quotes. Never prefix secrets with `NEXT_PUBLIC_`. Do not upload the developer's `.env` or `.env.local`. Keep preview deployments separate from the production database. The static demo works without database access.
4. For public signup, set `REGISTRATION_MODE=open` in Production. The login page will link to the form at `/register`. A fresh runtime file starts with `closed`, which hides that link. Choose `invite` to require an [invitation code](DEPLOY.md). Existing accounts can sign in in all three modes. Keep manual mode enabled and AI, cron discovery and browser submission off for the first deployment.
5. Deploy the updated code and redeploy after changing variables. Verify `/api/health` returns HTTP 200 and `{"status":"ok"}`. A 503 indicates missing configuration, schema, privileges or connectivity. Check the runtime role, `DATABASE_SSL=true`, `sslmode=verify-full`, `CV_STORAGE=postgres` and a long random `AUTH_SECRET`. If you receive an HTML 500 page, inspect the Vercel runtime logs for the failing request. Keep credentials private.
6. In a private browser, check `/demo` and confirm `/jobs` redirects to sign-in. After signing in, compare job and application counts, open a CV, download a test PDF and publish a test copy. Verify a previously migrated attachment before relying on it. Share only the demo URL with recruiters.

Public registration allows anyone with the URL to create an account. There is no email ownership verification. Vercel signups have a five-attempt limit per 15 minutes per email and, when the [Vercel client address header](https://vercel.com/docs/headers/request-headers#x-vercel-forwarded-for) is available, per address. AI quotas apply separately to each account. Keep paid AI off unless you have configured an appropriate provider budget.

## 3. Optional scheduled discovery

The [cron configuration](https://vercel.com/docs/cron-jobs/usage-and-pricing) requests one invocation in the 08:00 UTC hour. Vercel supplies [bearer authentication](https://vercel.com/docs/cron-jobs/manage-cron-jobs) using `CRON_SECRET`. An ordinary visit to `/api/cron/discovery` should return 401. An authorized request with discovery off returns “disabled”.

To opt in, set `CRON_ACCOUNT_EMAIL` to one existing account, set `ENABLE_DAILY_DISCOVERY=true`, keep the generated secret and redeploy. Configure skills, target roles, locations and sources in the app. Enable the daily schedule for that account. The weekdays switch and pause controls apply. On Vercel the cron schedule replaces the local start time. A database claim allows one scheduled attempt per UTC day. After a failed attempt, run discovery manually. Check the audit log for sampling or source errors.

Each hosted discovery checks up to four enabled sources, sampling up to twelve jobs per source. Cursors rotate between runs. Sampling can miss postings. The job starts no AI requests and submits no applications. Use **Jobs → For you** to review qualified roles without an existing application. Browser submission and local backup timers stay disabled on Vercel. Maintain an independent encrypted backup and test restoration.

## 4. Optional Anthropic access

Leave `AI_ENABLED=false` for local analysis and zero provider requests. `npm run ai:check` uses the developer's `.env.local` to check [model metadata](https://platform.claude.com/docs/en/api/models/retrieve). It sends no prompt and cannot confirm credit balance or generation quality.

If you accept API costs, set `ANTHROPIC_API_KEY`, `ANTHROPIC_MODEL`, `AI_ENABLED=true` and `AI_DAILY_LIMIT=5` on the server and redeploy. Keep `AI_AUTO_DRAFTS=false` for click-only use. Excerpts may contain personal information. Automatic drafts may include profile details. AI output needs human review. Keep permissions and spending limits under review in the provider console.

**Settings → AI usage** counts attempts per account per UTC day, including failures. It estimates standard Haiku 5.5 charges from reported input and output tokens using [published pricing](https://platform.claude.com/docs/en/about-claude/pricing). Provider invoices determine actual charges. The request limit still allows variable costs. Up to eight schema-checked structured responses can be reused by the same account that day. A digest covers the prompt, version and model. The cache stores output text that may include CV excerpts. It expires logically at UTC midnight and is replaced on the next write. Clear it manually in Settings. Plain application drafts are never cached here.

## Architecture and verification

```text
Public /demo  -> static output from fictional fixtures and the local matching engine
Signed-in app -> Next.js server actions and route handlers -> Neon pooled runtime login
                                                           -> transaction-local account ID + row security
                                                           -> private cv_files rows
CV builder    -> packaged Chromium -> PDF download or account-scoped publication
Vercel cron   -> bearer check -> daily claim -> discovery and local scoring
Opt-in AI     -> account quota and cache -> Anthropic -> output checks and local fallback
```

PDFs use ephemeral storage under `/tmp` when needed. The durable copy stays in Neon. Hosted uploads are limited to 4 MB to allow for [request overhead](https://vercel.com/docs/functions/limitations). Build checks reject private file references and missing browser assets. CI exercises the packaged browser on x64 Linux. Manual run locks remain process-local. Large backfills and continuous background work need a separate worker before scaling.

```bash
npm run lint
npm test
npm run build
npm run typecheck
npm run test:portal
```

These checks use disposable accounts and synthetic data. The test runner requires PostgreSQL tools and a local Playwright browser. The hosted PDF renderer still needs a smoke test after deployment.
