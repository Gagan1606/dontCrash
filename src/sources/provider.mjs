import { parseDocument } from './parsers.mjs';
import { resolveRegisteredUrl } from './registry.mjs';

const MAX_AGE_MS = 24 * 60 * 60 * 1000;
const DEFAULT_MAX_BYTES = 1_048_576;
const TIMEOUT_MS = 5_000;

export class SourceRetrievalError extends Error {
  /** @param {'NOT_ALLOWED' | 'TIMEOUT' | 'UPSTREAM_FAILURE' | 'INVALID_DOCUMENT'} code @param {string} message @param {boolean} retryable */
  constructor(code, message, retryable = false) { super(message); this.name = 'SourceRetrievalError'; this.code = code; this.retryable = retryable; }
}

export class SourceRetrievalProvider {
  /** @param {{repository: import('../db/repositories/sources/repository.mjs').SourceRepository, registry?: import('./registry.mjs').RegisteredSource[], fetchImpl?: typeof fetch, now?: () => number, maxBytes?: number, timeoutMs?: number, cacheTtlMs?: number}} options */
  constructor({ repository, registry, fetchImpl = fetch, now = Date.now, maxBytes = DEFAULT_MAX_BYTES, timeoutMs = TIMEOUT_MS, cacheTtlMs = MAX_AGE_MS }) {
    this.repository = repository;
    this.registry = registry;
    this.fetchImpl = fetchImpl;
    this.now = now;
    this.maxBytes = maxBytes;
    this.timeoutMs = timeoutMs;
    this.cacheTtlMs = Math.min(cacheTtlMs, MAX_AGE_MS);
  }

  /** @param {string} question */
  /** @param {string} question @returns {Promise<string[]>} */
  async topicsForQuestion(question) {
    const registry = /** @type {import('./registry.mjs').RegisteredSource[]} */ (this.registry ?? await this.repository.listRegistry());
    const words = new Set(question.toLowerCase().match(/[a-z0-9]{3,}/g) ?? []);
    return [...new Set(registry.filter((entry) => words.has(entry.topic.toLowerCase())
      || entry.topic.toLowerCase().split(/[^a-z0-9]+/).some((word) => word.length > 2 && words.has(word)))
      .map((entry) => entry.topic))];
  }

  /** @param {import('../questions/contracts/source-provider.mjs').SourceProviderRequest & {url?: string}} request */
  async retrieve(request) {
    const registry = /** @type {import('./registry.mjs').RegisteredSource[]} */ (this.registry ?? await this.repository.listRegistry());
    const topics = new Set(request.topics.map((topic) => topic.toLowerCase()));
    const candidates = registry.filter((entry) => topics.has(entry.topic.toLowerCase()))
      .flatMap((entry) => entry.urls.map((/** @type {string} */ url) => ({ entry, url })))
      .filter(({ url }) => !request.url || request.url === url);
    if (!candidates.length) throw new SourceRetrievalError('NOT_ALLOWED', 'No registered source matches the requested topics.');

    const cached = [];
    const pending = [];
    for (const candidate of candidates) {
      const matched = resolveRegisteredUrl(candidate.url, [candidate.entry]);
      if (!matched) throw new SourceRetrievalError('NOT_ALLOWED', 'A configured source URL is outside its registered scope.');
      const cachedRecord = await this.repository.getFresh(candidate.url, this.cacheTtlMs);
      if (cachedRecord) cached.push(cachedRecord);
      else pending.push(candidate);
    }
    if (!pending.length) return { records: cached, cacheHit: true };

    const parsed = [];
    for (const candidate of pending) {
      const result = await this.fetchAndParse(candidate.url);
      if (!candidate.entry.sourceId) throw new SourceRetrievalError('NOT_ALLOWED', 'Registered source has no database identity.');
      parsed.push({
        sourceId: candidate.entry.sourceId,
        publisher: candidate.entry.publisher,
        canonicalUrl: candidate.url,
        title: result.title ?? candidate.url,
        publishedAt: result.publishedAt,
        dataPeriod: result.dataPeriod,
        retrievedAt: new Date(this.now()).toISOString(),
        contentText: result.contentText,
      });
    }
    const records = await this.repository.saveMany(parsed);
    return { records: [...cached, ...records], cacheHit: cached.length > 0 };
  }

  /** @param {string} url */
  async fetchAndParse(url) {
    let lastError;
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        const response = await this.fetchImpl(url, { redirect: 'manual', signal: AbortSignal.timeout(this.timeoutMs), headers: { accept: 'text/html, text/csv, application/pdf' } });
        if (response.status >= 300 && response.status < 400) throw new SourceRetrievalError('NOT_ALLOWED', 'Source redirected outside its registered URL.');
        if (response.status >= 500) throw new SourceRetrievalError('UPSTREAM_FAILURE', 'Registered source returned a transient server error.', true);
        if (!response.ok) throw new SourceRetrievalError('UPSTREAM_FAILURE', 'Registered source request failed.');
        const mediaType = response.headers.get('content-type') ?? '';
        if (!/^(text\/html|application\/xhtml\+xml|text\/csv|application\/csv|application\/pdf)(?:\s*;|$)/i.test(mediaType)) {
          throw new SourceRetrievalError('INVALID_DOCUMENT', 'Registered source returned an unsupported content type.');
        }
        const announcedLength = Number(response.headers.get('content-length'));
        if (Number.isFinite(announcedLength) && announcedLength > this.maxBytes) throw new SourceRetrievalError('INVALID_DOCUMENT', 'Registered source response is too large.');
        const chunks = [];
        let size = 0;
        for await (const chunk of response.body ?? []) {
          const buffer = Buffer.from(chunk);
          size += buffer.length;
          if (size > this.maxBytes) throw new SourceRetrievalError('INVALID_DOCUMENT', 'Registered source response is too large.');
          chunks.push(buffer);
        }
        const result = parseDocument(Buffer.concat(chunks), mediaType, { maxBytes: this.maxBytes });
        return result;
      } catch (error) {
        const errorName = error instanceof Error ? error.name : '';
        const timedOut = errorName === 'TimeoutError' || errorName === 'AbortError';
        lastError = timedOut ? new SourceRetrievalError('TIMEOUT', 'Registered source request timed out.', true)
          : error instanceof SourceRetrievalError ? error
            : new SourceRetrievalError('UPSTREAM_FAILURE', 'Registered source request failed.', true);
        if (attempt === 0 && (lastError.retryable || lastError.code === 'INVALID_DOCUMENT')) continue;
        throw lastError;
      }
    }
    throw lastError ?? new SourceRetrievalError('UPSTREAM_FAILURE', 'Registered source request failed.');
  }
}
