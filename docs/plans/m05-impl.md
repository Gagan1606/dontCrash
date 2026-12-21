# M5 implementation plan — evidence integration and answer robustness

## Base and current behavior

- Worktree: `/home/gagan/projects/wt-m05-evidence-integration`
- Branch: `m05-evidence-integration`, based on integrated `origin/main` commit `f7e7d9f`.
- M3 (`5572394`) and M4 (`a36ddf1`) are both ancestors of this base.
- Current question flow is in `src/questions/service.mjs`. It searches database knowledge first and only calls the source provider when the DB query returns no rows. It validates that returned model claims reference source IDs in the evidence passed to the model, and the conversation repository persists the response and citations idempotently.
- This leaves M5 gaps: current-status questions do not refresh when DB evidence exists; weak or insufficient DB evidence is not combined with live evidence; a retrieval failure with no DB rows is converted to a generic unavailable answer; and there is no integration-level conflict disclosure or end-to-end coverage for the source-backed API path.

## Ownership and required scope addition

M5 owns `src/questions/orchestration/**`, `src/questions/evidence-validation/**`, `tests/e2e/**`, shared answer-flow integration tests, `docs/API.md`, and `docs/SOURCES.md` for integration corrections. It does not own `src/questions/service.mjs` under the current `docs/PLAN.md` list.

The existing service is the sole call site for question orchestration. M5 needs a minimal delegation change there to invoke the new owned orchestration module. **Requested scope addition:** authorize `src/questions/service.mjs` for only this delegation and dependency pass-through. No model adapter, repository, API route, contract, migration, shared type, configuration, or browser changes are planned. If that service change is not authorized, implementation must stop because an unreferenced orchestration module would not integrate M5 behavior.

## Planned behavior

1. Add an orchestration module that retrieves provenance-backed DB knowledge first, detects current-status requests, and calls the frozen `SourceProvider` only when DB evidence is absent/inadequate or freshness requires a live check.
2. Combine eligible DB and approved live records without changing the provider, model, public API, or database contracts. Keep network retrieval outside database transactions; the existing conversation repository already commits the user message before generation and persists the assistant message/citations afterward.
3. Add an evidence-validation module that accepts only nonempty claims with at least one source ID, requires every referenced ID to be among the supplied provenance-backed evidence, and returns a safe refusal when validation fails. No claims may be inferred from failed or partial retrieval.
4. On source failure, generate only from adequate DB evidence and disclose that the live check was unavailable. If no adequate DB evidence remains, return a safe limitation with no unsupported claims. Model/provider failures retain the repository’s safe unavailable-answer handling.
5. Detect material disagreements in retrieved records. When no controlling or superseding source is identified by available provenance, return a clear disagreement disclosure and citations to the records showing the difference; do not silently choose one value. Avoid source-priority rules not present in the reviewed registry.
6. Preserve original source IDs, URL, publisher, publication date, data period, and retrieval date through evidence selection and persisted API citations. Keep the existing idempotent replay behavior and user-scoped conversation persistence.

## Verification plan

The user directed that no test files be changed. Preserve all existing M1–M4 test files and run them unchanged against the real M5 PostgreSQL service. Use direct, non-persisted smoke commands with controlled local HTTP sources for M5-only paths; do not depend on public sites.

- Run the existing full suite before and after implementation.
- Directly exercise live fallback, persisted citations, idempotent replay, current-status DB/live combination, source-failure DB fallback, and numeric conflict disclosure with deterministic model/provider inputs and real PostgreSQL state.
- Existing endpoint coverage verifies validation, authentication, equal Consumer/Producer permissions, and cross-user denial. Assert persistence and side effects in the direct M5 checks.

## Verification and environment

- Use an M5-isolated PostgreSQL container and disposable `dontcrash_test` database on host port `55436`; do not use another worktree’s database or read `.env`.
- No Gemini key is needed for deterministic M5 end-to-end tests. Do not add dependencies.
- Implement the owned orchestration/validation modules and the authorized minimal service delegation, then rerun the full suite, `npm run typecheck`, `npm run lint`, and `npm run build`.
- Review the final diff to confirm no public API schema, DB schema/migration, M1–M4 behavior outside the explicit service delegation, or browser files changed.

## Documentation and risks

- Update `docs/API.md` to describe database-first/live fallback, current-status behavior, safe source-failure disclosure, citation provenance, and conflict handling without changing response schemas.
- Update `docs/SOURCES.md` to describe the integrated answer behavior and its evidence limits.
- Keep `docs/SPEC.md` unchanged unless implementation uncovers an approved behavior change; no such change is proposed.
- The DB retrieval layer currently returns keyword matches, not a formal adequacy score. M5 will use a small deterministic provenance/content sufficiency check and tests; it will not claim semantic completeness from keyword overlap alone.
- The source register may not contain enough distinct active records to demonstrate conflicts. Tests will provision controlled source rows/URLs in the isolated test database only; production conflict behavior will be limited to records actually returned by approved sources.

## Approval and implementation record

- The user approved this plan and the narrow `src/questions/service.mjs` scope addition.
- The user directed that no test files be changed; the existing tests were run unchanged.
- Implemented the orchestration and evidence validation modules, delegated the service to orchestration, and updated API/source integration documentation.
- The M5 branch is based on `f7e7d9f`; verification results are recorded in the task summary.
