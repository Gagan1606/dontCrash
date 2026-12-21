import { readdir, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const defaultDirectory = fileURLToPath(new URL('../../db/migrations/', import.meta.url));

/** @param {import('pg').Pool} pool @param {string} [migrationsDirectory] */
export async function runMigrations(pool, migrationsDirectory = defaultDirectory) {
  const files = (await readdir(migrationsDirectory))
    .filter((file) => /^\d+_[a-z0-9_]+\.sql$/i.test(file))
    .sort();
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query("SELECT pg_advisory_xact_lock(hashtext('dontcrash:migrations'))");
    await client.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        version text PRIMARY KEY,
        applied_at timestamptz NOT NULL DEFAULT now()
      )
    `);
    for (const file of files) {
      const version = file.slice(0, -4);
      const existing = await client.query('SELECT 1 FROM schema_migrations WHERE version = $1', [version]);
      if (existing.rowCount) continue;
      const sql = await readFile(new URL(`../../db/migrations/${file}`, import.meta.url), 'utf8');
      await client.query(sql);
      await client.query('INSERT INTO schema_migrations (version) VALUES ($1)', [version]);
    }
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}
