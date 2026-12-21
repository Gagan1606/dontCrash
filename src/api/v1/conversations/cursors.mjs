import { ApiError } from '../../contracts/v1/common.mjs';

/** @param {string | undefined} value @param {'conversation' | 'message'} kind */
export function parseCursor(value, kind) {
  if (value === undefined) return undefined;
  try {
    const decoded = JSON.parse(Buffer.from(value, 'base64url').toString('utf8'));
    if (kind === 'conversation' && typeof decoded.updatedAt === 'string' && isUuid(decoded.id) && Number.isFinite(Date.parse(decoded.updatedAt))) return decoded;
    if (kind === 'message' && Number.isInteger(decoded.sequence) && decoded.sequence > 0) return decoded.sequence;
  } catch {}
  throw new ApiError(422, 'VALIDATION_ERROR', 'The request is invalid.', [{ field: 'cursor', reason: 'is malformed' }]);
}

/** @param {unknown} value */
export function isUuid(value) { return typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value); }

/** @param {unknown} value */
export function encodeCursor(value) { return Buffer.from(JSON.stringify(value)).toString('base64url'); }
