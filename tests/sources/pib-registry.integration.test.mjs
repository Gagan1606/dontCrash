import test from 'node:test';
import assert from 'node:assert/strict';
import { Pool } from 'pg';
import { runMigrations } from '../../src/db/migrate.mjs';
import { SourceRepository } from '../../src/db/repositories/sources/repository.mjs';
import { SourceRetrievalProvider } from '../../src/sources/provider.mjs';

test('the exact approved PIB accident-causes page is registered, topic-routable, and not treated as cached evidence', async (t) => {
  const pool = new Pool({ connectionString: process.env.TEST_DATABASE_URL });
  await runMigrations(pool);
  t.after(() => pool.end());

  const repository = new SourceRepository(pool);
  const provider = new SourceRetrievalProvider({ repository });
  const registry = await repository.listRegistry();
  const entry = registry.find((item) => item.domain === 'pib.gov.in' && item.topic === 'road accident causes');
  assert.ok(entry);
  assert.equal(entry.publisher, 'Press Information Bureau, Ministry of Road Transport and Highways');
  assert.equal(entry.allowedPathPrefix, '/PressReleasePage.aspx');
  assert.deepEqual(entry.urls, ['https://pib.gov.in/PressReleasePage.aspx?PRID=1983548&lang=2&reg=48']);
  assert.deepEqual(await provider.topicsForQuestion('What are the top 10 causes of road accidents?'), ['road accident causes']);
  assert.equal(await repository.getFresh(entry.urls[0], 24 * 60 * 60 * 1000), null);
});
