const TITLE_MAX = 120;
const QUESTION_MAX = 4000;

/** @param {unknown} input */
export function validateCreateConversation(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return invalid([{ reason: 'must be a JSON object' }]);
  const record = /** @type {Record<string, unknown>} */ (input);
  const details = [];
  if (Object.keys(record).some((key) => key !== 'title')) details.push({ reason: 'contains unknown fields' });
  if (record.title !== undefined && (typeof record.title !== 'string' || !record.title.trim() || record.title.length > TITLE_MAX)) {
    details.push({ field: 'title', reason: `must contain between 1 and ${TITLE_MAX} characters` });
  }
  if (details.length) return invalid(details);
  return { ok: /** @type {const} */ (true), value: { title: typeof record.title === 'string' ? record.title.trim() : 'New conversation' } };
}

/** @param {unknown} input */
export function validateQuestion(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return invalid([{ reason: 'must be a JSON object' }]);
  const record = /** @type {Record<string, unknown>} */ (input);
  const details = [];
  if (Object.keys(record).some((key) => key !== 'content')) details.push({ reason: 'contains unknown fields' });
  if (typeof record.content !== 'string' || !record.content.trim() || record.content.length > QUESTION_MAX) {
    details.push({ field: 'content', reason: `must contain between 1 and ${QUESTION_MAX} characters` });
  }
  if (details.length) return invalid(details);
  return { ok: /** @type {const} */ (true), value: { content: /** @type {string} */ (record.content).trim() } };
}

/** @param {URLSearchParams} params */
export function validatePage(params, allowCursor = true) {
  const allowed = allowCursor ? new Set(['limit', 'cursor']) : new Set(['limit']);
  for (const key of params.keys()) if (!allowed.has(key)) return invalid([{ field: key, reason: 'is not allowed' }]);
  const rawLimit = params.get('limit');
  const limit = rawLimit === null ? 20 : Number(rawLimit);
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) return invalid([{ field: 'limit', reason: 'must be an integer between 1 and 100' }]);
  return { ok: /** @type {const} */ (true), value: { limit, cursor: params.get('cursor') ?? undefined } };
}

/** @param {string | undefined} value */
export function validateIdempotencyKey(value) {
  return typeof value === 'string' && /^[A-Za-z0-9._~-]{1,128}$/.test(value);
}

/** @param {Array<{field?: string, reason: string}>} details */
function invalid(details) { return { ok: /** @type {const} */ (false), details }; }
