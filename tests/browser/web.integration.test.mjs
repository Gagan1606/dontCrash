import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { Pool } from 'pg';
import { createApp } from '../../src/app.mjs';
import { runMigrations } from '../../src/db/migrate.mjs';
import { createUser } from '../integration/helpers.mjs';
import { createApiClient } from '../../web/api-client.mjs';
import { renderMessages } from '../../web/ui.mjs';

/** @param {import('node:test').TestContext} t */
async function setup(t) {
  const pool = new Pool({ connectionString: process.env.TEST_DATABASE_URL });
  await runMigrations(pool);
  const provider = { async generate() { return { text: 'Third-party motor cover is required.', claims: [{ text: 'Third-party motor cover is required.', sourceIds: ['10000000-0000-4000-8000-000000000001'] }] }; } };
  const server = createApp({ pool, sessionSecret: 'm3-browser-tests-session-secret-32-bytes', modelProvider: provider });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Test server did not bind to a TCP port');
  t.after(async () => { server.close(); await once(server, 'close'); await pool.end(); });
  return { pool, baseUrl: `http://127.0.0.1:${address.port}` };
}

/** @param {string} baseUrl */
function cookieClient(baseUrl) {
  /** @type {string | undefined} */
  let cookie;
  /** @param {RequestInfo | URL} url @param {RequestInit} [init] */
  const fetchWithCookie = async (url, init = {}) => {
    const headers = new Headers(init.headers);
    if (cookie) headers.set('cookie', cookie);
    const response = await fetch(url, { ...init, headers });
    const setCookie = response.headers.get('set-cookie');
    if (setCookie) cookie = setCookie.split(';')[0] ?? undefined;
    return response;
  };
  return createApiClient(baseUrl, fetchWithCookie);
}

test('client uses the real M2 API and PostgreSQL for isolated Consumer and Producer histories and citations', async (t) => {
  const app = await setup(t);
  const consumer = await createUser(app.pool, 'consumer');
  const producer = await createUser(app.pool, 'producer');
  const consumerApi = cookieClient(app.baseUrl);
  const producerApi = cookieClient(app.baseUrl);
  await consumerApi.login(consumer.email, consumer.password);
  await producerApi.login(producer.email, producer.password);

  const created = await consumerApi.createConversation(crypto.randomUUID());
  const conversationId = created.conversation.id;
  const submitted = await consumerApi.submitQuestion(conversationId, 'Is motor insurance required?', crypto.randomUUID());
  const history = await consumerApi.listMessages(conversationId);
  assert.equal(history.items.length, 2);
  assert.equal(history.items[1].id, submitted.messages[1].id);
  assert.equal(history.items[1].citations[0].publisher, 'Insurance Regulatory and Development Authority of India');
  assert.match(renderMessages(history.items), /Third-party motor cover is required\./);
  assert.match(renderMessages(history.items), /irdai\.gov\.in/);
  assert.equal((await producerApi.listConversations()).items.length, 0);
  await assert.rejects(producerApi.listMessages(conversationId), (/** @type {unknown} */ error) => error instanceof Error && 'status' in error && error.status === 404);

  const persisted = await app.pool.query(
    `SELECT count(*)::int AS count FROM messages m JOIN conversations c ON c.id = m.conversation_id WHERE c.user_id = $1`,
    [consumer.id],
  );
  assert.equal(persisted.rows[0].count, 2);
});
