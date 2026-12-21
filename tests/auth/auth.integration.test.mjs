import test from 'node:test';
import assert from 'node:assert/strict';
import { createUser, login, startTestApp, authenticatedFetch } from '../integration/helpers.mjs';

/** @param {import('pg').Pool} pool @param {string} userId */
async function activeSessionCount(pool, userId) {
  const result = await pool.query(
    'SELECT count(*)::int AS count FROM sessions WHERE user_id = $1 AND revoked_at IS NULL',
    [userId],
  );
  return result.rows[0].count;
}

/** @param {import('node:test').TestContext} t */
async function withApp(t) {
  const app = await startTestApp();
  t.after(() => app.close());
  return app;
}

test('login accepts valid users of both roles and persists a server-side session', async (t) => {
  const app = await withApp(t);
  for (const role of /** @type {Array<'consumer' | 'producer'>} */ (['consumer', 'producer'])) {
    const user = await createUser(app.pool, role);
    const { response, cookie } = await login(app.baseUrl, user);
    assert.equal(response.status, 200);
    assert.ok(cookie);
    assert.equal((await response.json()).user.role, role);
    assert.equal(await activeSessionCount(app.pool, user.id), 1);
  }
});

test('login rejects invalid input, bad credentials, and disabled accounts without creating sessions', async (t) => {
  const app = await withApp(t);
  const invalid = await fetch(`${app.baseUrl}/api/v1/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: 'not-an-email', password: '' }),
  });
  assert.equal(invalid.status, 422);
  assert.equal((await invalid.json()).error.code, 'VALIDATION_ERROR');

  const user = await createUser(app.pool);
  const invalidCredentials = await fetch(`${app.baseUrl}/api/v1/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: user.email, password: 'incorrect-password' }),
  });
  assert.equal(invalidCredentials.status, 401);
  assert.equal(await activeSessionCount(app.pool, user.id), 0);

  const disabled = await createUser(app.pool, 'consumer', true);
  const disabledLogin = await login(app.baseUrl, disabled);
  assert.equal(disabledLogin.response.status, 401);
  assert.equal(await activeSessionCount(app.pool, disabled.id), 0);
});

test('login is public and does not disclose whether an account exists', async (t) => {
  const app = await withApp(t);
  const user = await createUser(app.pool);
  const wrongPassword = await fetch(`${app.baseUrl}/api/v1/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: user.email, password: 'wrong-password' }),
  });
  const missingUser = await fetch(`${app.baseUrl}/api/v1/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: 'absent@example.test', password: 'wrong-password' }),
  });
  assert.equal(wrongPassword.status, 401);
  assert.equal(missingUser.status, 401);
  assert.deepEqual(await wrongPassword.json(), await missingUser.json());
});

test('login rate limits repeated attempts and persists no session on rejection', async (t) => {
  const app = await withApp(t);
  const user = await createUser(app.pool);
  const responses = [];
  for (let attempt = 0; attempt < 6; attempt += 1) {
    responses.push(await fetch(`${app.baseUrl}/api/v1/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: user.email, password: 'wrong-password' }),
    }));
  }
  assert.deepEqual(responses.map((response) => response.status), [401, 401, 401, 401, 401, 429]);
  assert.equal(await activeSessionCount(app.pool, user.id), 0);
});

test('logout validates its body and is safe without authentication', async (t) => {
  const app = await withApp(t);
  const invalid = await fetch(`${app.baseUrl}/api/v1/auth/logout`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: '{',
  });
  assert.equal(invalid.status, 400);
  const unauthenticated = await fetch(`${app.baseUrl}/api/v1/auth/logout`, { method: 'POST' });
  assert.equal(unauthenticated.status, 204);
});

test('logout revokes only the current user session', async (t) => {
  const app = await withApp(t);
  const userA = await createUser(app.pool, 'consumer');
  const userB = await createUser(app.pool, 'producer');
  const sessionA = await login(app.baseUrl, userA);
  const sessionB = await login(app.baseUrl, userB);

  const logout = await authenticatedFetch(app.baseUrl, sessionA.cookie, '/api/v1/auth/logout', { method: 'POST' });
  assert.equal(logout.status, 204);
  assert.equal(await activeSessionCount(app.pool, userA.id), 0);
  assert.equal(await activeSessionCount(app.pool, userB.id), 1);
  const stillAuthenticated = await authenticatedFetch(app.baseUrl, sessionB.cookie, '/api/v1/auth/me');
  assert.equal(stillAuthenticated.status, 200);
});

test('current-user endpoint requires authentication and returns the session owner for both roles', async (t) => {
  const app = await withApp(t);
  const unauthenticated = await fetch(`${app.baseUrl}/api/v1/auth/me`);
  assert.equal(unauthenticated.status, 401);

  for (const role of /** @type {Array<'consumer' | 'producer'>} */ (['consumer', 'producer'])) {
    const user = await createUser(app.pool, role);
    const { cookie } = await login(app.baseUrl, user);
    const response = await authenticatedFetch(app.baseUrl, cookie, '/api/v1/auth/me');
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.equal(body.user.id, user.id);
    assert.equal(body.user.email, user.email);
    assert.equal(body.user.role, role);
  }
});

test('current-user endpoint rejects identity spoofing and malformed sessions', async (t) => {
  const app = await withApp(t);
  const consumer = await createUser(app.pool, 'consumer');
  const producer = await createUser(app.pool, 'producer');
  const { cookie } = await login(app.baseUrl, consumer);
  const spoofAttempt = await authenticatedFetch(
    app.baseUrl,
    cookie,
    `/api/v1/auth/me?userId=${encodeURIComponent(producer.id)}`,
  );
  assert.equal(spoofAttempt.status, 400);
  assert.equal(JSON.stringify(await spoofAttempt.json()).includes(producer.email), false);

  const malformedSession = await fetch(`${app.baseUrl}/api/v1/auth/me`, {
    headers: { cookie: 'dontcrash_session=malformed' },
  });
  assert.equal(malformedSession.status, 401);
});
