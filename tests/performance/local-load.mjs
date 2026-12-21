import { once } from 'node:events';
import { Pool } from 'pg';
import { createApp } from '../../src/app.mjs';
import { runMigrations } from '../../src/db/migrate.mjs';
import { createUser, login } from '../integration/helpers.mjs';

const connectionString = process.env.PERF_DATABASE_URL ?? process.env.TEST_DATABASE_URL;
if (!connectionString) throw new Error('Set PERF_DATABASE_URL to a disposable PostgreSQL database.');
const sourceId = '10000000-0000-4000-8000-000000000001';
const sourceRecord = {
  id: sourceId,
  title: 'IRDAI consumer education',
  publisher: 'Insurance Regulatory and Development Authority of India',
  canonicalUrl: 'https://irdai.gov.in/consumer-education',
  contentText: 'Motor vehicle owners should maintain legally required third-party insurance cover.',
  publishedAt: '2024-01-01',
  dataPeriod: null,
  contentHash: 'm6-performance-controlled-record-v1',
  retrievedAt: new Date().toISOString(),
};
const pool = new Pool({ connectionString });
await runMigrations(pool);
const provider = {
  async generate() {
    return { text: 'Motor vehicle owners should maintain legally required third-party insurance cover.', claims: [{ text: 'Motor vehicle owners should maintain legally required third-party insurance cover.', sourceIds: [sourceId] }] };
  },
};
const sourceProvider = {
  async topicsForQuestion() { return ['insurance']; },
  async retrieve() { return { records: [sourceRecord], cacheHit: false }; },
};
const app = createApp({ pool, sessionSecret: 'local-performance-session-secret-over-32-bytes', modelProvider: provider, sourceProvider });
app.listen(0, '127.0.0.1');
await once(app, 'listening');
const address = app.address();
if (!address || typeof address === 'string') throw new Error('Performance API did not bind to a TCP port.');
const baseUrl = `http://127.0.0.1:${address.port}`;

/** @param {number} count @returns {Promise<Array<{cookie: string, conversationId: string}>>} */
async function createSessions(count) {
  const sessions = [];
  for (let index = 0; index < count; index += 1) {
    const user = await createUser(pool, index % 2 ? 'producer' : 'consumer');
    const result = await login(baseUrl, user);
    if (!result.response.ok || !result.cookie) throw new Error('Could not create a performance test session.');
    const response = await fetch(`${baseUrl}/api/v1/conversations`, {
      method: 'POST',
      headers: { cookie: result.cookie, 'content-type': 'application/json', 'idempotency-key': crypto.randomUUID() },
      body: '{}',
    });
    if (!response.ok) throw new Error(`Could not create performance conversation: ${response.status}`);
    sessions.push({ cookie: result.cookie, conversationId: (await response.json()).conversation.id });
  }
  return sessions;
}

/** @param {number[]} values @param {number} fraction */
const percentile = (values, fraction) => [...values].sort((a, b) => a - b)[Math.ceil(values.length * fraction) - 1];
/** @param {number} milliseconds */
const wait = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds));

/** @param {{cookie: string, conversationId: string}} session @param {string} question */
async function issue(session, question) {
  const started = performance.now();
  const response = await fetch(`${baseUrl}/api/v1/conversations/${session.conversationId}/messages`, {
    method: 'POST',
    headers: { cookie: session.cookie, 'content-type': 'application/json', 'idempotency-key': crypto.randomUUID() },
    body: JSON.stringify({ content: question }),
  });
  const elapsed = performance.now() - started;
  if (response.status !== 201) throw new Error(`Performance request failed: HTTP ${response.status} (${await response.text()})`);
  await response.text();
  return elapsed;
}

/** @param {string} label @param {Array<{cookie: string, conversationId: string}>} sessions @param {number} count @param {number} intervalMs @param {string} question */
async function profile(label, sessions, count, intervalMs, question) {
  /** @type {number[]} */
  const latencies = [];
  const started = performance.now();
  const jobs = Array.from({ length: count }, async (_, index) => {
    const target = started + index * intervalMs;
    await wait(Math.max(0, target - performance.now()));
    latencies.push(await issue(sessions[index % sessions.length], question));
  });
  await Promise.all(jobs);
  return { label, requests: count, durationSeconds: Number(((performance.now() - started) / 1000).toFixed(1)), p95Ms: Number(percentile(latencies, 0.95).toFixed(1)), maxMs: Number(Math.max(...latencies).toFixed(1)) };
}

try {
  const databaseUsers = await createSessions(10);
  const liveUsers = await createSessions(10);
  const sustainedUsers = await createSessions(10);
  const burstUsers = await createSessions(30);
  const concurrentUsers = await createSessions(10);
  const results = [];
  results.push(await profile('database answers, 100 requests at 1 request/second', databaseUsers, 100, 1000, 'What is motor third party insurance cover?'));
  results.push(await profile('controlled approved-source answers, 100 requests at 1 request/second', liveUsers, 100, 1000, 'What is the current motor third party insurance requirement?'));
  results.push(await profile('sustained load, 100 requests at 1 request/second', sustainedUsers, 100, 1000, 'What is motor third party insurance cover?'));
  results.push(await profile('burst load, 300 requests at 5 requests/second for 60 seconds', burstUsers, 300, 200, 'What is motor third party insurance cover?'));
  const concurrentStarted = performance.now();
  const concurrent = await Promise.all(concurrentUsers.map((user) => issue(user, 'What is motor third party insurance cover?')));
  results.push({ label: '10 concurrent users', requests: 10, durationSeconds: Number(((performance.now() - concurrentStarted) / 1000).toFixed(1)), p95Ms: Number(percentile(concurrent, 0.95).toFixed(1)), maxMs: Number(Math.max(...concurrent).toFixed(1)) });
  const failures = results.filter((result) => {
    const threshold = result.label.includes('approved-source') ? 30_000 : 15_000;
    return result.p95Ms > threshold;
  });
  console.log(JSON.stringify({ mode: 'deterministic model stub; controlled in-process approved-source fixture; local PostgreSQL', thresholds: { databaseP95Ms: 15000, approvedSourceP95Ms: 30000 }, results, passed: failures.length === 0 }, null, 2));
  if (failures.length) process.exitCode = 1;
} finally {
  app.close();
  await once(app, 'close');
  await pool.end();
}
