# Technical debt & deviations from the architecture addendum

Decision: the addendum's large migrations were deferred to avoid a rewrite mid-project. Applied so far: `AIProvider` interface
(Anthropic via env config; deterministic fallback when unset), Zod at boundaries, status transition map, transactional +
idempotent application preparation, AI output validated by deterministic guards, structured audit events.

| Area | Current | Target (addendum) |
| --- | --- | --- |
| Database | SQLite (`node:sqlite`, experimental) | PostgreSQL/Supabase, multi-tenant `user_id` |
| Async work | Discovery runs inside a server action | Queue (BullMQ/Redis) + workers; UI observes persisted state |
| Structure | `src/lib` (pure) + `src/server` (infra) | `modules/*` domain boundaries |
| Application state | Transition map in `src/lib/status.ts`; not yet enforced on every write | Full state machine incl. FILLING/UPLOADING/VERIFYING |
| Events | `audit_log` (append-only by convention) | Immutable per-application event table |
| Logging | Audit log only | Pino structured logs with correlation IDs |
| AI | Anthropic only; no caching/model routing | OpenAI/local providers, per-task models, result cache, token accounting |
| Auth | Single shared password + signed cookie (single user) | Auth + RLS before any non-local deployment |
| CI/Docs | None | GitHub Actions, ARCHITECTURE/SECURITY/TESTING, ADRs |

## Phase 5
- Agent runs in-process (no queue); scheduler lives in the Next server process.
- Only single-page application forms are supported.
- URL guard checks literal hosts only (no DNS resolution).
- `ENABLE_BROWSER_SUBMISSION` is off by default; real-site submission is untested.
- No screenshots/artifacts are captured.
- Auth is one shared password (no users/roles); the lockout is global and in-memory.
- Backups stay on the server volume; copy them off-site (docs/DEPLOY.md).
