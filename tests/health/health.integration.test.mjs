import test from 'node:test';
import assert from 'node:assert/strict';
import { Pool } from 'pg';
import { createApp } from '../../src/app.mjs';
import { startTestApp, createUser, login, authenticatedFetch } from '../integration/helpers.mjs';

/** @param {import('node:test').TestContext} t */
async function withApp(t) {
  const app = await startTestApp();
  t.after(() => app.close());
  return app;
}

test('health is public and reports database readiness', async (t) => {
  const app = await withApp(t);
  const response = await fetch(`${app.baseUrl}/api/v1/health`);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { status: 'ok', database: 'ready' });
});

test('health rejects invalid query input and unsupported methods', async (t) => {
  const app = await withApp(t);
  const invalid = await fetch(`${app.baseUrl}/api/v1/health?unexpected=1`);
  assert.equal(invalid.status, 400);
  const unsupported = await fetch(`${app.baseUrl}/api/v1/health`, { method: 'POST' });
  assert.equal(unsupported.status, 405);
});

test('health has the same public behavior for consumer and producer sessions', async (t) => {
  const app = await withApp(t);
  for (const role of /** @type {Array<'consumer' | 'producer'>} */ (['consumer', 'producer'])) {
    const user = await createUser(app.pool, role);
    const { cookie } = await login(app.baseUrl, user);
    const response = await authenticatedFetch(app.baseUrl, cookie, '/api/v1/health');
    assert.equal(response.status, 200);
  }
});

test('health reports database failure without exposing internals', async (t) => {
  const pool = new Pool({ connectionString: 'postgresql://postgres@127.0.0.1:1/unavailable', connectionTimeoutMillis: 100 });
  const server = createApp({ pool, sessionSecret: 'local-test-session-secret-at-least-32-bytes' });
  server.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  t.after(async () => {
    server.close();
    await pool.end();
  });

  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Test server did not bind to a TCP port');
  const response = await fetch(`http://127.0.0.1:${address.port}/api/v1/health`);
  assert.equal(response.status, 503);
  const body = await response.json();
  assert.equal(body.error.code, 'DATABASE_UNAVAILABLE');
  assert.equal(JSON.stringify(body).includes('ECONNREFUSED'), false);
});
