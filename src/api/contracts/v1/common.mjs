/** @typedef {{ error: { code: string, message: string, details?: Array<{field?: string, reason: string}> } }} ApiErrorBody */

export class ApiError extends Error {
  /** @param {number} status @param {string} code @param {string} message @param {Array<{field?: string, reason: string}>} [details] */
  constructor(status, code, message, details) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

/** @param {import('node:http').ServerResponse} response @param {number} status @param {unknown} body @param {Record<string, string>} [headers] */
export function sendJson(response, status, body, headers = {}) {
  const payload = JSON.stringify(body);
  response.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(payload),
    'cache-control': 'no-store',
    ...headers,
  });
  response.end(payload);
}

/** @param {import('node:http').ServerResponse} response @param {ApiError} error */
export function sendError(response, error) {
  const errorBody = {
    code: error.code,
    message: error.message,
    ...(error.details?.length ? { details: error.details } : {}),
  };
  sendJson(response, error.status, { error: errorBody });
}
