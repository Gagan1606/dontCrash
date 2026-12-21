import { ApiError, sendJson } from '../../contracts/v1/common.mjs';
import { validateCreateConversation, validateIdempotencyKey, validatePage, validateQuestion } from '../../contracts/v1/conversations.mjs';
import { ConversationRepository } from '../../../db/repositories/conversations/repository.mjs';
import { createQuestionService } from '../../../questions/service.mjs';
import { encodeCursor, isUuid, parseCursor } from './cursors.mjs';

class UserWriteRateLimiter {
  /** @param {() => number} now */
  constructor(now) {
    this.now = now;
    /** @type {Map<string, number[]>} */
    this.requests = new Map();
  }

  /** @param {string} userId */
  allow(userId) {
    const now = this.now();
    const active = (this.requests.get(userId) ?? []).filter((time) => now - time < 60 * 60 * 1000);
    const lastMinute = active.filter((time) => now - time < 60 * 1000).length;
    if (lastMinute >= 10 || active.length >= 100) {
      this.requests.set(userId, active);
      return false;
    }
    active.push(now);
    this.requests.set(userId, active);
    return true;
  }
}

/** @param {{pool: import('pg').Pool, modelProvider: import('../../../model-port/model-provider.mjs').ModelProvider, sourceProvider?: import('../../../questions/contracts/source-provider.mjs').SourceProvider & {topicsForQuestion?: (question: string) => Promise<string[]>}, now?: () => number}} options */
export function createConversationRoutes({ pool, modelProvider, sourceProvider, now = Date.now }) {
  const repository = new ConversationRepository(pool);
  const questionService = createQuestionService(pool, modelProvider, sourceProvider);
  const conversationCreateLimiter = new UserWriteRateLimiter(now);
  const questionLimiter = new UserWriteRateLimiter(now);

  /** @param {import('node:http').IncomingMessage} request @param {import('node:http').ServerResponse} response @param {URL} url @param {{id: string, email: string, role: string}} user */
  return async function handleConversationRoute(request, response, url, user) {
    const path = url.pathname;
    if (path === '/api/v1/conversations' && request.method === 'GET') {
      const page = validatePage(url.searchParams, true);
      if (!page.ok) throw new ApiError(422, 'VALIDATION_ERROR', 'The request is invalid.', page.details);
      const cursor = parseCursor(page.value.cursor, 'conversation');
      const rows = await repository.list(user.id, page.value.limit, cursor);
      const hasMore = rows.length > page.value.limit;
      const items = rows.slice(0, page.value.limit).map(publicConversation);
      const last = items.at(-1);
      sendJson(response, 200, { items, ...(hasMore && last ? { nextCursor: encodeCursor({ updatedAt: last.updatedAt, id: last.id }) } : {}) });
      return true;
    }
    if (path === '/api/v1/conversations' && request.method === 'POST') {
      if (!conversationCreateLimiter.allow(user.id)) throw new ApiError(429, 'RATE_LIMITED', 'Too many write requests. Try again later.');
      const input = validateCreateConversation(await readJson(request));
      if (!input.ok) throw new ApiError(422, 'VALIDATION_ERROR', 'The request is invalid.', input.details);
      const rawKey = request.headers['idempotency-key'];
      const key = typeof rawKey === 'string' ? rawKey : undefined;
      if (typeof key !== 'string' || !validateIdempotencyKey(key)) throw new ApiError(400, 'INVALID_REQUEST', 'A valid Idempotency-Key header is required.');
      const result = await repository.createIdempotent(user.id, input.value.title, key);
      if (result.conflict) throw new ApiError(409, 'IDEMPOTENCY_CONFLICT', 'The idempotency key was already used with a different request.');
      sendJson(response, result.status, { conversation: publicConversation(result.body.conversation) });
      return true;
    }
    const match = /^\/api\/v1\/conversations\/([^/]+)\/messages$/.exec(path);
    if (match) {
      if (!isUuid(match[1])) throw new ApiError(404, 'NOT_FOUND', 'The requested resource was not found.');
      const conversationId = match[1];
      if (request.method === 'GET') {
        const page = validatePage(url.searchParams, true);
        if (!page.ok) throw new ApiError(422, 'VALIDATION_ERROR', 'The request is invalid.', page.details);
        const cursor = parseCursor(page.value.cursor, 'message');
        const rows = await repository.messages(user.id, conversationId, page.value.limit, cursor);
        if (!await repository.owns(user.id, conversationId)) throw new ApiError(404, 'NOT_FOUND', 'The requested resource was not found.');
        const hasMore = rows.length > page.value.limit;
        const items = rows.slice(0, page.value.limit).map(publicMessage);
        sendJson(response, 200, { items, ...(hasMore && items.length ? { nextCursor: encodeCursor({ sequence: rows[page.value.limit - 1].sequence_no }) } : {}) });
        return true;
      }
      if (request.method === 'POST') {
        if (!questionLimiter.allow(user.id)) throw new ApiError(429, 'RATE_LIMITED', 'Too many write requests. Try again later.');
        const input = validateQuestion(await readJson(request));
        if (!input.ok) throw new ApiError(422, 'VALIDATION_ERROR', 'The request is invalid.', input.details);
        const rawKey = request.headers['idempotency-key'];
        const key = typeof rawKey === 'string' ? rawKey : undefined;
        if (typeof key !== 'string' || !validateIdempotencyKey(key)) throw new ApiError(400, 'INVALID_REQUEST', 'A valid Idempotency-Key header is required.');
        const result = await repository.submitQuestion(user.id, conversationId, input.value.content, key, () => questionService.answer(input.value.content));
        if (result.notFound) throw new ApiError(404, 'NOT_FOUND', 'The requested resource was not found.');
        if (result.conflict) throw new ApiError(409, 'IDEMPOTENCY_CONFLICT', 'The idempotency key was already used with a different request.');
        if (result.processing) throw new ApiError(409, 'REQUEST_IN_PROGRESS', 'The request is still being processed. Retry with the same key.');
        sendJson(response, result.status, result.body);
        return true;
      }
    }
    return false;
  };
}

/** @param {import('node:http').IncomingMessage} request */
async function readJson(request) {
  if (!request.headers['content-type']?.toLowerCase().startsWith('application/json')) throw new ApiError(415, 'UNSUPPORTED_MEDIA_TYPE', 'Content-Type must be application/json.');
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > 16 * 1024) throw new ApiError(413, 'PAYLOAD_TOO_LARGE', 'Request body is too large.');
    chunks.push(chunk);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); }
  catch { throw new ApiError(400, 'INVALID_JSON', 'Request body must contain valid JSON.'); }
}

/** @param {import('pg').QueryResultRow} row */
function publicConversation(row) { return { id: row.id, userId: row.user_id, title: row.title, createdAt: row.created_at, updatedAt: row.updated_at }; }
/** @param {import('pg').QueryResultRow} row */
function publicMessage(row) { return { id: row.id, role: row.role, content: row.content, createdAt: row.created_at, citations: row.citations }; }
