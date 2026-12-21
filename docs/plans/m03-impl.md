# M3 implementation plan — Consumer/Producer web client

## Base and boundary

- Worktree: `/home/gagan/projects/wt-m03-client-ui`
- Branch: `m03-client-ui`, based on `main` at M2 commit `6ae4e9b`.
- Implement only `web/**` and client/browser tests under `tests/browser/**`; update `docs/CLIENT.md` as listed in M3 Owns.
- The owner explicitly authorized new deployment files for M3, provided no existing M1/M2 application files are edited. Keep deployment integration under `web/**` so it does not overlap M4.
- Consume the frozen M1/M2 API contracts. Do not change API, database, shared types, config, package scripts, or dependencies.

## Existing behavior and integration constraint

The M2 API provides session-cookie login/logout/current-user and persistent conversation endpoints. Consumer and Producer roles have the same capabilities; conversation ownership is scoped to the authenticated user. M2 returns answer citations with title, publisher, original URL, publication date, data period, and retrieval time.

The repository has no `web/**` files, browser test framework, or static asset route. `src/app.mjs` only routes API requests and does not serve the web client; it also does not configure CORS. The approved solution is to add a standalone same-origin static/API reverse proxy under `web/**` (for example, `web/Dockerfile` and `web/Caddyfile`) that serves the client and proxies `/api/*` to a configured M2 API origin. This keeps existing M1/M2 application code unchanged and avoids CORS. Do not edit prior server, package, config, or deployment files outside the new M3-owned web assets.

## Proposed UI

Once the hosting boundary is authorized, build a dependency-free responsive client using browser-native HTML, CSS, and JavaScript modules:

1. Add a sign-in form with client-side email/password validation and API error display.
2. Load `/api/v1/auth/me` on startup; show the sign-in view when unauthenticated and a recoverable error for network/server failures.
3. Provide logout, role-aware greeting/copy for Consumer and Producer, conversation list, and create-conversation action.
4. Show ordered conversation messages; render answer citations as external links with source title, publisher, publication/data period, and retrieval date.
5. Add question submission with loading, empty/invalid input, API failure, and retry states. Keep focus and keyboard navigation usable.
6. Keep session tokens in the HttpOnly cookie managed by the API; do not store credentials or session tokens in browser storage.

## Test-first plan

Before UI implementation, write client tests under `tests/browser/**` for:

- Input validation and rendering of consistent API errors.
- Session startup, unauthenticated sign-in state, login/logout, and failed/slow request recovery.
- Conversation creation/list/history and correct rendering of answer citations and source dates.
- Consumer and Producer parity, plus proving the UI only displays the authenticated user's API history.
- Keyboard-accessible sign-in, conversation selection, and question submission.

For API-backed browser integration, use the M2 API connected to this worktree's isolated real PostgreSQL test database. Do not mock the database. API requests may be stubbed only in client-only tests. No external model key is required for auth/history checks; citation rendering should use a real API response backed by persisted source/citation rows.

## Verification

- Run client unit/browser tests and real-API integration tests against the isolated M3 database.
- Build and smoke-check the new web deployment image/proxy with a configured M2 API upstream; do not change existing deployment setup.
- Run lint and typecheck without changing shared package/config files.
- Exercise both roles, session expiry/unauthenticated redirect, question flow, source-link behavior, narrow/mobile layout, and keyboard-only navigation in a real browser.
- Run the full milestone suite after M3/M4 are integrated, as requested.

## Risks and decisions needed

- **Blocking:** The M3 Owns list excludes the server/deployment change needed to serve the UI or enable same-origin/API access. Please authorize one concrete approach before implementation: (a) add static web serving in an M1 server file, or (b) allow a separate client host and the corresponding M1 API CORS/deployment change. M3 will not modify those files without that scope authorization.
- No browser automation dependency exists, and M3 does not own `package.json`. Keep tests dependency-free if a supported browser runner is already available; otherwise request approval for the necessary test tooling before adding it.
- API and database contracts remain frozen. Any required API field or endpoint change stops M3 and is routed through a sequential contract update.
