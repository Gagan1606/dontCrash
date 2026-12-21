import { readConfig } from '../config/env.mjs';
import { createPool } from './pool.mjs';
import { runMigrations } from './migrate.mjs';

const config = readConfig();
const pool = createPool(config.databaseUrl);
try {
  await runMigrations(pool);
  console.log('Database migrations applied.');
} finally {
  await pool.end();
}
