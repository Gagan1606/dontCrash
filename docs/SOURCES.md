# Approved source retrieval

## Scope and registry

The source provider reads active publishers from the M2 `sources` table and uses the canonical URLs already registered for those source records. A question can reach a source only when its topic matches an active registered source. The provider requires HTTPS, exact host equality, a path under that source's registered prefix, and an exact registered canonical URL. It rejects query strings, fragments, user information, encoded path traversal, unregistered URLs, and redirects. The test runner permits HTTP only for explicitly registered loopback URLs used by controlled local fixtures.

The initial domain/topic register is defined by the M2 migration. A domain does not authorize crawling unrelated paths. Do not add state/UT, individual manufacturer, or insurer sources. Add a source only through the trusted source registry mechanism after review of the exact URL scope and access terms.

## Fetching and cache

The provider uses direct HTTP with a five-second timeout and a 1 MiB response limit. It accepts HTML, CSV, and PDF content types only. A 5xx, network, timeout, or parse failure gets at most one retry. Redirects and other non-success statuses are rejected. Failed or partial responses are never stored as evidence.

Successful records are cached by canonical URL and content hash for at most 24 hours. Stale records are fetched again, including for current-status questions. Identical content at the same source and URL deduplicates; changed content is retained as a new source-record version. Database writes for one retrieval batch use a short transaction after all fetch and parse work is complete.

## Parsing and dates

HTML extraction removes script, style, template, and noscript content and decodes common character entities. CSV is retained as normalized text. The native PDF reader extracts basic literal text operators and Flate-compressed text streams; it does not support arbitrary custom font encodings, scanned/image-only pages, or OCR. If no text can be extracted, the document is rejected instead of being used as evidence.

Publication dates are taken only from recognized HTML metadata. Reporting periods are retained only when an explicit period label is present. Missing or ambiguous dates remain null; retrieval time is recorded independently. No publication or data-period date is inferred from the fetch date.

## Provenance and limitations

Every stored source record includes its registered source ID, publisher, canonical URL, title, content hash, original text, retrieval time, and available publication/data dates. Model-facing callers receive only successfully parsed records. The current M2 source contract does not expose partial-result metadata; retrieval errors reject the call, and no partial response is returned. The answer orchestrator also checks approved sources for current-status questions and when a database-generated answer fails evidence validation.

The source table contains the initially seeded IRDAI record. Additional approved publishers and exact document URLs require trusted registry provisioning; this module does not discover or crawl site-wide pages.

## Answer integration

Question orchestration searches provenance-backed database knowledge first. It uses live retrieval when no usable database evidence is available, a database answer fails evidence validation, or the user requests current status. A failed live check never contributes partial records to the answer. When the database still supports a validated answer, the response states that the live check was unavailable; otherwise the service returns a limitation with no factual claim.

Evidence validation requires every material answer claim to cite source-record IDs supplied to the model. It also checks that cited source text contains relevant claim terms and any numeric values used by the claim. For relevant source statements that share topical terms but report different numbers, orchestration exposes both statements and cites both records; the module does not infer which source controls.
