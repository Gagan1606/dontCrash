import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { Pool } from 'pg';
import { createApp } from '../../src/app.mjs';
import { runMigrations } from '../../src/db/migrate.mjs';
import { createUser, login, authenticatedFetch } from '../integration/helpers.mjs';

test('question submissions are limited to 100 per user per hour', async (t) => {
  const pool = new Pool({ connectionString: process.env.TEST_DATABASE_URL });
  await runMigrations(pool);
  let now = Date.now();
  const app = createApp({ pool, sessionSecret: 'local-test-session-secret-at-least-32-bytes', modelProvider: { async generate() { return { text: 'No supported evidence.', claims: [] }; } }, now: () => now });
  app.listen(0, '127.0.0.1');
  await once(app, 'listening');
  const address = app.address();
  if (!address || typeof address === 'string') throw new Error('Test server did not bind to a TCP port');
  t.after(async () => { app.close(); await once(app, 'close'); await pool.end(); });

  const user = await createUser(pool, 'producer');
  const session = await login(`http://127.0.0.1:${address.port}`, user);
  assert.equal(session.response.status, 200);
  const baseUrl = `http://127.0.0.1:${address.port}`;
  const created = await authenticatedFetch(baseUrl, session.cookie, '/api/v1/conversations', {
    method: 'POST', headers: { 'content-type': 'application/json', 'idempotency-key': crypto.randomUUID() }, body: '{}',
  });
  const conversationId = (await created.json()).conversation.id;
  const path = `/api/v1/conversations/${conversationId}/messages`;
  const submit = () => authenticatedFetch(baseUrl, session.cookie, path, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'idempotency-key': crypto.randomUUID() },
    body: JSON.stringify({ content: 'What is motor third party insurance?' }),
  });

  for (let minute = 0; minute < 10; minute += 1) {
    for (let request = 0; request < 10; request += 1) assert.equal((await submit()).status, 201);
    now += 60_001;
  }
  const limited = await submit();
  assert.equal(limited.status, 429);
  assert.equal((await limited.json()).error.code, 'RATE_LIMITED');
  assert.equal((await pool.query('SELECT count(*)::int AS n FROM messages WHERE conversation_id = $1', [conversationId])).rows[0].n, 200);
});
