import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { Pool } from 'pg';
import { runMigrations } from '../../src/db/migrate.mjs';
import { SourceRetrievalProvider } from '../../src/sources/provider.mjs';
import { SourceRepository } from '../../src/db/repositories/sources/repository.mjs';

async function withDatabase(t) {
  const connectionString = process.env.TEST_DATABASE_URL;
  if (!connectionString) throw new Error('TEST_DATABASE_URL is required');
  const pool = new Pool({ connectionString });
  await runMigrations(pool);
  const sourceId = crypto.randomUUID();
  await pool.query('INSERT INTO sources (id, publisher, domain, allowed_path_prefix, topic, source_type, reviewed_at) VALUES ($1, $2, $3, $4, $5, $6, now())', [sourceId, 'Controlled source', '127.0.0.1', '/approved/', 'safety', 'dataset']);
  t.after(() => pool.end());
  return { pool, sourceId };
}

async function withServer(t, handler) {
  const server = createServer(handler);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('HTTP server did not bind');
  t.after(() => new Promise((resolve) => server.close(resolve)));
  return `http://127.0.0.1:${address.port}`;
}

test('provider fetches an approved registered document and persists original provenance', async (t) => {
  const { pool, sourceId } = await withDatabase(t);
  const base = await withServer(t, (_request, response) => {
    response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    response.end('<title>Safety report</title><p>Approved crash statistics.</p>');
  });
  const entry = { sourceId, publisher: 'Controlled source', domain: new URL(base).hostname, allowedPathPrefix: '/approved/', topic: 'safety', sourceType: 'dataset', urls: [`${base}/approved/report`] };
  const repository = new SourceRepository(pool);
  const provider = new SourceRetrievalProvider({ repository, registry: [entry], fetchImpl: fetch });
  const result = await provider.retrieve({ question: 'crash statistics', topics: ['safety'], currentStatus: false });
  assert.equal(result.records.length, 1);
  assert.match(result.records[0].contentText, /Approved crash statistics/);
  assert.equal(result.records[0].publisher, entry.publisher);
  assert.ok(result.records[0].contentHash);
  const stored = await pool.query('SELECT canonical_url, publisher FROM source_records sr JOIN sources s ON s.id = sr.source_id WHERE sr.source_id = $1', [sourceId]);
  assert.equal(stored.rows.length, 1);
  assert.equal(stored.rows[0].canonical_url, `${base}/approved/report`);
  assert.equal(stored.rows[0].publisher, entry.publisher);
});

test('provider rejects off-scope paths before requesting and excludes partial error bodies', async (t) => {
  const { pool, sourceId } = await withDatabase(t);
  let hits = 0;
  const base = await withServer(t, (_request, response) => { hits += 1; response.end('<p>secret partial data</p>'); });
  const entry = { sourceId, publisher: 'Controlled source', domain: new URL(base).hostname, allowedPathPrefix: '/approved/', topic: 'safety', sourceType: 'dataset', urls: [`${base}/outside/data`] };
  const provider = new SourceRetrievalProvider({ repository: new SourceRepository(pool), registry: [entry] });
  await assert.rejects(provider.retrieve({ question: 'crash', topics: ['safety'], currentStatus: false }), { code: 'NOT_ALLOWED' });
  assert.equal(hits, 0);
  assert.equal((await pool.query('SELECT count(*)::int AS n FROM source_records WHERE source_id = $1', [sourceId])).rows[0].n, 0);
});

test('provider rejects bad media, oversize, and redirects without persisting partial evidence', async (t) => {
  const { pool, sourceId } = await withDatabase(t);
  const base = await withServer(t, (request, response) => {
    if (request.url === '/approved/redirect') { response.writeHead(302, { location: '/outside/redirected' }); response.end(); return; }
    if (request.url === '/approved/json') { response.writeHead(200, { 'content-type': 'application/json' }); response.end('{"answer":"bad"}'); return; }
    response.writeHead(200, { 'content-type': 'text/csv' }); response.end('a'.repeat(500));
  });
  const urls = ['redirect', 'json', 'large'].map((name) => `${base}/approved/${name}`);
  const registry = urls.map((url) => ({ sourceId, publisher: 'Controlled source', domain: new URL(base).hostname, allowedPathPrefix: '/approved/', topic: 'safety', sourceType: 'dataset', urls: [url] }));
  const provider = new SourceRetrievalProvider({ repository: new SourceRepository(pool), registry, maxBytes: 100 });
  for (const url of urls) await assert.rejects(provider.retrieve({ question: 'crash', topics: ['safety'], currentStatus: false, url }));
  assert.equal((await pool.query('SELECT count(*)::int AS n FROM source_records WHERE source_id = $1', [sourceId])).rows[0].n, 0);
});

test('repository deduplicates identical records, versions changed content, and serves fresh cache', async (t) => {
  const { pool, sourceId } = await withDatabase(t);
  const repository = new SourceRepository(pool);
  const baseRecord = { sourceId, canonicalUrl: 'https://example.gov.in/reports/latest', title: 'Report', publisher: 'Controlled source', publishedAt: null, dataPeriod: '2024', retrievedAt: new Date().toISOString(), contentText: 'value one' };
  const first = await repository.save(baseRecord);
  const repeated = await repository.save(baseRecord);
  const changed = await repository.save({ ...baseRecord, contentText: 'value two' });
  assert.equal(first.id, repeated.id);
  assert.notEqual(first.id, changed.id);
  assert.equal((await repository.getFresh(baseRecord.canonicalUrl, 86400000)).id, changed.id);
  assert.equal((await pool.query('SELECT count(*)::int AS n FROM source_records WHERE source_id = $1', [sourceId])).rows[0].n, 2);
});
