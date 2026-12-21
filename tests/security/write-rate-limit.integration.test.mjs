import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { Pool } from 'pg';
import { createApp } from '../../src/app.mjs';
import { runMigrations } from '../../src/db/migrate.mjs';
import { createUser, login, authenticatedFetch } from '../integration/helpers.mjs';

/** @param {import('node:test').TestContext} t */
async function setup(t) {
  const pool = new Pool({ connectionString: process.env.TEST_DATABASE_URL });
  await runMigrations(pool);
  let now = Date.now();
  const provider = { calls: 0, async generate() { this.calls += 1; return { text: 'Supported answer.', claims: [] }; } };
  const app = createApp({ pool, sessionSecret: 'local-test-session-secret-at-least-32-bytes', modelProvider: provider, now: () => now });
  app.listen(0, '127.0.0.1');
  await once(app, 'listening');
  const address = app.address();
  if (!address || typeof address === 'string') throw new Error('Test server did not bind to a TCP port');
  t.after(async () => { app.close(); await once(app, 'close'); await pool.end(); });
  return { pool, provider, baseUrl: `http://127.0.0.1:${address.port}`, advance: (/** @type {number} */ milliseconds) => { now += milliseconds; } };
}

/** @param {string} baseUrl @param {Pool} pool */
async function session(baseUrl, pool) {
  const user = await createUser(pool, 'consumer');
  const result = await login(baseUrl, user);
  assert.equal(result.response.status, 200);
  return { user, cookie: result.cookie };
}

/** @param {string} baseUrl @param {string | null} cookie */
async function createConversation(baseUrl, cookie) {
  return authenticatedFetch(baseUrl, cookie, '/api/v1/conversations', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'idempotency-key': crypto.randomUUID() },
    body: '{}',
  });
}

test('conversation creation is limited to 10 per user per minute and rejected writes have no database effect', async (/** @type {import('node:test').TestContext} */ t) => {
  const app = await setup(t);
  const user = await session(app.baseUrl, app.pool);
  for (let index = 0; index < 10; index += 1) assert.equal((await createConversation(app.baseUrl, user.cookie)).status, 201);
  const limited = await createConversation(app.baseUrl, user.cookie);
  assert.equal(limited.status, 429);
  assert.equal((await limited.json()).error.code, 'RATE_LIMITED');
  assert.equal((await app.pool.query('SELECT count(*)::int AS n FROM conversations WHERE user_id = $1', [user.user.id])).rows[0].n, 10);
});

test('question submissions are limited to 10 per minute and rejected writes have no message side effects', async (/** @type {import('node:test').TestContext} */ t) => {
  const app = await setup(t);
  const user = await session(app.baseUrl, app.pool);
  const created = await createConversation(app.baseUrl, user.cookie);
  const conversationId = (await created.json()).conversation.id;
  const path = `/api/v1/conversations/${conversationId}/messages`;
  for (let index = 0; index < 10; index += 1) {
    const response = await authenticatedFetch(app.baseUrl, user.cookie, path, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'idempotency-key': crypto.randomUUID() },
      body: JSON.stringify({ content: `Question ${index}?` }),
    });
    assert.equal(response.status, 201);
  }
  const limited = await authenticatedFetch(app.baseUrl, user.cookie, path, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'idempotency-key': crypto.randomUUID() },
    body: JSON.stringify({ content: 'One more question?' }),
  });
  assert.equal(limited.status, 429);
  assert.equal((await limited.json()).error.code, 'RATE_LIMITED');
  assert.equal((await app.pool.query('SELECT count(*)::int AS n FROM messages WHERE conversation_id = $1', [conversationId])).rows[0].n, 20);
});

test('rate limits are per user and expire after one minute', async (/** @type {import('node:test').TestContext} */ t) => {
  const app = await setup(t);
  const user = await session(app.baseUrl, app.pool);
  for (let index = 0; index < 10; index += 1) assert.equal((await createConversation(app.baseUrl, user.cookie)).status, 201);
  assert.equal((await createConversation(app.baseUrl, user.cookie)).status, 429);
  const other = await session(app.baseUrl, app.pool);
  assert.equal((await createConversation(app.baseUrl, other.cookie)).status, 201);
  app.advance(60_001);
  assert.equal((await createConversation(app.baseUrl, user.cookie)).status, 201);
});
