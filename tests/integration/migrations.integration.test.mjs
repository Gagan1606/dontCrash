import test from 'node:test';
import assert from 'node:assert/strict';
import { Pool } from 'pg';
import { runMigrations } from '../../src/db/migrate.mjs';

test('M1 migration creates user/session schema and is safely repeatable', async (t) => {
  const pool = new Pool({ connectionString: process.env.TEST_DATABASE_URL });
  t.after(() => pool.end());

  await runMigrations(pool);
  await runMigrations(pool);

  const tables = await pool.query(`
    SELECT table_name FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name IN ('users', 'sessions', 'schema_migrations')
  `);
  assert.deepEqual(new Set(tables.rows.map((row) => row.table_name)), new Set(['users', 'sessions', 'schema_migrations']));

  const roles = await pool.query(`
    SELECT constraint_name FROM information_schema.table_constraints
    WHERE table_name = 'users' AND constraint_type = 'CHECK'
  `);
  assert.ok(roles.rows.length > 0);
});
