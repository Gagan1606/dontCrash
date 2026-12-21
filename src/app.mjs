import { createHmac, randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { promisify } from 'node:util';
import { ApiError, sendError, sendJson } from './api/contracts/v1/common.mjs';
import { validateLoginInput } from './api/contracts/v1/auth.mjs';
import { hashPassword, verifyPassword } from './auth/password.mjs';
import { AttemptRateLimiter } from './auth/rate-limiter.mjs';
import { createConversationRoutes } from './api/v1/conversations/routes.mjs';
import { GeminiProvider } from './model-adapters/gemini/gemini-provider.mjs';

const randomBytesAsync = promisify(randomBytes);
const SESSION_COOKIE = 'dontcrash_session';
const SESSION_TTL_SECONDS = 7 * 24 * 60 * 60;
const MAX_BODY_BYTES = 16 * 1024;
const WEB_ASSETS = new Map([
  ['/', { file: new URL('../web/index.html', import.meta.url), contentType: 'text/html; charset=utf-8' }],
  ['/index.html', { file: new URL('../web/index.html', import.meta.url), contentType: 'text/html; charset=utf-8' }],
  ['/app.mjs', { file: new URL('../web/app.mjs', import.meta.url), contentType: 'text/javascript; charset=utf-8' }],
  ['/api-client.mjs', { file: new URL('../web/api-client.mjs', import.meta.url), contentType: 'text/javascript; charset=utf-8' }],
  ['/ui.mjs', { file: new URL('../web/ui.mjs', import.meta.url), contentType: 'text/javascript; charset=utf-8' }],
  ['/styles.css', { file: new URL('../web/styles.css', import.meta.url), contentType: 'text/css; charset=utf-8' }],
]);

/** @param {import('node:http').IncomingMessage} request */
async function readBody(request) {
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) throw new ApiError(413, 'PAYLOAD_TOO_LARGE', 'Request body is too large.');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}

/** @param {import('node:http').IncomingMessage} request */
async function readJsonBody(request) {
  if (!request.headers['content-type']?.toLowerCase().startsWith('application/json')) {
    throw new ApiError(415, 'UNSUPPORTED_MEDIA_TYPE', 'Content-Type must be application/json.');
  }
  const body = await readBody(request);
  try {
    return JSON.parse(body);
  } catch {
    throw new ApiError(400, 'INVALID_JSON', 'Request body must contain valid JSON.');
  }
}

/** @param {string | undefined} cookieHeader */
function getCookie(cookieHeader) {
  if (!cookieHeader) return undefined;
  for (const part of cookieHeader.split(';')) {
    const [name, ...value] = part.trim().split('=');
    if (name === SESSION_COOKIE) return value.join('=');
  }
  return undefined;
}

/** @param {string} token @param {string} secret */
function tokenHash(token, secret) {
  return createHmac('sha256', secret).update(token).digest('hex');
}

/** @param {boolean} secure */
function cookieOptions(secure) {
  return `Path=/; HttpOnly; SameSite=Lax${secure ? '; Secure' : ''}`;
}

/** @param {{pool: import('pg').Pool, sessionSecret: string, secureCookies?: boolean, now?: () => number, modelProvider?: import('./model-port/model-provider.mjs').ModelProvider, sourceProvider?: import('./questions/contracts/source-provider.mjs').SourceProvider & {topicsForQuestion?: (question: string) => Promise<string[]>}}} options */
export function createApp({ pool, sessionSecret, secureCookies = false, now = Date.now, modelProvider, sourceProvider }) {
  if (!pool) throw new TypeError('pool is required');
  if (typeof sessionSecret !== 'string' || Buffer.byteLength(sessionSecret) < 32) {
    throw new TypeError('sessionSecret must be at least 32 bytes');
  }
  const loginLimiter = new AttemptRateLimiter({ limit: 5, windowMs: 15 * 60 * 1000, now });
  const conversations = createConversationRoutes({
    pool,
    modelProvider: modelProvider ?? { generate: (input) => new GeminiProvider().generate(input) },
    sourceProvider,
    now,
  });
  let dummyHashPromise;

  const server = createServer((request, response) => {
    handleRequest(request, response).catch((error) => {
      if (response.headersSent) {
        response.destroy();
        return;
      }
      if (error instanceof ApiError) {
        sendError(response, error);
        return;
      }
      sendError(response, new ApiError(500, 'INTERNAL_ERROR', 'The request could not be completed.'));
    });
  });

  /** @param {import('node:http').IncomingMessage} request */
  async function getCurrentUser(request) {
    const token = getCookie(request.headers.cookie);
    if (!token || token.length > 256) return null;
    const result = await pool.query(
      `SELECT u.id, u.email, u.role
       FROM sessions s JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = $1 AND s.revoked_at IS NULL AND s.expires_at > $2 AND u.disabled_at IS NULL`,
      [tokenHash(token, sessionSecret), new Date(now())],
    );
    return result.rows[0] ?? null;
  }

  /** @param {import('node:http').IncomingMessage} request @param {import('node:http').ServerResponse} response */
  async function handleRequest(request, response) {
    const url = new URL(request.url ?? '/', 'http://localhost');
    if (url.pathname === '/api/v1/health') {
      if (request.method !== 'GET') throw new ApiError(405, 'METHOD_NOT_ALLOWED', 'Method not allowed.');
      if ([...url.searchParams].length) throw new ApiError(400, 'INVALID_REQUEST', 'Health does not accept query parameters.');
      try {
        await pool.query('SELECT 1');
        sendJson(response, 200, { status: 'ok', database: 'ready' });
      } catch {
        sendError(response, new ApiError(503, 'DATABASE_UNAVAILABLE', 'The database is unavailable.'));
      }
      return;
    }

    if (url.pathname === '/api/v1/auth/login') {
      if (request.method !== 'POST') throw new ApiError(405, 'METHOD_NOT_ALLOWED', 'Method not allowed.');
      const input = validateLoginInput(await readJsonBody(request));
      if (!input.ok) throw new ApiError(422, 'VALIDATION_ERROR', 'The request is invalid.', input.details);
      if (!loginLimiter.allow(input.value.email)) {
        throw new ApiError(429, 'RATE_LIMITED', 'Too many login attempts. Try again later.');
      }

      const result = await pool.query(
        'SELECT id, email, password_hash, role, disabled_at FROM users WHERE lower(email) = $1',
        [input.value.email],
      );
      const user = result.rows[0];
      dummyHashPromise ??= hashPassword(randomBytes(32).toString('hex'));
      const passwordHash = user?.password_hash ?? await dummyHashPromise;
      const passwordMatches = await verifyPassword(input.value.password, passwordHash);
      if (!user || user.disabled_at || !passwordMatches) {
        throw new ApiError(401, 'UNAUTHENTICATED', 'Email or password is incorrect.');
      }

      const token = (await randomBytesAsync(32)).toString('base64url');
      const expiresAt = new Date(now() + SESSION_TTL_SECONDS * 1000);
      await pool.query(
        'INSERT INTO sessions (user_id, token_hash, expires_at) VALUES ($1, $2, $3)',
        [user.id, tokenHash(token, sessionSecret), expiresAt],
      );
      sendJson(response, 200, {
        user: { id: user.id, email: user.email, role: user.role },
      }, {
        'set-cookie': `${SESSION_COOKIE}=${token}; ${cookieOptions(secureCookies)}; Max-Age=${SESSION_TTL_SECONDS}`,
      });
      return;
    }

    if (url.pathname === '/api/v1/auth/logout') {
      if (request.method !== 'POST') throw new ApiError(405, 'METHOD_NOT_ALLOWED', 'Method not allowed.');
      if (request.headers['content-length'] && Number(request.headers['content-length']) > 0) {
        await readBody(request);
        throw new ApiError(400, 'INVALID_REQUEST', 'Logout does not accept a request body.');
      }
      const token = getCookie(request.headers.cookie);
      if (token && token.length <= 256) {
        await pool.query(
          'UPDATE sessions SET revoked_at = $1 WHERE token_hash = $2 AND revoked_at IS NULL',
          [new Date(now()), tokenHash(token, sessionSecret)],
        );
      }
      response.writeHead(204, {
        'cache-control': 'no-store',
        'set-cookie': `${SESSION_COOKIE}=; ${cookieOptions(secureCookies)}; Max-Age=0`,
      });
      response.end();
      return;
    }

    if (url.pathname === '/api/v1/auth/me') {
      if (request.method !== 'GET') throw new ApiError(405, 'METHOD_NOT_ALLOWED', 'Method not allowed.');
      if ([...url.searchParams].length) throw new ApiError(400, 'INVALID_REQUEST', 'Current-user endpoint does not accept query parameters.');
      const user = await getCurrentUser(request);
      if (!user) throw new ApiError(401, 'UNAUTHENTICATED', 'Authentication is required.');
      sendJson(response, 200, { user });
      return;
    }

    if (url.pathname === '/api/v1/conversations' || /^\/api\/v1\/conversations\/[^/]+\/messages$/.test(url.pathname)) {
      const user = await getCurrentUser(request);
      if (!user) throw new ApiError(401, 'UNAUTHENTICATED', 'Authentication is required.');
      const handled = await conversations(request, response, url, user);
      if (handled) return;
      throw new ApiError(405, 'METHOD_NOT_ALLOWED', 'Method not allowed.');
    }

    const asset = WEB_ASSETS.get(url.pathname);
    if (asset) {
      if (request.method !== 'GET' && request.method !== 'HEAD') {
        throw new ApiError(405, 'METHOD_NOT_ALLOWED', 'Method not allowed.');
      }
      const content = await readFile(asset.file);
      response.writeHead(200, {
        'content-type': asset.contentType,
        'content-length': content.length,
        'cache-control': 'no-cache',
        'x-content-type-options': 'nosniff',
      });
      response.end(request.method === 'HEAD' ? undefined : content);
      return;
    }

    throw new ApiError(404, 'NOT_FOUND', 'The requested endpoint was not found.');
  }

  return server;
}
