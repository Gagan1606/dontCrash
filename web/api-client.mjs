/** @typedef {{id: string, title: string, userId: string, createdAt: string, updatedAt: string}} Conversation */

export class ApiClientError extends Error {
  /** @param {string} message @param {number} status @param {string} code @param {Array<{field?: string, reason: string}>} details */
  constructor(message, status, code, details) {
    super(message);
    this.name = 'ApiClientError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

/** @param {string} baseUrl @param {typeof fetch} [fetchImpl] @param {number} [timeoutMs] */
export function createApiClient(baseUrl = '', fetchImpl = fetch, timeoutMs = 20_000) {
  /** @param {string} path @param {RequestInit} [options] */
  async function request(path, options = {}) {
    const headers = new Headers({ accept: 'application/json', ...Object.fromEntries(new Headers(options.headers).entries()) });
    if (options.body !== undefined) headers.set('content-type', 'application/json');
    const response = await fetchImpl(new URL(path, baseUrl || globalThis.location?.origin || 'http://localhost'), {
      ...options,
      headers,
      credentials: 'include',
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (response.status === 204) return null;
    let payload;
    try { payload = await response.json(); } catch { payload = null; }
    if (!response.ok) {
      const apiError = payload?.error ?? {};
      throw new ApiClientError(apiError.message || `Request failed with status ${response.status}`, response.status, apiError.code || 'REQUEST_FAILED', apiError.details ?? []);
    }
    return payload;
  }

  return {
    /** @param {string} email @param {string} password */
    login: (email, password) => request('/api/v1/auth/login', { method: 'POST', body: JSON.stringify({ email, password }) }),
    logout: () => request('/api/v1/auth/logout', { method: 'POST' }),
    currentUser: () => request('/api/v1/auth/me'),
    /** @param {number} [limit] @param {string} [cursor] */
    listConversations: (limit = 20, cursor) => request(`/api/v1/conversations?${new URLSearchParams({ limit: String(limit), ...(cursor ? { cursor } : {}) })}`),
    /** @param {string} [key] @param {string} [title] */
    createConversation: (key = crypto.randomUUID(), title) => request('/api/v1/conversations', {
      method: 'POST', headers: { 'idempotency-key': key }, body: JSON.stringify(title ? { title } : {}),
    }),
    /** @param {string} id @param {number} [limit] @param {string} [cursor] */
    listMessages: (id, limit = 100, cursor) => request(`/api/v1/conversations/${encodeURIComponent(id)}/messages?${new URLSearchParams({ limit: String(limit), ...(cursor ? { cursor } : {}) })}`),
    /** @param {string} id @param {string} content @param {string} [key] */
    submitQuestion: (id, content, key = crypto.randomUUID()) => request(`/api/v1/conversations/${encodeURIComponent(id)}/messages`, {
      method: 'POST', headers: { 'idempotency-key': key }, body: JSON.stringify({ content }),
    }),
  };
}
