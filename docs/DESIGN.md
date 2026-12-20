# dontCrash System Design

This design follows `docs/SPEC.md` and the product decisions in `docs/DECISIONS.md`. It targets a robust demo with a small codebase, a single application instance, direct retrieval from a reviewed source list, per-user persistent conversations, and a replaceable model provider. It does not introduce observability infrastructure.

## 1. System architecture

### 1.1 Shape

Use a **modular monolith**: one application process exposes the HTTP API and hosts the assistant workflow. Keep modules separated in code by responsibility, but deploy them together.

```mermaid
flowchart LR
    U[Consumer or Producer] -->|HTTPS| API[Application API]
    API --> Auth[Session authentication and user scoping]
    API --> Chat[Question workflow]
    Chat --> DB[(PostgreSQL)]
    Chat --> Registry[Reviewed source registry]
    Chat --> Fetch[Direct HTTP fetch and lightweight parsers]
    Fetch --> Official[Approved Indian sources]
    Chat --> ModelPort[Provider-neutral model interface]
    ModelPort --> Gemini[Gemini adapter for demo]
    Chat --> DB
```

The question workflow is:

1. Authenticate the user and load their conversation using user-scoped database queries.
2. Validate the question and persist it with an idempotency key.
3. Search current database knowledge and source provenance first.
4. If evidence is missing, insufficient, unprovenanced, or a current-status request requires a refresh, resolve relevant entries in the source registry and fetch only those URLs.
5. Parse supported HTML, CSV, or PDF content with small local libraries. Retry one transient fetch/parse failure once. Do not use partial or unapproved content as evidence.
6. Give the selected evidence to the model through a provider-neutral interface. Require a structured answer containing text and source references, then validate that every material claim maps to retrieved evidence.
7. Persist the assistant answer and citation links; return it to the user.

External network calls happen outside database transactions. Save the user question before retrieval; save the answer and its citations together in a short transaction after generation. If retrieval or model generation fails, persist a user-visible failure/limitation answer where possible so the conversation remains coherent.

### 1.2 Modules

- **HTTP/API:** Request validation, API version routing, session cookie handling, pagination, and error mapping.
- **Identity:** Password verification, session issue/revoke, and user role lookup. Account provisioning is an administrator task, not a public signup flow.
- **Conversation service:** User-scoped read/write operations for conversations and messages.
- **Question service:** Coordinates database-first retrieval, source retrieval fallback, model call, evidence validation, and persistence.
- **Knowledge repository:** Searches curated database knowledge and its source records; updates versions and provenance.
- **Source registry and fetcher:** Holds allowed URL scopes and source metadata; fetches directly with strict timeouts, size limits, content-type checks, and one retry.
- **Model adapter:** A small provider-neutral interface with a Gemini implementation for the demo. Provider-specific request types, SDK calls, and response parsing stay inside the adapter.

### 1.3 Why this architecture

One deployable application keeps local setup and demo operations simple. A modular monolith still gives the retrieval, model, and persistence boundaries needed for source validation and model replacement. Direct HTTP retrieval matches the bounded source list and avoids a crawler platform. PostgreSQL is selected as the default durable store because persistent conversations, source provenance, version history, and text search fit a relational database.

### 1.4 Major architecture decisions and alternatives

| Decision | Selected | Alternative 1 and why rejected | Alternative 2 and why rejected |
|---|---|---|---|
| Deployment shape | One modular application service | Separate API, ingestion, and agent services: rejected because independent deployment and service coordination add cost without demo-scale benefit. | Serverless function per workflow: rejected because it complicates long-running retrieval/model calls and local setup. |
| Database | PostgreSQL as the default database | SQLite: rejected as the default because concurrent conversation writes and future deployment/migration are less representative of the project’s documented Postgres test environment. | Managed cloud database: rejected because it introduces cloud credentials, cost, and provider setup the spec excludes. |
| Retrieval | Direct HTTP against exact registered source scopes with lightweight parsers | Hosted scraper service: rejected because it adds a vendor, credentials, and broad crawling behavior. | General web search API: rejected because results are not limited to approved evidence and add another credential/provider. |
| Model access | Provider-neutral interface; Gemini adapter configured for demo | Direct Gemini calls in question-handling code: rejected because they couple prompt, response, and error handling to one vendor. | Build multiple adapters and routing/failover now: rejected because it adds complexity before a second provider is needed. |
| Evidence validation | Validate model output against retrieved source records and citations before saving | Trust model-generated citations: rejected because citations can be fabricated or detached from source records. | Build a separate claim-verification model: rejected because it adds a second model call and does not guarantee correctness. |
| Source cache | Small in-process cache with 24-hour maximum age | Redis: rejected because one demo instance does not need a separate cache service. | No cache: rejected because it repeats remote requests and cannot satisfy the specified freshness window efficiently. |
| Async processing | Synchronous answer request with bounded fetch/model timeouts | Job queue: rejected because it adds a broker/worker and user-facing job state. | Unbounded synchronous calls: rejected because slow upstream sources could hold requests indefinitely. |

## 2. Data model

PostgreSQL is the design default. Store normalized records and source provenance separately from conversation text. Use UUID public identifiers; do not expose sequential database IDs.

### 2.1 Entities

| Entity | Main fields | Relationships and purpose |
|---|---|---|
| `users` | `id`, `email`, `password_hash`, `role`, `created_at`, `disabled_at` | One user owns many conversations. Role is `consumer` or `producer`; both currently have the same capabilities. |
| `sessions` | `id`, `user_id`, `token_hash`, `created_at`, `expires_at`, `revoked_at` | Server-side sessions. Store a hash of the cookie token, not the raw token. |
| `conversations` | `id`, `user_id`, `title`, `created_at`, `updated_at` | A user-owned persistent thread. |
| `messages` | `id`, `conversation_id`, `sequence_no`, `role`, `content`, `created_at`, `status`, `idempotency_key` | Ordered user/assistant messages. Assistant citations are represented by separate evidence links. |
| `sources` | `id`, `publisher`, `domain`, `allowed_path_prefix`, `topic`, `source_type`, `active`, `reviewed_at` | Reviewed publisher and permitted URL scope. |
| `source_records` | `id`, `source_id`, `canonical_url`, `external_record_id`, `title`, `published_at`, `data_period`, `retrieved_at`, `content_hash`, `content_text`, `metadata` | A fetched official document/record and its dates and provenance. Retain versions by content hash. |
| `knowledge_items` | `id`, `topic_key`, `title`, `body`, `active_version_id`, `created_at`, `updated_at` | Frequently requested information used by database-first retrieval. |
| `knowledge_versions` | `id`, `knowledge_item_id`, `version_no`, `body`, `created_at`, `superseded_at` | Versioned knowledge so earlier answers remain traceable after a replacement. |
| `knowledge_sources` | `knowledge_version_id`, `source_record_id` | Many-to-many provenance from a knowledge version to original source records. |
| `message_citations` | `message_id`, `source_record_id`, `claim_ref`, `display_order` | Links an assistant answer and its material claims to exact evidence. |
| `idempotency_records` | `user_id`, `key`, `request_hash`, `response_status`, `response_body`, `created_at`, `expires_at` | Replays the original result for duplicate write requests and rejects reuse of a key with a different payload. |

### 2.2 Indexes and constraints

| Index or constraint | Why it is needed |
|---|---|
| Unique index on `users(email)` using normalized lowercase email | Fast login lookup and prevents duplicate accounts differing only by case. |
| Unique index on `sessions(token_hash)`; index on `sessions(user_id, expires_at)` | Resolve a session securely and find/revoke a user’s live sessions. |
| Index on `conversations(user_id, updated_at DESC, id DESC)` | Lists a user’s newest conversations in stable order without reading another user’s rows. |
| Unique constraint on `messages(conversation_id, sequence_no)` | Preserves a deterministic message order within a conversation. |
| Index on `messages(conversation_id, created_at, id)` | Cursor-paginates messages in a conversation. |
| Unique constraint on `(user_id, idempotency_key)` in `idempotency_records` | Makes repeated write requests safe for each user. |
| Index on `idempotency_records(expires_at)` | Removes expired idempotency records. |
| Index on `sources(active, topic)` | Finds active registered sources relevant to a question. |
| Index on `source_records(source_id, retrieved_at DESC)` | Finds recent versions from a source and supports cache freshness checks. |
| Unique constraint on `(source_id, canonical_url, content_hash)` | Deduplicates identical fetched content while retaining changed versions. |
| Unique constraint on `(knowledge_item_id, version_no)` and index on `knowledge_versions(knowledge_item_id, superseded_at)` | Maintains version ordering and finds the active knowledge version. |
| GIN full-text index on a normalized search document built from active knowledge title/body and selected source text | Supports simple local PostgreSQL text retrieval without a vector database or embedding service. Rebuild/update the indexed document when a version changes. |
| Index on `message_citations(message_id, display_order)` | Loads citations in display order with an answer. |
| Index on `message_citations(source_record_id)` and `knowledge_sources(source_record_id)` | Finds answers/knowledge that depend on a source record when it changes or is withdrawn. |

Use parameterized queries. Every conversation/message query must scope by authenticated `user_id`; UUIDs are identifiers, not authorization. Do not add vector indexes, a separate search cluster, or Redis to the demo. PostgreSQL full-text search plus curated aliases/topic keys is the initial retrieval method. A no-result or low-confidence retrieval falls through to registered-source retrieval rather than inventing an answer.

## 3. API design principles

The API is JSON over HTTPS. The browser client uses the same API as other clients. All endpoints validate external input and return the same error envelope.

### 3.1 Versioning

- Prefix endpoints with `/api/v1`.
- Add compatible optional fields without changing existing meaning.
- Introduce `/api/v2` only for breaking request/response or authorization changes.
- Do not version by query parameter or content negotiation for this demo.

### 3.2 Initial endpoint set

| Method and path | Purpose |
|---|---|
| `POST /api/v1/auth/login` | Verify credentials and issue a session cookie. |
| `POST /api/v1/auth/logout` | Revoke the current session and clear the cookie. |
| `GET /api/v1/auth/me` | Return the current user’s public identity and role. |
| `GET /api/v1/conversations` | List the current user’s conversations. |
| `POST /api/v1/conversations` | Create an empty conversation. |
| `GET /api/v1/conversations/{conversationId}/messages` | List messages and citations for an owned conversation. |
| `POST /api/v1/conversations/{conversationId}/messages` | Submit a question and return/persist the assistant answer and citations. |

Do not expose source ingestion/admin endpoints publicly in the demo. Source registry and knowledge updates are seeded or performed through a trusted local/admin mechanism.

### 3.3 Pagination

- Use opaque cursor pagination for conversation and message lists; page size defaults to 20 and is capped at 100.
- Sort conversations by `(updated_at DESC, id DESC)` and messages by `(sequence_no ASC)`.
- Return `items` and `nextCursor`; omit `nextCursor` when there are no more results.
- Cursors encode the last sort key and are validated. They do not grant access; authorization is checked on every request.

### 3.4 Error format

Use one envelope for all non-2xx responses:

```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "The request is invalid.",
    "details": [{ "field": "question", "reason": "required" }]
  }
}
```

`details` is optional. Never include stack traces, SQL, provider response bodies, secrets, or internal implementation details. Use standard HTTP status codes and stable machine-readable `code` values.

| Status | Typical code |
|---|---|
| 400 | `INVALID_REQUEST` |
| 401 | `UNAUTHENTICATED` |
| 403 | `FORBIDDEN` |
| 404 | `NOT_FOUND` (also used to avoid revealing another user’s conversation) |
| 409 | `IDEMPOTENCY_CONFLICT` |
| 422 | `VALIDATION_ERROR` |
| 429 | `RATE_LIMITED` |
| 502 | `UPSTREAM_UNAVAILABLE` |
| 504 | `UPSTREAM_TIMEOUT` |
| 500 | `INTERNAL_ERROR` |

### 3.5 Idempotency for writes

- Require an `Idempotency-Key` header for `POST /api/v1/conversations` and `POST /api/v1/conversations/{id}/messages`.
- Scope keys to the authenticated user and endpoint operation. Store a request hash and the completed response for 24 hours.
- A repeated key with the same request hash returns the stored response without creating a second conversation/message or calling the model again.
- A repeated key with a different request hash returns `409 IDEMPOTENCY_CONFLICT`.
- Keep the idempotency record and created database rows in one short transaction. Do not hold a transaction open while retrieving sources or calling the model. For a message request, persist an in-progress idempotency state; then atomically save the assistant response and replayable result after the model call. Concurrent duplicate requests wait briefly for the first result or return a retryable conflict/processing response.
- Source ingestion/upsert uses `(source_id, canonical_url, content_hash)` uniqueness instead of client idempotency keys.

### 3.6 API decision alternatives

| Decision | Selected | Alternative 1 and why rejected | Alternative 2 and why rejected |
|---|---|---|---|
| API versioning | URL prefix `/api/v1` | Version in a custom header: rejected because it is less visible in logs, browser tooling, and simple manual requests. | Query-parameter versioning: rejected because it mixes contract version with endpoint options and is easy to omit. |
| Pagination | Opaque cursor tied to the stable database sort order | Offset/limit: rejected because inserts between page requests can duplicate or skip conversation/message rows. | Return all rows: rejected because persistent conversation history can grow without bound. |
| Error responses | One JSON error envelope with stable code and safe message | Different response shapes per endpoint: rejected because clients need repeated parsing logic. | Return raw framework/provider errors: rejected because it leaks internals and produces unstable client behavior. |
| Write idempotency | Persist user-scoped idempotency key, request hash, and result for retryable creates/question submissions | No idempotency: rejected because a retried question can create duplicate messages and call the model twice. | Queue-based exactly-once processing: rejected because it requires broker/worker infrastructure beyond the demo. |

## 4. Authentication and authorization

### 4.1 Authentication (AuthN)

- Email/password accounts are provisioned by the demo administrator. There is no public signup, social login, or SSO.
- Hash passwords with an adaptive password-hashing algorithm. Never store or log plaintext passwords.
- After login, issue a cryptographically random opaque session token in a `Secure`, `HttpOnly`, `SameSite=Lax` cookie. Store only a hash of the token in `sessions`.
- Rotate/revoke the session on logout. Use a bounded session lifetime and refresh it only after authenticated activity. **Default:** 7-day absolute lifetime, with session invalidation on password change or account disable.
- Apply the SPEC login attempt limit. Enforce CSRF protection for cookie-authenticated state-changing requests using a same-site policy plus a CSRF token/header.
- Use HTTPS/TLS 1.2+ outside localhost.

### 4.2 Authorization (AuthZ)

- The authenticated user ID is the ownership boundary. Conversation and message reads/writes always include `user_id` in the database query.
- Return `404 NOT_FOUND` when a conversation exists but belongs to another user, so the API does not reveal its existence.
- Consumer and Producer roles are stored on the account but have the same permissions in the demo. Role is returned by `/auth/me` and may inform answer framing; it does not bypass ownership checks or unlock distinct data.
- Source registry and knowledge update operations are not exposed to normal users. Only a trusted local/admin provisioning path may change those records.
- Do not implement tenant IDs or organization administration: the product is single-tenant.

### 4.3 Auth alternatives

| Decision | Selected | Alternative 1 and why rejected | Alternative 2 and why rejected |
|---|---|---|---|
| User authentication | Local email/password and server-side sessions | No authentication: rejected because persistent conversations must be isolated by user. | Managed identity provider/OAuth: rejected because it needs another service, credentials, and setup beyond a demo. |
| Session storage | PostgreSQL session table with hashed opaque tokens | Stateless JWT access tokens: rejected because logout/revocation and account disable are harder to enforce. | Redis sessions: rejected because it adds a separate service for a small demo. |
| Role permissions | Same data access and workflow for Consumer/Producer; ownership checks apply equally | Role-specific APIs and policies: rejected because the spec states there is no workflow difference. | No role field: rejected because the product requirements identify the two roles and answer framing may use them. |

## 5. Credentials, plugins, and required resources

### 5.1 Credentials and secrets

| Credential/resource | Needed for | Availability in the current workspace |
|---|---|---|
| `GEMINI_API_KEY` | Demo model adapter | `requirements.md` says the user has a Gemini key. The actual secret is not available for inspection here and must be supplied through the runtime environment. `.env` was not read. |
| `DATABASE_URL` or equivalent PostgreSQL connection values | Persistent users, sessions, conversations, knowledge, and provenance | Not present in the visible workspace. A PostgreSQL instance and connection credentials still need to be provided or set up. |
| `SESSION_SECRET` / session signing or encryption secret | Secure cookie/session operations if the chosen framework requires it | Not present in the visible workspace; generate a high-entropy secret at setup. |
| Demo user email/password bootstrap values | Create the initial Consumer and Producer accounts | Not provided. Create through a local trusted provisioning command or seed process; do not commit credentials. |
| HTTPS certificate/domain | Remote demo access | Not required for localhost. Required if hosted publicly; hosting provider/domain are not specified. |
| Backup destination credentials | Off-machine daily backups | Not needed for a local-only demo; required if backups are stored in a remote service. No remote backup service is selected. |
| Additional model-provider keys | Switching the provider-neutral adapter to another model | Not required for Gemini demo. A key is needed only if another provider is selected. |
| Source website credentials | Fetching approved public source pages | None expected for the listed public sources. If a source requires an account or access not already authorized, exclude it rather than request or bypass access. |

Never place secrets in source control or documentation. The workspace has no `.env.example` file, and project files do not yet define the exact environment-variable contract. Do not read `.env`; document variable names and safe placeholders in a future `.env.example` when implementation begins.

### 5.2 Plugins and external integrations

- No ChatGPT/Codex plugin is required to build or run the product.
- No scraper platform, search API, AWS service, Redis, vector database, analytics product, or monitoring service is required.
- Required external API: Gemini for the current demo configuration. The provider-neutral interface permits replacing it later without changing the question workflow.
- Approved source websites are public data sources, not plugins. Their access terms and authorization must be checked before each source is enabled.

### 5.3 Other resources and current permissions

| Resource | Needed | Currently available / remaining |
|---|---|---|
| Project files/runtime | Application source, package manifest, runtime version, and environment example | Only documentation files are present in the workspace; no source tree, package manifest, or runtime setup is available yet. |
| PostgreSQL | Persistent relational storage and full-text search | Not provisioned or visible. Instance, credentials, schema setup, and backup path are still needed. |
| Basic HTTP and parsers | Outbound HTTPS, HTML/CSV/PDF text extraction for registered sources | Network access is available in the execution environment. Runtime libraries and actual source-format support are not present/verified because the project has no manifest or source code. |
| Gemini access | Outbound HTTPS to Gemini API | Network access is available; key presence/value is not verified. |
| Deployment host | Optional for a remote demo | None selected or provisioned. Local run is possible once app/runtime/database files exist. |
| Source permission review | Confirm each exact URL and planned access is allowed | Not a tool permission. Must be confirmed before enabling source retrieval; no bypassing authentication or access controls. |
| File permissions | Create/update project docs and later project files | Write permission is available under `/home/gagan/projects/dont_crash` and `/tmp`. This task is authorized to create `docs/DESIGN.md`. |
| Elevated/system permissions | Install system services or deploy to external infrastructure | Not currently granted. No elevated action is required to create this design document. |

## 6. Decisions requiring owner choice

The design uses defaults to remain actionable. These are the decisions that cannot be verified from the current docs-only workspace and could change implementation:

1. **Database:** PostgreSQL is the default because project instructions mention Postgres integration tests. Confirm PostgreSQL, or choose SQLite for the smallest local setup. The codebase and DB connection are not present yet.
2. **Runtime/framework and deployment:** No package manifest or application code exists in the visible workspace. Confirm the intended runtime/framework and whether the demo is local-only or hosted before implementation.
3. **Credential delivery:** Confirm how `GEMINI_API_KEY`, database credentials, session secret, and demo user credentials will be provided securely. The Gemini key is said to exist, but its value is not available to this workspace.
4. **Conversation deletion:** The SPEC decisions currently retain conversations until admin removal. Confirm whether the demo needs a user-facing delete option or an account/data retention period.
5. **Source authorization:** Confirm source access terms/authorization for each exact URL before live retrieval is enabled, especially the SIAM voluntary-recall dataset. If authorization cannot be established, remove that source from the active registry.
6. **Public hosting:** If the demo needs external access, provide the host/domain and approve the required deployment credentials and backup location. Otherwise keep it local.

