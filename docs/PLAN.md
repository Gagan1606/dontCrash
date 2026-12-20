# dontCrash Delivery Plan

This plan turns `docs/SPEC.md` and `docs/DESIGN.md` into independently demonstrable milestones. It keeps foundational contracts sequential, then runs only the UI and source-retrieval modules in parallel after their interfaces are merged.

## Milestones

### M1 — Walking skeleton

- **Goal:** A deployed, authenticated app skeleton connects to PostgreSQL, runs migrations, and exposes health and session endpoints.
- **Features:**
  - Initialize the application repository, runtime, minimal server/client shell, environment template, and branch/CI conventions.
  - Add CI checks for formatting, lint, types, unit tests, migrations, and a lightweight dependency/secret check.
  - Add PostgreSQL connection management and the initial migration for users and sessions.
  - Add health/readiness endpoint, consistent API error envelope, input-validation boundary, email/password login/logout/current-user endpoints, and per-user authorization primitives.
  - Add rate limits for login and the initial single-instance deployment pipeline.
- **Tests:** Health distinguishes app readiness from database readiness. Auth tests cover valid/invalid credentials, unauthenticated access, disabled users, session revocation, input validation, login rate limits, and a user attempting to read another user's data. Verify migrations apply from an empty database and the deploy can start and return health.
- **Done means:** CI passes format/lint/type/test/security checks; migrations run on the demo PostgreSQL instance; auth and health tests pass; the walking skeleton is deployed to the agreed demo environment and can be demonstrated with provisioned Consumer and Producer accounts; setup and recovery notes are updated.
- **Depends on:** None.
- **Wave:** 0.
- **Parallel-safe with:** none.
- **Owns:** Repository/root runtime and package configuration; `.github/workflows/**`; `src/app-shell/**`; `src/api/common/**`; `src/api/contracts/v1/common.ts`; `src/api/contracts/v1/auth.ts`; `src/shared/types/user.ts`; `src/config/env.ts`; `src/auth/**`; `src/db/**`; `db/migrations/001_users_sessions.sql`; `tests/auth/**`; `tests/health/**`; deployment bootstrap files; `.env.example`; auth/health documentation.
- **Contracts consumed / produced:** Consumes no application contracts. Produces the base `/api/v1` convention, health and auth API schemas, error envelope, user/session schema, role enum, environment-variable contract, validation boundary, and CI/deploy workflow. These are frozen for M2 onward unless changed in a sequential milestone.

### M2 — Database-first question and conversation API

- **Goal:** Authenticated users can ask a question, receive a database-grounded answer with original-source citations, and retrieve persistent conversation history.
- **Features:**
  - Add conversation, message, source, source-record, knowledge, knowledge-version, and citation schema/migrations.
  - Implement conversation CRUD/listing, message pagination, database-first knowledge retrieval, and the provider-neutral model interface with the configured Gemini adapter.
  - Define exact public request/response schemas, error codes, pagination cursor format, and write idempotency behavior.
  - Seed a small, provenance-complete demo knowledge set; refuse unsupported claims rather than invent evidence.
  - Define the internal source-provider contract and source-fetch result type for M4.
- **Tests:** Validate question length/shape and pagination cursors. Prove per-user conversation isolation, unauthenticated denial, role handling, database-first behavior, citation provenance, no-result behavior, model failure handling, idempotent repeated question/conversation writes, and transaction boundaries around persistence. Use real PostgreSQL for integration tests.
- **Done means:** CI passes; API contract and schema documentation are complete; a user can demonstrate a sourced database answer and persistent conversation through API requests; API contract tests pass; deployment is updated and demonstrable.
- **Depends on:** M1.
- **Wave:** 1.
- **Parallel-safe with:** none. It defines shared schemas and interfaces needed by the parallel wave.
- **Owns:** `src/api/v1/conversations/**`; `src/api/contracts/v1/conversations.ts`; `src/shared/types/conversation.ts`; `src/shared/types/source-record.ts`; `src/shared/types/knowledge.ts`; `src/questions/**`; `src/knowledge/**`; `src/model-port/**`; `src/model-adapters/gemini/**`; `src/db/repositories/conversations/**`; `src/db/repositories/knowledge/**`; `db/migrations/002_conversations_knowledge_sources.sql`; `tests/questions/**`; `tests/conversations/**`; `tests/knowledge/**`; `docs/API.md`.
- **Contracts consumed / produced:** Consumes M1 auth, validation, DB connection, API version, and error contracts. Produces public conversation/message API schemas, pagination and idempotency contract, message/evidence schema, knowledge/source provenance schema, and internal `SourceProvider` contract. Freeze these before Wave 2.

### M3 — Consumer/Producer web client

- **Goal:** Users can sign in, ask questions, read answers and citations, and revisit their own conversations in the browser.
- **Features:**
  - Add a small responsive web client over the frozen M1/M2 API.
  - Provide login/logout, role-aware basic copy, conversation list, question submission, answer/citation display, loading/error states, and conversation history.
  - Treat citation URLs as external links and show the source title/publisher and relevant dates returned by the API.
- **Tests:** Validate form input and API error rendering. Prove unauthenticated screens redirect to login; a user only sees their own history; failed/slow API calls are recoverable; answer citations and source dates render; keyboard-accessible basic flows work. Use the real M2 API in integration tests, not a mocked database.
- **Done means:** Client checks pass; browser flow is usable against the deployed M2 API; both roles can complete the shared workflow; user isolation and failure states are demonstrable; client documentation is updated.
- **Depends on:** M2.
- **Wave:** 2.
- **Parallel-safe with:** M4.
- **Owns:** `web/**` (all browser UI, styles, and client-side tests); `tests/browser/**` for client-only cases; `docs/CLIENT.md`.
- **Contracts consumed / produced:** Consumes frozen M1 auth/session and M2 conversation/message API schemas. Produces no shared backend API, DB, shared type, or config changes.

### M4 — Approved-source retrieval

- **Goal:** Questions not adequately answered from the database can retrieve and cite current information from the reviewed Indian source register.
- **Features:**
  - Implement the M2 `SourceProvider` contract using direct HTTP and lightweight HTML/CSV/PDF handling.
  - Enforce exact registered domain/path scopes, source topic, request timeout, response-size/content-type limits, and one retry for transient fetch/parse failures.
  - Store source records, original URLs, publisher, content hash, publication/data dates, retrieval time, and version using the M2 schema.
  - Cache retrieval results for no more than 24 hours and refresh for current-status questions when stale.
  - Initially support the source categories and domain scopes in SPEC; do not add state, manufacturer, or individual insurer domains.
- **Tests:** Use fixtures for supported formats and real HTTP tests against a controlled local server. Prove off-allowlist and path-scope rejection, invalid content type/oversize rejection, timeout, one retry, malformed document fallback, deduplication/versioning, cache expiry, source-date handling, and no partial-content evidence. Never depend on public sites for deterministic CI.
- **Done means:** Source module passes CI and contract tests; an API question that needs current information can use the module without changing the public API; approved source provenance is returned and stored; deployed demo can show one successful retrieval and one safe upstream-failure response; source registry documentation is updated.
- **Depends on:** M2.
- **Wave:** 2.
- **Parallel-safe with:** M3.
- **Owns:** `src/sources/**`; `src/db/repositories/sources/**`; `src/app/source-wiring.ts`; `tests/sources/**`; local source fixtures under `tests/fixtures/sources/**`; `docs/SOURCES.md`. It may not edit public API schemas, shared question types, migrations, common config, or browser files.
- **Contracts consumed / produced:** Consumes M2 source registry/source-record schema and `SourceProvider` contract, M1 HTTP/error/config conventions, and SPEC source allowlist. Produces only the implementation of the frozen provider contract and source fixtures; no shared contract changes.

### M5 — Evidence integration and answer robustness

- **Goal:** The deployed question flow reliably combines database and live evidence, handles conflicts and failures, and returns only source-grounded answers.
- **Features:**
  - Integrate M4 source fallback with M2 database-first orchestration.
  - Validate that material answer claims cite retrieved source records; preserve publication, data-period, and retrieval dates.
  - Handle conflicting records visibly and keep unsupported/out-of-scope questions from using unapproved evidence.
  - Save user question, answer, and citation links consistently; replay idempotent responses.
  - Complete end-to-end acceptance flows through the browser and API.
- **Tests:** Highest priority: cross-user access denial; unauthenticated denial; invalid input; off-allowlist source denial; database-only and live-fallback paths; no-source and upstream failure behavior; conflict disclosure; citation-to-source integrity; repeated idempotent writes; persistence after restart. Exercise consumer and producer roles through the same policy.
- **Done means:** Full API/browser end-to-end tests pass on a migrated PostgreSQL database; every FR-1–FR-14 behavior in the question flow is covered; provider failure and source failure remain user-safe; lint/types/security checks pass; integrated release is deployed and demoable; SPEC/API/source docs are synchronized.
- **Depends on:** M3 and M4 plus the Wave 2 integration step.
- **Wave:** 3.
- **Parallel-safe with:** none. This milestone edits the shared question orchestration and validates the merged UI/source modules.
- **Owns:** `src/questions/orchestration/**`; `src/questions/evidence-validation/**`; `tests/e2e/**`; shared answer-flow integration tests; `docs/SPEC.md` only if approved behavior changes; `docs/API.md` and `docs/SOURCES.md` for integration corrections.
- **Contracts consumed / produced:** Consumes the frozen M2 public API/data/source-provider contracts and M3/M4 implementations. Produces the integrated answer behavior; public API and DB contracts remain unchanged unless a sequential contract-change task is opened.

### M6 — Demo hardening and recovery proof

- **Goal:** The integrated demo meets its modest security, latency, load, backup, and recovery targets on the agreed environment.
- **Features:**
  - Verify configured rate limits, session settings, TLS for hosted use, secrets handling, and account provisioning.
  - Add lightweight repeatable latency/load checks for the SPEC targets, including database and live-retrieval paths.
  - Verify daily PostgreSQL backup and perform a restore exercise against a disposable environment.
  - Confirm deployment rollback/redeploy and setup documentation; fix issues within milestone ownership boundaries.
  - Do not add observability dashboards, tracing, or monitoring products.
- **Tests:** Run auth/rate-limit/security regression tests; check dependency and secret scans; measure p95 under the specified request profile; prove backup restore with no more than 24-hour data loss and recovery within one business day; verify source-upstream timeout does not block the demo indefinitely.
- **Done means:** CI and release checks pass; p95, throughput, availability window, and restore criteria meet SPEC; deployment is updated and demonstrable; backup and restore steps are documented; no secrets are present in tracked files.
- **Depends on:** M5.
- **Wave:** 4.
- **Parallel-safe with:** none.
- **Owns:** `tests/performance/**`; `tests/security/**`; `deploy/**`; `scripts/backup/**`; `scripts/restore/**`; `.github/workflows/release.yml` only for release hardening; `docs/OPERATIONS.md`.
- **Contracts consumed / produced:** Consumes frozen M1–M5 contracts and the agreed deployment environment. Produces deployment/recovery procedures and measured acceptance evidence; does not change API or DB contracts.

## 1. Execution waves

| Wave | Milestones | Execution |
|---|---|---|
| 0 | M1 | Sequential walking skeleton. |
| 1 | M2 | Sequential data/API/model contracts and first usable question flow. |
| 2 | M3, M4 | Parallel browser client and source-provider implementation after M2 contracts are merged. |
| 3 | M5 | Sequential integration and evidence hardening after Wave 2 merges. |
| 4 | M6 | Sequential demo hardening and recovery proof. |

Dependency graph:

```mermaid
flowchart LR
  M1[M1 Walking skeleton] --> M2[M2 Core API and contracts]
  M2 --> M3[M3 Web client]
  M2 --> M4[M4 Source retrieval]
  M3 --> I2[Wave 2 integration]
  M4 --> I2
  I2 --> M5[M5 Evidence integration]
  M5 --> M6[M6 Demo hardening]
```

**Ownership-conflict check:** M3 owns only `web/**`, browser-only tests, and client docs. M4 owns only `src/sources/**`, source wiring, source repositories/tests/fixtures, and source docs. They do not edit shared contracts, migrations, config, question orchestration, or each other’s modules. No ownership overlap exists within Wave 2. If implementation reveals a need to change a frozen contract, stop that milestone and route the change through a sequential contract update before resuming.

## 2. Contracts first

These contracts must be merged before dependent work begins:

1. **M1, before M2:** `/api/v1` prefix, error envelope/status mapping, session cookie behavior, User/Session schema, role enum, validation boundary, and environment variables.
2. **M2, before Wave 2:** conversation/message request and response schemas; cursor format; idempotency behavior; message/citation/source-record/knowledge schema; source registry URL-scope format; internal `SourceProvider` request/result/error types; model-neutral request/response interface.
3. **Freeze through Wave 2:** M2 migration files, API schemas, shared types, environment/config schema, and provider interface. M3 and M4 may not modify them.
4. **After Wave 2:** M5 integrates against the merged contracts. Any incompatible change requires a new sequential milestone or an explicit M5 contract revision before integration.

**ASSUMPTION:** Because the workspace has no source tree yet, the following filenames are the planned contract files to create. M1 freezes its listed interfaces for M2; the Wave 2 list is the exact read-only set for M3 and M4.

### M1 contract files frozen before M2

- `src/api/contracts/v1/common.ts` — error envelope and common response fields.
- `src/api/contracts/v1/auth.ts` — login, logout, and current-user schemas.
- `src/shared/types/user.ts` — public user/role types.
- `src/auth/session-contract.ts` — session cookie and server-side session interface.
- `src/config/env.ts` and `.env.example` — environment variable names and validation.
- `db/migrations/001_users_sessions.sql` — initial user/session schema.

### Wave 2 exact frozen files

- `src/api/contracts/v1/conversations.ts` — conversation, message, citations, cursor pagination, and idempotency schemas.
- `src/api/contracts/v1/common.ts` and `src/api/contracts/v1/auth.ts` — M1 shared API contracts.
- `src/shared/types/user.ts`, `src/shared/types/conversation.ts`, `src/shared/types/source-record.ts`, and `src/shared/types/knowledge.ts` — shared domain types.
- `src/questions/contracts/source-provider.ts` — internal source-provider request/result/error contract.
- `src/model-port/model-provider.ts` — provider-neutral generation request/response contract.
- `src/config/env.ts` and `.env.example` — config schema and names.
- `db/migrations/001_users_sessions.sql` and `db/migrations/002_conversations_knowledge_sources.sql` — shared DB schema.

M3 and M4 may read these files but may not edit them. M3 owns `web/**`; M4 owns `src/sources/**` and `src/app/source-wiring.ts`. If either needs a contract or migration change, stop the wave and merge that change sequentially before resuming.

## 3. Integration points

- **After Wave 0:** Sequential M1 verification on main: migrations, auth, health, deployed skeleton. This establishes the base used by M2.
- **After Wave 1:** Sequential M2 contract review and deployment. Freeze API/data/source-provider contracts before creating Wave 2 worktrees.
- **After Wave 2:** Sequential integration step before M5: merge M4 first, then M3; run migrations/status checks, API contract tests, source-provider tests, browser tests, and full end-to-end tests. Resolve contract drift and merge conflicts here. Do not start M5 until the integrated Wave 2 state is green and deployed.
- **After Wave 3:** M5 end-to-end integration is itself sequential. Demonstrate database answer, live retrieval, refusal/limitation, and persistence before hardening.
- **After Wave 4:** Release verification on the deployed demo; exercise backup restore and record the result before declaring the demo ready.

## 4. Coverage map

| SPEC requirement | Assigned milestone(s) | Coverage |
|---|---|---|
| FR-1 Roles | M1, M2, M5 | Role creation/auth and shared workflow. |
| FR-2 India scope | M2, M4, M5 | Query policy, source allowlist, and integrated behavior. |
| FR-3 Database first | M2, M5 | Knowledge retrieval and integrated fallback ordering. |
| FR-4 Web retrieval | M4, M5 | Source module and integration. |
| FR-5 Source control | M4, M5 | Registry enforcement and end-to-end proof. |
| FR-6 Provenance | M2, M4 | Schema and ingestion metadata. |
| FR-7 Citations | M2, M5 | Citation persistence and claim validation. |
| FR-8 Dates | M4, M5 | Source dates and answer presentation. |
| FR-9 Evidence limits | M2, M4, M5 | DB no-result, retrieval failure, and response policy. |
| FR-10 Conflicting sources | M5 | Conflict presentation and tests. |
| FR-11 Retrieval resilience | M4, M5 | Retry, parse/fetch failure, and integrated fallback. |
| FR-12 Conversation persistence | M1, M2 | DB foundation and conversation flow. |
| FR-13 Knowledge replacement | M2, M4 | Version model and source update behavior. |
| FR-14 Unsupported scope | M2, M4, M5 | Scope filtering and integrated limitations. |
| FR-15 Payments | M1 | No payment paths or dependencies. |
| FR-16 Model independence | M2, M5 | Provider-neutral interface and integrated answer use. |
| FR-17 Simple components | M1, M2, M4 | Runtime, dependency, and retrieval constraints. |
| NFR-1 Latency | M2, M4, M6 | Early baseline and final p95 verification. |
| NFR-2 Load | M1, M2, M6 | CI/runtime baseline and final load check. |
| NFR-3 Availability | M1, M6 | Deployed health check and demo-window verification. |
| NFR-4 Recovery | M1, M6 | DB foundation, backup, restore proof. |
| NFR-5 Authentication | M1, M6 | Auth implementation and release verification. |
| NFR-6 User access | M1, M2, M3, M5 | Auth ownership, API scope, UI session, end-to-end proof. |
| NFR-7 Transport and secrets | M1, M6 | Environment setup and hosted deployment check. |
| NFR-8 Rate limits | M1, M6 | Auth/question limits and regression tests. |
| NFR-9 Citation quality | M2, M5 | Stored links and answer-level evidence validation. |
| NFR-10 Source enforcement | M4, M5 | Source filter and end-to-end negative tests. |
| NFR-11 Persistence | M1, M2, M6 | Database base, feature persistence, recovery proof. |
| NFR-12 Model/dependencies | M1, M2, M4, M6 | CI dependency policy, model port, lightweight retrieval, dependency review. |

**Unassigned requirements:** None.

## 5. Cross-cutting concerns

- **Security:** M1 establishes session security, validation, rate limits, secrets handling, CI checks, and auth tests. M2/M3/M4 test authorization at each API/data/source boundary. M5 validates end-to-end user isolation and evidence access. M6 runs release security checks and verifies TLS/secret setup. No milestone may defer authorization or input validation.
- **Observability:** Explicitly out of scope per SPEC. Do not add dashboards, tracing, metrics platforms, or monitoring services. Basic health/readiness remains part of M1 because deployment requires it.
- **CI/CD:** M1 creates the pipeline and deployment path. Every milestone adds its tests to the same pipeline without changing frozen workflows during Wave 2. M6 validates release and rollback behavior.
- **Documentation:** Each milestone updates docs for its own behavior. M2 freezes the API; M4 updates the source register usage; M5 synchronizes integrated behavior; M6 updates operational setup and recovery.
- **Performance/load:** M1 establishes health timing and an initial smoke baseline. M2 records question endpoint timings and a small 5-RPS smoke. M3 checks client handling under slow responses; M4 checks source timeouts and response-size limits; M5 measures full answer path. M6 verifies full SPEC p95/RPS targets. No separate scale infrastructure is added.
- **Privacy and retention:** M1 keeps sessions hashed and scoped; M2 stores per-user conversations; M6 verifies backup contents and restore access. Conversation persistence follows SPEC/DECISIONS; no analytics or conversation-text logging is added.
- **Database safety:** Schema changes are sequential and migration-owned. M3/M4 do not edit migrations in Wave 2. M5/M6 use forward migrations only and verify migration status before deploy.

## 6. Order rationale

M1 is first because repo/CI, DB migrations, authentication, and deployment are shared foundations. M2 follows because it defines core data, public API, source-provider and model interfaces. M3 and M4 can then work in parallel: the web client consumes an already-frozen API, while the source module implements an already-frozen internal interface and cannot edit shared schema/config. M5 waits for both implementations so answer evidence behavior is tested end to end. M6 follows the integrated vertical flow because its performance, backup, and deployment checks need a working demo.

Changing the order risks API/schema drift, duplicate migrations, incompatible model/source types, and UI work against unstable endpoints. If M3 or M4 needs a shared-contract change, the parallel wave pauses and a sequential contract change is merged first. If the DB/runtime or hosting decision changes after M1, migrations, CI and both parallel workstreams may need rework.

## 7. Risks and unknowns

- **Hardest technical part:** Reliably mapping model claims to original source records, especially when official sources contain messy narratives, conflicting dates, or only aggregate data. M2 establishes provenance; M4 teaches source-format variability; M5 tests the integrated accuracy boundary.
- **Most uncertainty-reducing milestones:** M1 validates whether the repo/runtime/database/deployment can actually be stood up. M2 validates whether existing database content can answer common questions and whether the provider-neutral model interface is sufficient. M4 validates real source formats and allowed access.
- **Source access risk:** Public availability does not prove permission for the planned fetch frequency or content extraction. Confirm source terms/authorization before activation; exclude uncertain sources.
- **Coverage risk:** Official Indian sources may not publish detailed ADAS/autonomous crash narratives or complaint records. The system must state coverage limits, not fill gaps from unapproved sources.
- **Parallel execution risk:** M3 may drift from the frozen M2 API; M4 may need additional fields or config. Wave 2 freezes those files and stops for sequential contract change if needed. Main merge order is M4 then M3.
- **Credential risk:** Gemini is said to be available, but no credential value is present in this workspace. Database, session, user bootstrap, host, and backup credentials also need secure delivery.
- **Capacity risk:** SPEC’s modest p95/RPS targets may be exceeded by model latency. M2 and M5 measure early; if targets fail, first reduce retrieval work and prompt/context size before introducing infrastructure.
- **Data retention risk:** Conversation persistence is indefinite until admin removal. If a stricter retention/deletion rule is needed, decide before M2 schema and UI work.

## 8. Out of scope

- Non-Indian sources or broad web search.
- Individual manufacturer, insurer, and state/UT sites in the initial source registry.
- Autonomous multi-agent planning, model-provider routing/failover, or multiple model integrations.
- Redis, vector databases, hosted scraper platforms, search APIs, AWS services, and separate ingestion workers.
- Public signup, SSO, organization/tenant administration, consumer/producers having different permissions, and payments.
- Production-scale availability/load engineering, monitoring/observability systems, analytics, and advanced admin UI.
- User-driven conversation deletion unless selected before implementation.

## 9. Open questions before starting

1. **Runtime/framework:** Which runtime and web framework should M1 use? The workspace currently contains documentation only and has no package manifest.
2. **Database:** Confirm PostgreSQL (the design default and project test guidance) or choose SQLite for a local-only demo. A live database URL/credentials are not available yet.
3. **Deployment:** Which host/environment should M1 deploy to? A hosted demo target is required by the walking-skeleton milestone; provide/approve the host, domain, and deployment credentials before M1 setup.
4. **Credentials:** Provide a secure channel/runtime mechanism for the existing Gemini key, database credentials, session secret, and two demo user accounts. Do not place values in docs or source control.
5. **Source access:** Confirm that the allowlisted pages and dataset access methods may be fetched as designed, particularly SIAM’s voluntary recall dataset. Unconfirmed sources will remain disabled.
6. **Conversation retention:** Confirm whether indefinite persistence until administrator removal is acceptable or whether a deletion/retention rule is required before M2.

## 10. Contract freeze

### Before Wave 1

M1 outputs are frozen for M2: `src/api/common/**`, `src/auth/**` public interfaces, `src/db/core/**`, `db/migrations/001_*`, environment variable names in `.env.example`, CI workflow contracts, and `/api/v1` health/auth schemas. M2 can add new schemas/migrations but must not silently change these.

### Before Wave 2

Use the exact frozen file list in §2. M3 may read these and implement `web/**`. M4 may read these and implement `src/sources/**` plus `src/app/source-wiring.ts`. Neither may edit the frozen files, shared API types, DB tables, or common config. If a contract change is necessary, stop the wave and merge a sequential change before continuing.

### Before M5 and M6

M5 consumes the merged Wave 2 contracts and implementations. Its integration may fix implementation modules but must not change public schemas or DB contracts without a new sequential contract revision. M6 freezes all API/data contracts and may change only release/deploy/test/operations files unless a separately reviewed sequential change is created.

## 11. Merge order

- **Wave 0:** M1 merges directly to `main`; there is one milestone.
- **Wave 1:** M2 merges to `main` after API/schema review; no dependent parallel branch exists yet.
- **Wave 2:** Merge M4 first, then M3. M4 is backend/source integration and contract tests should land before the client is merged. M3 consumes the stable API and is less likely to conflict once the source module is integrated. Run the Wave 2 integration step after both merges.
- **Wave 3:** M5 merges after end-to-end integration is green; it touches shared answer orchestration and should not overlap another milestone.
- **Wave 4:** M6 merges last after deployed recovery/performance/security evidence is attached.

All parallel milestones branch from the latest `main` after M2 has merged. **ASSUMPTION:** The repository will use `main` as the protected integration branch; this follows `docs/AGENTS.md`.

## 12. Wave kickoff checklist

The workspace currently has no application files or active Git repository visible, so M1 must establish the repo and deployment conventions. Worktree paths below are proposed siblings of the project root. Each parallel agent gets a separate worktree and only its `Owns` scope. Do not share a writable worktree or application database between parallel agents.

| Wave / branch | Worktree | Environment values | Exact kickoff scope |
|---|---|---|---|
| Wave 0 / `m01-walking-skeleton` | `/home/gagan/projects/dont_crash-m01-walking-skeleton` | `NODE_ENV=test`; `DATABASE_URL=<isolated PostgreSQL test DB>`; `SESSION_SECRET=<generated local secret>`; `PORT=3000`; `PUBLIC_BASE_URL=<agreed demo URL>` | Repository/runtime skeleton, CI/CD, initial migrations, health, simple auth, validation/error boundary, deployment. Ask for runtime, database, and host decision before provisioning. |
| Wave 1 / `m02-core-question-api` | `/home/gagan/projects/dont_crash-m02-core-question-api` | `NODE_ENV=test`; `DATABASE_URL=<isolated PostgreSQL test DB>`; `SESSION_SECRET=<generated local secret>`; `GEMINI_API_KEY=<runtime secret>`; `PORT=3000` | Core question/conversation/knowledge schema and API, model-neutral contract, Gemini adapter, API contract tests and docs. Do not change M1 auth/error contracts. |
| Wave 2 / `m03-client-ui` | `/home/gagan/projects/dont_crash-m03-client-ui` | `NODE_ENV=test`; `API_BASE_URL=<M2 deployed API>`; `PORT=3103`; use a test user provisioned in the isolated M2 environment | Browser client only: `web/**`, browser-only tests, client docs. Frozen M2 schemas/types/config are read-only. Use a separate UI preview deployment. |
| Wave 2 / `m04-source-retrieval` | `/home/gagan/projects/dont_crash-m04-source-retrieval` | `NODE_ENV=test`; `DATABASE_URL=<M4 isolated PostgreSQL test DB>`; `SESSION_SECRET=<generated local secret>`; `GEMINI_API_KEY=<runtime secret if exercising answer endpoint>`; `PORT=3104` | Source provider, direct fetch, source wiring, parsers, fixtures/repository/tests/docs only. Use controlled local HTTP fixtures for CI. No migrations or config/schema edits. Use a separate API preview deployment. |
| Wave 3 / `m05-evidence-integration` | `/home/gagan/projects/dont_crash-m05-evidence-integration` | `NODE_ENV=test`; `DATABASE_URL=<isolated integration PostgreSQL DB>`; `SESSION_SECRET=<generated local secret>`; `GEMINI_API_KEY=<runtime secret>`; `PORT=3000` | Merge integration, evidence validation, conflicts/fallback, idempotency and end-to-end tests. Branch after M3/M4 are merged. |
| Wave 4 / `m06-demo-hardening` | `/home/gagan/projects/dont_crash-m06-demo-hardening` | `NODE_ENV=test`; `DATABASE_URL=<disposable test PostgreSQL DB>`; `SESSION_SECRET=<generated local secret>`; `GEMINI_API_KEY=<runtime secret>`; `PUBLIC_BASE_URL=<agreed demo URL>`; `PORT=3000` | Demo performance/security checks, backup/restore scripts, deployment verification and operations docs. Do not introduce observability tools. |

Before each wave: confirm branch starts at the specified merged base, allocate a separate database/schema and port per worktree, inject secrets through the environment (never commit them), confirm all frozen files, and give each agent only the exact kickoff scope above. For Wave 2, the M2 API and `SourceProvider` contract must be merged and green first.

