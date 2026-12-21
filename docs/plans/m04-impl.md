# M4 implementation plan: approved-source retrieval

## Scope and constraints

Branch `m04-source-retrieval`, based on `main` at `6ae4e9b`. The implementation is limited to M4 ownership:

- `src/sources/**`
- `src/db/repositories/sources/**`
- `src/app/source-wiring.ts`
- `src/app.mjs` (minimal provider injection/wiring only)
- `src/questions/service.mjs` (minimal fallback invocation only)
- `tests/sources/**`
- `tests/fixtures/sources/**`
- `docs/SOURCES.md`

The M2 `SourceProvider` contract, source/source-record schema, public API, shared types, config, migrations, browser files, and question orchestration are frozen. Do not add dependencies without approval. Do not use public sites in deterministic tests.

## Implementation sequence after approval

1. Define the source registry from the SPEC allowlist as code owned by `src/sources/**`. Record exact domains, path prefixes, topics, publisher identity, and document formats. Reject a URL unless its parsed HTTPS origin and normalized pathname match an active exact registry entry. Do not accept redirects to an unregistered origin or path.
2. Implement the `SourceProvider.retrieve` contract from `src/questions/contracts/source-provider.mjs`. Keep the request shape and return/error types unchanged. Select only registered sources relevant to the request topics and return complete provenance fields.
3. Add a bounded direct HTTP fetcher with a short timeout, one retry for transient fetch/parse failures, response-byte limits, and content-type checks. Keep network operations outside DB transactions. Fail closed on partial, malformed, disallowed, or incomplete evidence.
4. Add lightweight HTML, CSV, and PDF text extraction using available dependencies only. Before selecting a parser, inspect installed dependencies. If a required parser dependency is absent, stop and report the dependency need for approval; do not alter package manifests or lockfiles.
5. Add source caching with a maximum age of 24 hours. Reuse fresh results; refresh stale results for `currentStatus` requests. Preserve published date, data period, retrieval time, canonical URL, publisher, and a stable content hash.
6. Implement persistence and version deduplication in `src/db/repositories/sources/**` against the existing M2 `sources` and `source_records` schema. Use parameterized SQL and short transactions; no migration or schema changes.
7. Add source construction in `src/app/source-wiring.ts`, then make only the minimal M4-authorized edits in `src/app.mjs` and `src/questions/service.mjs` to inject the provider and invoke it after database-first retrieval when evidence is insufficient. Preserve the frozen public API and source-provider contract. Keep network calls outside DB transactions and retain the current safe limitation behavior on provider failure.
8. Add deterministic fixtures for each supported format and controlled-local-server tests for HTTP behavior. Write `docs/SOURCES.md` with registry scope, caching/freshness, supported parsing behavior, provenance fields, and limitations.

## Tests and verification

Write tests first. Unit tests cover exact allowlist and path enforcement, normalization, topic selection, hash/deduplication/version rules, cache age/current-status behavior, and parsing. Integration tests use a controlled local HTTP server and a real isolated PostgreSQL instance; they cover success, disallowed host/path, redirect rejection, unsupported content type, oversize, timeout, one transient retry, malformed and partial documents, source dates, and persisted provenance/version state. Assert repository database effects, not only returned status/results.

After approval: run the new tests first and show the expected pre-implementation failures; implement; rerun M4 tests; run lint and typecheck from this worktree. Use only this worktree's configured test database and environment; do not read `.env`, reset/drop databases, or run tests against another worktree's database. At the end, run the full suite across all milestones after M3/M4 integration is available, and report results.

## Risks and scope boundaries

- **Minimal wiring is authorized for M4.** `src/app.mjs` and `src/questions/service.mjs` are added to M4 scope only for source-provider construction/injection and database-first fallback invocation. No other edits to those files are in scope. No M3-owned path (`web/**`, `tests/browser/**`, or `docs/CLIENT.md`) is touched, so there is no M3 overlap.
- The SPEC lists publishers and domains but not exact page paths or confirmed formats. Register only reviewed exact scopes and keep uncertain paths disabled until supported by the reviewed source register. No blanket domain crawl.
- PDF extraction depends on an available lightweight parser; package changes are outside ownership and require approval.
- Publication dates and data periods can be absent or ambiguous. Preserve `null`; do not infer dates.
- The current M2 `SourceProviderResult` has only `records` and `cacheHit`; it does not specify partial/failure metadata. Treat failures as rejected calls via the existing `SourceProviderError` type and return no partial records. Do not change the frozen type.

## Affected files

Planned implementation files are exactly: `src/sources/**`, `src/db/repositories/sources/**`, `src/app/source-wiring.ts`, `src/app.mjs` (minimal wiring only), `src/questions/service.mjs` (minimal fallback only), `tests/sources/**`, `tests/fixtures/sources/**`, and `docs/SOURCES.md`, plus this user-requested planning file `docs/plans/m04-impl.md`. There is no M3 file overlap. If work requires any other path, stop and report before editing.
