# JobPilot AI

JobPilot helps candidates search job boards, compare requirements with their experience, tailor a CV and follow applications through interviews and offers. It supports Swedish and English matching rules, optional AI drafts and human review.

Try the [interactive demo](http://localhost:3000/demo) after starting the app. It uses fictional roles, the real local matching engine and a reproducible evaluation. The [Vercel and Neon walkthrough](docs/VERCEL.md) covers deployment, credentials, PDF storage, scheduled discovery and optional AI spending controls.

## Local setup

Use Node.js 24 or 26, npm and PostgreSQL. The test runner also needs PostgreSQL server tools and Chromium.

1. Install dependencies with `npm ci` and `npx playwright-core install chromium chromium-headless-shell`.
2. Create a PostgreSQL database for the app. For a fresh local installation with a working PostgreSQL server, run `createdb jobpilot` followed by `psql -X -v ON_ERROR_STOP=1 -1 -d jobpilot -f src/server/schema.sql`. The schema is for an empty database. Do not apply it over an existing installation.
3. Set `DATABASE_URL` and a random `AUTH_SECRET` in the git-ignored `.env.local`. Generate the secret with `openssl rand -hex 32`. The [environment example](.env.production.example) lists optional settings. Keep browser submission disabled during setup.
4. Start with `npm run dev` and open [registration](http://localhost:3000/register). Existing users can [sign in](http://localhost:3000/login).

## Upgrading an existing PostgreSQL installation

Before starting this version, back up your database and verify the target of `DATABASE_URL`. Run `npm run db:upgrade` as the schema owner. This adds invitation and login limit tables plus indexes. Fresh installations already include them. Apply the [runtime grants](src/server/runtime-grants.sql) for a separate application role. See the [deployment guide](docs/DEPLOY.md) for role setup and invitations.

## Try a complete workflow

- In **Settings → Application Profile**, add your contact details, real skills, languages and experience. Set target roles, locations, sources and limits in **Automation & Limits**. Approval is the default unless overridden by configuration.
- Create a master document in **CV Builder**. Include existing achievements and projects. You can also upload a PDF up to 5 MB in **Settings → CVs** for attachment. Uploaded PDFs are not editable master documents.
- In **Jobs**, run discovery or add a listing manually. Search by company, location or skill, save interesting jobs and open the score explanation. **Preview score changes** checks eligible listings against saved preferences. Saving the profile or automation settings refreshes them automatically.
- Pick a base CV and choose **Tailor a copy**. JobPilot reorders existing skills, bullets and projects. Review the copy, then select **Use for applications** to publish a PDF.
- For supported direct Lever and Greenhouse forms, use [Apply with AI](docs/ASSISTED_APPLY.md). Your Mac inspects the form and waits for your approval before filling and sending.
- In **Applications**, prepare qualified jobs, choose the published version and check the cover letter. Apply directly with the employer and use **Already applied?** to confirm. This records the submission without sending anything.
- Log recruitment stages as you progress. The dashboard counts each confirmed application once. The interview rate uses recorded screening, technical or final interviews divided by confirmed applications. Uncertain submissions are excluded until verified. Open **Insights** to compare conversion by job source, submission month, match score and CV version.

## Personalisation and recruiter tools

Use **Compare requirements** in Jobs, **Suggest edits** in a tailored copy and **Interview practice** on a confirmed application. These tools run locally and offer optional AI analysis when configured. The **Network** page manages [Greenhouse](https://developers.greenhouse.io/job-board.html) and [Lever](https://github.com/lever/postings-api) watchlists, recruiter reminders and optional read-only Gmail and Outlook imports.

See the [walkthrough](docs/USER_GUIDE.md#personalised-job-search) and [mailbox setup and data retention notes](docs/DEPLOY.md#optional-mailbox-checks).

## Importing a legacy SQLite installation

Back up the source and destination first. Set `MIGRATION_USER_EMAIL` and `MIGRATION_USER_PASSWORD` for a **new account** in your environment. Use a unique password. With the PostgreSQL schema installed, run `npm run db:import`. The importer opens `data/jobpilot.db` read-only by default and accepts a different `SQLITE_PATH`. It remaps linked records inside one PostgreSQL transaction and refuses to replace an existing account. It preserves CV paths and does not copy files. Re-upload or republish any missing files and verify saved automation preferences before enabling submissions.

## Verification

| Command | Purpose |
| --- | --- |
| `npm run test:matching` | Run the labelled English and Swedish matching benchmark without a database |
| `npm run lint` | ESLint |
| `npm run typecheck` | TypeScript after Next generates route types |
| `npm test` | Unit, migration, account isolation, database and browser fixture tests |
| `npm run build` | Production build |
| `npm run test:portal` | After building, exercise registration through interview tracking in Chromium |
| `npm run vercel:verify` | Verify restricted Neon access using the private runtime file |
| `npm run ai:check` | Check Anthropic model metadata without requesting generation |

The test harness creates its own temporary PostgreSQL cluster on loopback. Run it as a non-root user with `postgres`, `initdb`, `pg_ctl`, `psql` and `pg_dump` on PATH or set `PG_BIN` to their directory. Tests do not use your configured database.

## Operating boundaries

- `ENABLE_BROWSER_SUBMISSION` must equal `true` for live browser submission. Leave it off unless you have checked the destination and are comfortable with the workflow. Only simple single-page forms are supported. Live employer submission is unverified.
- AI requests require `AI_ENABLED=true`, `ANTHROPIC_API_KEY` and `ANTHROPIC_MODEL`. Set `AI_ACCOUNT_ID` for Vercel or public signup, then opt in under **Settings → AI usage** with a positive daily request limit. See [AI activation](docs/VERCEL.md#4-optional-anthropic-access). Automatic drafting additionally requires `AI_AUTO_DRAFTS=true`. The default uses local tools. Matching rules and output checks can miss requirements or factual errors. Review before sending.
- Set `DISABLE_SCHEDULER=true` to stop scheduled runs and built-in backups. Use one scheduler instance. `JOBPILOT_ALLOW_PRIVATE_URLS` is for isolated fixtures only.
- Development defaults to open registration. Production defaults to invitations. Issue a private, email-specific code with `npm run invite -- candidate@example.org` using an operator database connection. Keep deployments private until the [remaining work](TECHNICAL_DEBT.md) is addressed.

See the [user guide](docs/USER_GUIDE.md), [developer guide](docs/DEVELOPER.md) and [deployment notes](docs/DEPLOY.md).
