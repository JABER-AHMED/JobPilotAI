# JobPilot AI: Developer Documentation

## Stack

Next.js 16 (App Router, `cacheComponents`), React 19, TypeScript, Tailwind v4, zod 4, `node:sqlite` (Node 25+), `playwright-core`, tsx for tests. This Next.js version has breaking changes: read `node_modules/next/dist/docs/` before changing framework-level code (see `AGENTS.md`).

## Setup

```bash
npm install
npm run dev
npm test
```

The database needs no manual setup: `src/server/db.ts` creates `data/jobpilot.db` (or `DATABASE_PATH`) with `CREATE TABLE IF NOT EXISTS`, then runs `migrate()` which adds columns with `ensureColumn`. To reset, delete the file. Env variables are listed in the README.

## Layout

```
src/lib/        Pure logic, no I/O (unit-testable)
  schemas.ts      zod schemas + defaults (profile, automation settings)
  status.ts       application statuses, labels, transition map
  engine/         normalize, score (role 30, skills 35, location 15, experience 12, employment 8), rules/safety, limits
  sources/        job source adapters (jobtech = Platsbanken, remotive, arbeitnow); SOURCES in index.ts
  prep/           answer policy, CV selection, cover letter, output guard, pre-submit validation
  ai/             AIProvider interface
  automation/     form types, planner, verifier, URL guard (SSRF), report/schedule logic
src/server/     Infrastructure (server-only)
  db.ts           SQLite connection, schema, tx()
  repo.ts         settings, profile, answers, review queue, audit, agent control, submission gate
  jobs-repo.ts, prep-repo.ts, submit-repo.ts   persistence per area
  discovery.ts    fetch → normalize → score → rules → persist
  prepare.ts      build + validate an application (idempotent, transactional)
  submit.ts       the privileged submit operation
  agent.ts        one full run: recover → discover → prepare → submit → report
  scheduler.ts    60 s tick; weekday schedule, once per day
  playwright-automation.ts   real browser provider
  automation.ts   picks the provider (off unless ENABLE_BROWSER_SUBMISSION=true)
src/app/        Pages and server actions (actions.ts)
src/components/ UI
src/instrumentation.ts   starts the scheduler in the Node runtime
tests/          node:test suites
```

Rule: business logic goes in `src/lib`; anything with I/O goes in `src/server` and imports `server-only`.

## Pipeline

```
sources ─► normalize ─► score ─► rules/safety ─► limits ─► prepare ─► submit ─► verify ─► record
                                         │            │         │
                                         └────────────┴─────────┴──► review queue (+ audit log)
```

### Submission safeguards (`submit.ts`)

In order: status transition valid → gate (mode, pause, cancel, approval) → URL guard → duplicate check → limits → atomic claim (`submitting`) → open → inspect (blockers go to review) → plan fields → validate → apply → final gate re-check → click → verify → record in a transaction.

- A crash after the click is recorded as `submitted_uncertain` and never retried.
- Only `AutomationError(retryable=true)` before the click is retried (max 3 attempts); otherwise → review.
- `recoverStaleSubmissions` handles runs killed mid-flight.

### Answer policy (`prep/answers.ts`)

Order: profile field → approved library answer → AI template (validated by `guard.ts`) → unresolved. Required unresolved → review. Optional unresolved → left blank. AI output is rejected if it contains placeholders, unknown links, or inflated experience.

### Browser abstraction

`BrowserAutomation` / `ApplicationSession` (`lib/automation/types.ts`) isolate Playwright. Tests use fakes. The Playwright provider scans the page (stamping `data-jp-*` attributes), detects CAPTCHA/login/payment/block pages, uses the default user agent, and has no stealth.

## Adding things

- **Job source:** implement `SourceAdapter` in `src/lib/sources/`, register in `SOURCES` (`index.ts`).
- **AI provider:** implement `AIProvider` (`lib/ai/provider.ts`) and wire it in `src/server/ai.ts`.
- **Status:** add to `APPLICATION_STATUSES`, its label, and the transition map in `status.ts`.
- **DB column:** add to `CREATE TABLE` and an `ensureColumn` call in `migrate()`.

## Testing

`npm test` runs `tests/*.test.ts` and `*.test.mts` through tsx with the `react-server` condition (so `server-only` imports work). Each DB-backed test sets `DATABASE_PATH` to a temp directory.

| Suite | Covers |
| --- | --- |
| `engine`, `schemas` | scoring, rules, limits, validation |
| `pipeline` | discovery end to end |
| `prep` | answers, CV selection, guard, preparation |
| `automation` | submit flow with a fake browser, gating, verify, URL guard, schedule |
| `browser` | real headless Chromium against a local fixture form (needs Chromium installed) |

Note: ingestion upgrades `http` job URLs to `https`; browser tests rewrite the application URL to `http` and set `JOBPILOT_ALLOW_PRIVATE_URLS=1`.

## Conventions and pitfalls

- Functions passed to `page.evaluate` must be self-contained. `__name` is polyfilled for tsx.
- Dynamic pages use `<Suspense>` plus `await connection()` (required by `cacheComponents`).
- Every state-changing agent action writes to the audit log.
- Never loosen the safety boundary: no CAPTCHA/auth/MFA bypass, no fabricated answers, no resubmission.

## Known limits

See [TECHNICAL_DEBT.md](../TECHNICAL_DEBT.md): SQLite instead of Postgres, in-process agent (no queue), no auth, single-page forms only, literal-host SSRF checks, no screenshots, and real-site submission untested.
