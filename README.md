# JobPilot AI

An autonomous-but-safe job application agent. It finds jobs, scores them against your criteria, prepares truthful applications, submits the ones that are safe to submit, and sends everything else to a human review queue. Every action is logged.

- **Non-technical overview:** [docs/OVERVIEW.md](docs/OVERVIEW.md)
- **User guide (how to use the app):** [docs/USER_GUIDE.md](docs/USER_GUIDE.md)
- **Developer docs (architecture, internals):** [docs/DEVELOPER.md](docs/DEVELOPER.md)
- **Deploying to a server (Docker, HTTPS, backups):** [docs/DEPLOY.md](docs/DEPLOY.md)
- **Known limitations / deferred work:** [TECHNICAL_DEBT.md](TECHNICAL_DEBT.md)

## Quick start

Requirements: **Node.js 25+** (uses the built-in `node:sqlite`), npm.

```bash
npm install
npx playwright-core install chromium chromium-headless-shell   # only needed for real submission
npm run dev                                                      # http://localhost:3000
```

No database setup is required: the SQLite database is created automatically on first run at `data/jobpilot.db`.

Then, in the app:
1. **Settings → Application Profile**: your name, email, phone, location, skills, years of experience, notice period, etc.
2. **Settings → CVs**: register at least one CV (a file path on this machine) and mark one as default.
3. **Settings → Automation**: target roles, locations, limits, schedule, mode.
4. **Dashboard → Run agent now** (or wait for the weekday 09:00 schedule while the server is running).

## Configuration

Create `.env.local` in the project root (it is git-ignored). All variables are optional.

| Variable | Default | Purpose |
| --- | --- | --- |
| `ENABLE_BROWSER_SUBMISSION` | unset (off) | Must be `true` for the agent to actually open pages and submit. Off = nothing is ever submitted. |
| `AUTOMATION_MODE` | `autonomous` | Initial mode: `manual`, `approval` or `autonomous`. Can also be changed from the dashboard. |
| `ANTHROPIC_API_KEY` | unset | Enables AI-written cover letters and template answers. Without it, deterministic templates are used. |
| `ANTHROPIC_MODEL` | provider default | Model used for AI generation. |
| `DATABASE_PATH` | `data/jobpilot.db` | Location of the SQLite file. |
| `PLAYWRIGHT_CHROMIUM_PATH` | unset | Use a specific Chromium/Chrome executable instead of Playwright's download. |
| `APP_PASSWORD` | unset | Login password. **Required in production** (the app returns 503 without it). Unset in development = no login. |
| `AUTH_SECRET` | `APP_PASSWORD` | Optional separate session-signing key. |
| `INSECURE_COOKIES` | unset | `1` allows login over plain http in production (testing only). |
| `BACKUP_DIR` | `data/backups` | Daily DB backups, newest 14 kept. |
| `JOBPILOT_ALLOW_PRIVATE_URLS` | unset | `1` allows http and private/localhost URLs. **For tests/fixtures only.** |

Example `.env.local` for a cautious first run:

```bash
ENABLE_BROWSER_SUBMISSION=true
AUTOMATION_MODE=approval
ANTHROPIC_API_KEY=sk-ant-...
```

## Commands

| Command | What it does |
| --- | --- |
| `npm run dev` | Development server with the scheduler running |
| `npm run build` / `npm start` | Production build and server (the scheduler starts with the server) |
| `npm test` | All tests (unit, fake-browser, and real-browser fixture tests) |
| `npm run lint` / `npx tsc --noEmit` | Lint and typecheck |

## Safety summary

- Never invents answers: only values from your profile or approved library answers are used. Unknown required questions send the job to manual review.
- Never bypasses CAPTCHA, login, MFA, paywalls, or bot blocking. These go to manual review.
- Never resubmits: any doubt after clicking submit is recorded as "Submitted — Verification Uncertain".
- Duplicate protection, daily/weekly/per-company limits, and emergency controls (Pause All, Pause/Resume Agent, Cancel Run).
- Login gate: single password (`APP_PASSWORD`), signed session cookie, lockout after 5 failures. In production it fails closed without a password. In development without `APP_PASSWORD` it is open, so keep it on localhost.
