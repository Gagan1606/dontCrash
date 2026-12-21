/** @typedef {{email: string, password: string}} LoginInput */

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** @param {unknown} input @returns {{ok: true, value: LoginInput} | {ok: false, details: Array<{field?: string, reason: string}>}} */
export function validateLoginInput(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return { ok: false, details: [{ reason: 'must be a JSON object' }] };
  }
  const record = /** @type {Record<string, unknown>} */ (input);
  const details = /** @type {Array<{field?: string, reason: string}>} */ ([]);
  if (typeof record.email !== 'string' || record.email.length > 254 || !EMAIL_PATTERN.test(record.email)) {
    details.push({ field: 'email', reason: 'must be a valid email address' });
  }
  if (typeof record.password !== 'string' || record.password.length < 8 || record.password.length > 1024) {
    details.push({ field: 'password', reason: 'must contain between 8 and 1024 characters' });
  }
  const unknownFields = Object.keys(record).filter((key) => key !== 'email' && key !== 'password');
  for (const field of unknownFields) details.push({ field, reason: 'is not allowed' });
  if (details.length) return { ok: false, details };
  return {
    ok: true,
    value: {
      email: /** @type {string} */ (record.email).trim().toLowerCase(),
      password: /** @type {string} */ (record.password),
    },
  };
}
