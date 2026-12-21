import test from 'node:test';
import assert from 'node:assert/strict';
import { createApiClient } from '../../web/api-client.mjs';

test('API client sends credentials and JSON requests with idempotency keys', async () => {
  /** @type {Array<{url: RequestInfo | URL, init: RequestInit}>} */
  const calls = [];
  const api = createApiClient('http://example.test', async (url, init) => {
    calls.push({ url, init: init ?? {} });
    return new Response(JSON.stringify({ conversation: { id: 'c1' } }), { status: 201, headers: { 'content-type': 'application/json' } });
  });
  const response = await api.createConversation('test-key');
  assert.equal(response.conversation.id, 'c1');
  const call = calls.at(0);
  assert.ok(call);
  assert.equal(call.init.credentials, 'include');
  assert.equal(new Headers(call.init.headers).get('idempotency-key'), 'test-key');
  assert.equal(call.init.body, '{}');
});

test('API client converts the API error envelope into a displayable error', async () => {
  const api = createApiClient('http://example.test', async () => new Response(JSON.stringify({ error: { code: 'VALIDATION_ERROR', message: 'The request is invalid.' } }), { status: 422, headers: { 'content-type': 'application/json' } }));
  await assert.rejects(api.listConversations(), (/** @type {unknown} */ error) => error instanceof Error && 'code' in error && error.code === 'VALIDATION_ERROR' && error.message === 'The request is invalid.');
});

test('API client handles a slow request through AbortSignal timeout', async () => {
  /** @type {AbortSignal | undefined} */
  let captured;
  const api = createApiClient('http://example.test', async (_url, init = {}) => {
    captured = init.signal ?? undefined;
    return new Response(JSON.stringify({ user: { id: 'u1' } }), { status: 200, headers: { 'content-type': 'application/json' } });
  }, 25);
  await api.currentUser();
  assert.ok(captured instanceof AbortSignal);
});
