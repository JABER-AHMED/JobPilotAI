# JobPilot AI: Developer Documentation

## Stack

Next.js 16 (App Router), React 19, TypeScript, Tailwind v4, zod 4, PostgreSQL (Node 24 or 26), `playwright-core`, tsx for tests. Read `node_modules/next/dist/docs/` before changing framework-level code (see `AGENTS.md`).

## Setup

```bash
npm ci
# Configure PostgreSQL and .env.local as described in README.md
npm run dev
npm test
```

See [setup](../README.md) for the PostgreSQL schema and import process. Repository queries use explicit user predicates and a transaction-local account ID. The scoped SQL helper resolves the signed session or a trusted scheduler context. Nested writes share the active transaction. Keep unscoped pool access limited to authentication, readiness and scheduler account enumeration.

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
  pg.ts           scoped PostgreSQL client and transactions
  db.ts           legacy SQLite fixture for import tests
  recruitment.ts  manual confirmations, stage history and conversion metrics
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
- **DB column:** update schema.sql and provide an upgrade for existing PostgreSQL installations.

## Testing

`npm test` runs `tests/*.test.ts` and `*.test.mts` through tsx with the `react-server` condition (so `server-only` imports work). The runner creates a disposable PostgreSQL cluster. Each database suite uses a different account. After building, run `npm run test:portal` for a full browser journey.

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
- Registration and account pages render per request. Keep their primary content visible in the initial HTML. The portal tests cover public signup and the account pages with JavaScript disabled. The demo remains static.
- Every state-changing agent action writes to the audit log.
- Never loosen the safety boundary: no CAPTCHA/auth/MFA bypass, no fabricated answers, no resubmission.

## Known limits

See [TECHNICAL_DEBT.md](../TECHNICAL_DEBT.md) for remaining production work.

## Matching regression checks

Run `npm run test:matching` for the curated English and Swedish cases in `src/lib/engine/matching-cases.ts`. Labels specify whether a mandatory technology or language gap exists. Some cases also specify expected skill counts and years. The report counts true positives, false positives and false negatives for gaps, and requires every labelled check to pass. The examples cover spelling variants, alternatives, mixed priorities, exclusions and experience thresholds. They do not measure performance on unseen postings or AI quality.

## Access and upgrades

The test runner applies the access migration twice to a disposable pre-upgrade schema. The separate portal suite uses the fresh schema and runs the web server with the restricted grants in `src/server/runtime-grants.sql`. The test operator issues an invitation before starting the web server. The server role can validate and consume invitations. Only an operator should be able to issue one.
