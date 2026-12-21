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
  const provider = { calls: 0, async generate() { this.calls += 1; return { text: 'Third party cover is required.', claims: [{ text: 'Third party cover is required.', sourceIds: ['10000000-0000-4000-8000-000000000001'] }] }; } };
  const app = createApp({ pool, sessionSecret: 'local-test-session-secret-at-least-32-bytes', modelProvider: provider });
  app.listen(0, '127.0.0.1');
  await once(app, 'listening');
  const address = app.address();
  if (!address || typeof address === 'string') throw new Error('Test server did not bind to a TCP port');
  t.after(async () => { app.close(); await once(app, 'close'); await pool.end(); });
  return { pool, provider, baseUrl: `http://127.0.0.1:${address.port}` };
}

/** @param {string} baseUrl @param {Pool} pool @param {'consumer' | 'producer'} [role] */
async function userSession(baseUrl, pool, role = 'consumer') {
  const user = await createUser(pool, role);
  const session = await login(baseUrl, user);
  return { user, cookie: session.cookie };
}

/** @param {string} baseUrl @param {string | null} cookie @param {string} [key] */
async function createConversation(baseUrl, cookie, key = crypto.randomUUID()) {
  return authenticatedFetch(baseUrl, cookie, '/api/v1/conversations', {
    method: 'POST', headers: { 'content-type': 'application/json', 'idempotency-key': key }, body: '{}',
  });
}

test('conversation list is user scoped and supports both roles', async (/** @type {import('node:test').TestContext} */ t) => {
  const app = await setup(t);
  const consumer = await userSession(app.baseUrl, app.pool, 'consumer');
  const producer = await userSession(app.baseUrl, app.pool, 'producer');
  const created = await createConversation(app.baseUrl, consumer.cookie);
  assert.equal(created.status, 201);
  const conversation = (await created.json()).conversation;
  const own = await authenticatedFetch(app.baseUrl, consumer.cookie, '/api/v1/conversations');
  assert.equal(own.status, 200);
  assert.deepEqual((await own.json()).items.map((/** @type {{id: string}} */ item) => item.id), [conversation.id]);
  const other = await authenticatedFetch(app.baseUrl, producer.cookie, '/api/v1/conversations');
  assert.equal(other.status, 200);
  assert.deepEqual((await other.json()).items, []);
});

test('conversation list rejects unauthenticated and invalid pagination requests', async (/** @type {import('node:test').TestContext} */ t) => {
  const app = await setup(t);
  assert.equal((await fetch(`${app.baseUrl}/api/v1/conversations`)).status, 401);
  const user = await userSession(app.baseUrl, app.pool);
  const invalid = await authenticatedFetch(app.baseUrl, user.cookie, '/api/v1/conversations?limit=0');
  assert.equal(invalid.status, 422);
  assert.deepEqual((await invalid.json()).error.code, 'VALIDATION_ERROR');
});

test('conversation create validates input and persists exactly one idempotent row', async (/** @type {import('node:test').TestContext} */ t) => {
  const app = await setup(t);
  const user = await userSession(app.baseUrl, app.pool);
  const invalid = await authenticatedFetch(app.baseUrl, user.cookie, '/api/v1/conversations', { method: 'POST', headers: { 'content-type': 'application/json', 'idempotency-key': crypto.randomUUID() }, body: JSON.stringify({ title: 12 }) });
  assert.equal(invalid.status, 422);
  const key = crypto.randomUUID();
  const first = await createConversation(app.baseUrl, user.cookie, key);
  const body = await first.json();
  const replay = await createConversation(app.baseUrl, user.cookie, key);
  assert.equal(replay.status, 201);
  assert.equal((await replay.json()).conversation.id, body.conversation.id);
  assert.equal((await app.pool.query('SELECT count(*)::int AS n FROM conversations WHERE user_id = $1', [user.user.id])).rows[0].n, 1);
});

test('conversation create requires authentication and rejects a reused key with changed input', async (/** @type {import('node:test').TestContext} */ t) => {
  const app = await setup(t);
  const key = crypto.randomUUID();
  assert.equal((await fetch(`${app.baseUrl}/api/v1/conversations`, { method: 'POST', headers: { 'content-type': 'application/json', 'idempotency-key': key }, body: '{}' })).status, 401);
  const user = await userSession(app.baseUrl, app.pool);
  await createConversation(app.baseUrl, user.cookie, key);
  const conflict = await authenticatedFetch(app.baseUrl, user.cookie, '/api/v1/conversations', { method: 'POST', headers: { 'content-type': 'application/json', 'idempotency-key': key }, body: JSON.stringify({ title: 'Different' }) });
  assert.equal(conflict.status, 409);
});

test('message listing returns ordered persisted messages for owner only', async (/** @type {import('node:test').TestContext} */ t) => {
  const app = await setup(t);
  const owner = await userSession(app.baseUrl, app.pool, 'consumer');
  const other = await userSession(app.baseUrl, app.pool, 'producer');
  const created = await createConversation(app.baseUrl, owner.cookie);
  const id = (await created.json()).conversation.id;
  const ownerResponse = await authenticatedFetch(app.baseUrl, owner.cookie, `/api/v1/conversations/${id}/messages`);
  assert.equal(ownerResponse.status, 200);
  assert.deepEqual((await ownerResponse.json()).items, []);
  const hidden = await authenticatedFetch(app.baseUrl, other.cookie, `/api/v1/conversations/${id}/messages`);
  assert.equal(hidden.status, 404);
});

test('message listing rejects unauthenticated requests and invalid cursors', async (/** @type {import('node:test').TestContext} */ t) => {
  const app = await setup(t);
  const id = crypto.randomUUID();
  assert.equal((await fetch(`${app.baseUrl}/api/v1/conversations/${id}/messages`)).status, 401);
  const user = await userSession(app.baseUrl, app.pool);
  const response = await authenticatedFetch(app.baseUrl, user.cookie, `/api/v1/conversations/${id}/messages?cursor=not-a-cursor`);
  assert.equal(response.status, 422);
});

test('question submission validates, persists question, answer and citation atomically, and replays idempotently', async (/** @type {import('node:test').TestContext} */ t) => {
  const app = await setup(t);
  const user = await userSession(app.baseUrl, app.pool);
  const created = await createConversation(app.baseUrl, user.cookie);
  const id = (await created.json()).conversation.id;
  const path = `/api/v1/conversations/${id}/messages`;
  const invalid = await authenticatedFetch(app.baseUrl, user.cookie, path, { method: 'POST', headers: { 'content-type': 'application/json', 'idempotency-key': crypto.randomUUID() }, body: JSON.stringify({ content: '' }) });
  assert.equal(invalid.status, 422);
  const key = crypto.randomUUID();
  const first = await authenticatedFetch(app.baseUrl, user.cookie, path, { method: 'POST', headers: { 'content-type': 'application/json', 'idempotency-key': key }, body: JSON.stringify({ content: 'What does insurance law require?' }) });
  assert.equal(first.status, 201);
  const result = await first.json();
  assert.equal(result.messages.length, 2);
  assert.equal(result.messages[1].content, 'Third party cover is required.');
  const replay = await authenticatedFetch(app.baseUrl, user.cookie, path, { method: 'POST', headers: { 'content-type': 'application/json', 'idempotency-key': key }, body: JSON.stringify({ content: 'What does insurance law require?' }) });
  assert.equal((await replay.json()).messages[1].id, result.messages[1].id);
  assert.equal(app.provider.calls, 1);
  assert.equal((await app.pool.query('SELECT count(*)::int AS n FROM messages m JOIN conversations c ON c.id = m.conversation_id WHERE c.user_id = $1', [user.user.id])).rows[0].n, 2);
  assert.equal((await app.pool.query('SELECT count(*)::int AS n FROM message_citations WHERE message_id = $1', [result.messages[1].id])).rows[0].n, 1);
});

test('question submission denies anonymous and cross-user access without side effects', async (/** @type {import('node:test').TestContext} */ t) => {
  const app = await setup(t);
  const owner = await userSession(app.baseUrl, app.pool);
  const other = await userSession(app.baseUrl, app.pool, 'producer');
  const created = await createConversation(app.baseUrl, owner.cookie);
  const id = (await created.json()).conversation.id;
  const path = `/api/v1/conversations/${id}/messages`;
  const key = crypto.randomUUID();
  const anonymous = await fetch(`${app.baseUrl}${path}`, { method: 'POST', headers: { 'content-type': 'application/json', 'idempotency-key': key }, body: JSON.stringify({ content: 'Question?' }) });
  assert.equal(anonymous.status, 401);
  const hidden = await authenticatedFetch(app.baseUrl, other.cookie, path, { method: 'POST', headers: { 'content-type': 'application/json', 'idempotency-key': key }, body: JSON.stringify({ content: 'Question?' }) });
  assert.equal(hidden.status, 404);
  assert.equal(app.provider.calls, 0);
  assert.equal((await app.pool.query('SELECT count(*)::int AS n FROM messages WHERE conversation_id = $1', [id])).rows[0].n, 0);
});
