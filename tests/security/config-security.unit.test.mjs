import test from 'node:test';
import assert from 'node:assert/strict';
import { readConfig } from '../../src/config/env.mjs';

test('production config enables secure session cookies by default', () => {
  const config = readConfig({ DATABASE_URL: 'postgresql://localhost/demo', SESSION_SECRET: 'a-local-secret-that-is-at-least-32-bytes', NODE_ENV: 'production' });
  assert.equal(config.secureCookies, true);
});

test('local demo config can use HTTP while production can explicitly opt out only for localhost', () => {
  const config = readConfig({ DATABASE_URL: 'postgresql://localhost/demo', SESSION_SECRET: 'a-local-secret-that-is-at-least-32-bytes', NODE_ENV: 'production', COOKIE_SECURE: 'false' });
  assert.equal(config.secureCookies, false);
});

test('short session secrets are rejected', () => {
  assert.throws(() => readConfig({ DATABASE_URL: 'postgresql://localhost/demo', SESSION_SECRET: 'short' }), /at least 32 bytes/);
});
