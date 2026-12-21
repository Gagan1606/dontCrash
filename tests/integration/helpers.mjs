import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { Pool } from 'pg';
import { createApp } from '../../src/app.mjs';
import { runMigrations } from '../../src/db/migrate.mjs';
import { hashPassword } from '../../src/auth/password.mjs';

export const testPassword = 'm1-test-password-9f3d';

export async function startTestApp() {
  const connectionString = process.env.TEST_DATABASE_URL;
  if (!connectionString) throw new Error('TEST_DATABASE_URL is required');

  const pool = new Pool({ connectionString });
  await runMigrations(pool);

  const server = createApp({ pool, sessionSecret: 'local-test-session-secret-at-least-32-bytes' });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');

  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Test server did not bind to a TCP port');
  return {
    pool,
    baseUrl: `http://127.0.0.1:${address.port}`,
    close: async () => {
      server.close();
      await once(server, 'close');
      await pool.end();
    },
  };
}

/** @param {Pool} pool @param {'consumer' | 'producer'} [role] @param {boolean} [disabled] */
export async function createUser(pool, role = 'consumer', disabled = false) {
  const email = `m1-${randomUUID()}@example.test`;
  const passwordHash = await hashPassword(testPassword);
  const result = await pool.query(
    `INSERT INTO users (email, password_hash, role, disabled_at)
     VALUES ($1, $2, $3, CASE WHEN $4 THEN now() ELSE NULL END)
     RETURNING id, email, role`,
    [email, passwordHash, role, disabled],
  );
  return { ...result.rows[0], password: testPassword };
}

/** @param {string} baseUrl @param {{email: string, password: string}} user */
export async function login(baseUrl, user) {
  const response = await fetch(`${baseUrl}/api/v1/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: user.email, password: user.password }),
  });
  const cookie = response.headers.get('set-cookie');
  return { response, cookie };
}

/** @param {string} baseUrl @param {string | null} cookie @param {string} path @param {RequestInit} [init] */
export async function authenticatedFetch(baseUrl, cookie, path, init = {}) {
  if (!cookie) throw new Error('An authenticated request requires a session cookie');
  const headers = new Headers(init.headers);
  headers.set('cookie', cookie);
  return fetch(`${baseUrl}${path}`, { ...init, headers });
}
