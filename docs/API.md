# API v1: conversations and questions

All routes use the M1 session cookie and JSON error envelope. Consumer and Producer accounts have identical permissions. Each conversation query includes the authenticated user's ID; a conversation owned by another user returns `404 NOT_FOUND`.

## `GET /api/v1/conversations`

Lists the authenticated user's conversations by `updatedAt DESC, id DESC`.

Query parameters:

- `limit`: optional integer from 1 to 100; defaults to 20.
- `cursor`: optional opaque cursor from the previous response.

Response `200`:

```json
{
  "items": [{
    "id": "uuid",
    "userId": "uuid",
    "title": "New conversation",
    "createdAt": "2026-12-21T00:00:00.000Z",
    "updatedAt": "2026-12-21T00:00:00.000Z"
  }],
  "nextCursor": "opaque-value"
}
```

`nextCursor` is omitted when there are no more rows.

## `POST /api/v1/conversations`

Creates an empty conversation. Requires an `Idempotency-Key` header of 1–128 ASCII letters, digits, `.`, `_`, `~`, or `-`. Keys are scoped to user and operation and retained for 24 hours.

Request:

```json
{ "title": "Optional title" }
```

The title is optional and defaults to `New conversation`; if supplied it must contain 1–120 characters after trimming.

Response `201`:

```json
{ "conversation": { "id": "uuid", "userId": "uuid", "title": "Optional title", "createdAt": "...", "updatedAt": "..." } }
```

The same key and payload replays the original response without another row. Reusing the key with a different payload returns `409 IDEMPOTENCY_CONFLICT`.

## `GET /api/v1/conversations/{conversationId}/messages`

Lists messages in ascending sequence order. Uses `limit` and opaque `cursor` query parameters as above. A message includes `id`, `role`, `content`, `createdAt`, and `citations`. A citation contains the source record ID, title, publisher, original URL, publication date, data period, and retrieval time. `nextCursor` is omitted when there are no more rows.

Response `200`:

```json
{
  "items": [{
    "id": "uuid",
    "role": "assistant",
    "content": "Answer supported by the retrieved evidence.",
    "createdAt": "...",
    "citations": [{
      "id": "uuid",
      "title": "Official document",
      "publisher": "Publisher",
      "url": "https://example.gov.in/document",
      "publishedAt": "2024-01-01",
      "dataPeriod": null,
      "retrievedAt": "..."
    }]
  }]
}
```

## `POST /api/v1/conversations/{conversationId}/messages`

Submits a question. Requires the same `Idempotency-Key` format and scope rules as conversation creation. The question must be a non-empty string of at most 4,000 characters.

Request:

```json
{ "content": "What does the available evidence say about motor insurance?" }
```

The service saves the user message before retrieval/model generation. It then saves the answer, its citations, and the replayable response in a short transaction. Identical retries return the saved pair without calling the model again. Key reuse with changed conversation/question returns `409 IDEMPOTENCY_CONFLICT`; an in-flight duplicate returns `409 REQUEST_IN_PROGRESS` and may be retried with the same key.

Response `201`:

```json
{
  "messages": [
    { "id": "uuid", "role": "user", "content": "...", "createdAt": "...", "citations": [] },
    { "id": "uuid", "role": "assistant", "content": "...", "createdAt": "...", "citations": [] }
  ]
}
```

The answer flow searches provenance-backed database knowledge first. It uses approved-source retrieval when no usable database evidence is available, when a generated database answer cannot be validated against its cited evidence, or when the question requests current status. Current-status lookups use the source provider's freshness policy and include available publication, data-period, and retrieval dates in the persisted citations.

Every generated material claim must cite one or more evidence records supplied to the model, and every cited record must have a publisher, title, original URL, and nonempty source text. Claims that cite unknown records or cannot be matched to their cited evidence are refused. If relevant records contain a clear topical numeric disagreement, the API returns a disagreement statement citing both records and does not choose one value without source-priority evidence.

If an approved-source lookup fails, the service answers only from validated database evidence and adds a live-check-unavailable disclosure. If no such database evidence is available, it persists a safe limitation answer with no citations. Identical idempotency-key retries return the original persisted question/answer pair without repeating retrieval or model generation.

The default adapter reads `GEMINI_API_KEY` from the process environment and calls Gemini 3.5 Flash-Lite using the provider-neutral model port. The key is optional at startup; without it, answer requests that need generation persist a safe provider-unavailable limitation response. Google currently lists Gemini 3.5 Flash-Lite as a stable, fast, cost-efficient model in its [model catalog](https://ai.google.dev/gemini-api/docs/models).

## Errors

All non-2xx responses use the M1 envelope:

```json
{ "error": { "code": "VALIDATION_ERROR", "message": "The request is invalid.", "details": [{ "field": "content", "reason": "..." }] } }
```

| Status | Code |
|---|---|
| 400 | `INVALID_REQUEST`, `INVALID_JSON` |
| 401 | `UNAUTHENTICATED` |
| 404 | `NOT_FOUND` |
| 409 | `IDEMPOTENCY_CONFLICT`, `REQUEST_IN_PROGRESS` |
| 415 | `UNSUPPORTED_MEDIA_TYPE` |
| 422 | `VALIDATION_ERROR` |
| 500 | `INTERNAL_ERROR` |

## Internal source-provider contract

`SourceProvider.retrieve` accepts a question, relevant topics, and whether the question requests current status. It returns records with publisher, canonical URL, title, publication/data dates, retrieval time, content hash, and text. It reports only approved-source data. M4 owns HTTP enforcement, format parsing, retries, caching, URL scope, and persistence integration.
