# M6 implementation plan — demo hardening and recovery proof

## Base and current state

- Worktree: `/home/gagan/projects/wt-m06-demo-hardening`
- Branch: `m06-demo-hardening`, based on the M5-integrated `main` merge commit `6b92c674` (M5 PR #3).
- The worktree is clean. M5 is integrated in this base.
- Existing project checks are `npm test`, `npm run typecheck`, `npm run lint`, and `npm run build`. CI runs those checks and `npm audit --audit-level=high`; there is no release workflow yet.
- `docker-compose.yml` currently provisions PostgreSQL only. The M3 web image and Caddy proxy exist, but there is no API image or `deploy/**` stack. No `tests/performance/**`, `tests/security/**`, backup/restore scripts, or `docs/OPERATIONS.md` exist.
- Login uses an in-process 5-attempt/15-minute limiter. `COOKIE_SECURE` defaults to secure cookies in production. I found no per-user limit on question submissions or conversation creation.
- `.env.example` contains local placeholders only. I did not read `.env`; no M6 `.env` exists in this worktree.

## Ownership and requested scope addition

M6 owns `tests/performance/**`, `tests/security/**`, `deploy/**`, `scripts/backup/**`, `scripts/restore/**`, `.github/workflows/release.yml`, and `docs/OPERATIONS.md`. API and DB contracts remain frozen.

The M6 security goal and `docs/AGENTS.md` require write-endpoint rate limiting, and SPEC NFR-8 requires per-user limits of 10 question submissions per minute and 100 per hour. These limits are missing, and the relevant application files are outside M6 Owns.

**Requested scope addition:** authorize minimal changes to `src/api/v1/conversations/routes.mjs` for per-user limits on question submissions and conversation creation. The existing login limit remains unchanged. Use the existing in-process limiter pattern for this single-instance demo, return the established `429 RATE_LIMITED` error envelope, and add security coverage under M6-owned tests. No API schema, database schema, or shared config change is planned.

## Planned work after approval

1. Add repeatable security checks under `tests/security/**` for production session-cookie flags/configuration, login and write rate-limit behavior, ownership isolation regression, tracked-secret detection, and dependency audit invocation. Reuse existing dependencies and test conventions.
2. Add a production API image and local production compose stack under `deploy/**`. The stack will run the M5 API, the existing Caddy web image, and PostgreSQL with explicit health dependencies, persistent DB storage, private service networking, and runtime-only secret injection. Caddy will be configured for local HTTP in the local proof; hosted TLS will require the chosen public host/domain.
3. Add lightweight performance checks under `tests/performance/**` using real PostgreSQL and deterministic model/local controlled-source fixtures. Measure 100 database answer requests, approved-source answer requests, 1 request/second sustained load, 5 requests/second bursts for up to 60 seconds, and 10 concurrent clients. Report model-stub measurements separately from a real Gemini run; do not claim real-model latency without the key and completed run.
4. Add `scripts/backup/**` to create timestamped compressed `pg_dump` backups with restrictive file permissions and a documented host-scheduled daily invocation. Do not delete or rotate existing backup files automatically.
5. Add `scripts/restore/**` that restores only into a new, empty disposable database, refuses a nonempty target, and verifies schema plus representative persisted rows. Never drop or overwrite a database. Record observed backup/restore duration and the backup timestamp used to establish RPO/RTO evidence.
6. Add `.github/workflows/release.yml` for release checks, container build validation, security checks, and artifact packaging. Do not publish or deploy to a registry/host until that destination is selected and credentials are supplied.
7. Write `docs/OPERATIONS.md` for configuration, secret injection, account provisioning, local/hosted deployment, TLS requirements, backup scheduling, restore, rollback, and evidence from the checks.

## Verification

- Use a dedicated M6 PostgreSQL test service/database on host port `55437`; do not use another worktree’s database, read `.env`, or run destructive DB operations.
- Run the existing full suite across M1–M5 plus M6 security/performance checks, `npm run typecheck`, `npm run lint`, and `npm run build`.
- Build and smoke-check the local production compose stack, including web-to-API routing, health readiness, persistent conversation behavior, and shutdown/restart persistence.
- Run backup and restore only against a disposable M6 database. Verify restored users/conversations/messages/citations and source provenance with SQL queries.
- Record p95 and load measurements with request profile, timestamp, host/container resources, whether the model was stubbed or real, source fixture behavior, and database used.
- Verify that no secrets or credentials are present in tracked files. Do not run a deployment to an external environment until its target is approved and credentials are available.

## Environment gaps and risks

- **Hosted demo target:** No host, domain, deployment credentials, TLS certificate path, or registry destination is documented. Local container deployment can be proven without those values, but hosted TLS and external deploy/rollback cannot be demonstrated until the target is supplied.
- **Backup destination:** No off-machine backup destination or credentials are selected. The planned script and local restore proof can validate backup integrity, but they do not prove off-machine durability. Choose a destination if the recovery proof must include remote storage.
- **Gemini credential:** `.env.example` leaves `GEMINI_API_KEY` empty and the secret is not available for inspection. Deterministic performance tests can use the model port, but real end-to-end latency and live model availability cannot be measured without runtime secret injection.
- **Rate-limit source ownership:** The required route changes are outside M6 Owns and need approval as the explicit narrow scope addition above. Without that addition, M6 can only report the NFR-8 gap, not fix it.
- **Load-test meaning:** Stub-model and controlled-source measurements establish local application/database behavior only. They do not establish NFR-1 end-to-end latency through Gemini or public source sites.
- **Backup safety:** Restore must be tested against a newly created disposable database. Existing databases and backup files remain untouched.

## Approval needed before implementation

Please approve this plan and its narrow `src/api/v1/conversations/routes.mjs` scope addition. The hosted deployment and backup destination are also needed to complete those external acceptance claims; until supplied, implementation can prove only the local container and backup/restore flows.
