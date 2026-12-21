import { hashPassword } from '../src/auth/password.mjs';
import { readConfig } from '../src/config/env.mjs';
import { createPool } from '../src/db/pool.mjs';
import { runMigrations } from '../src/db/migrate.mjs';

const config = readConfig();
/** @param {string} name @returns {string} */
function requiredEnv(name) {
  const value = process.env[name];
  if (!value) throw new Error(`Set ${name} before seeding demo users.`);
  return value;
}

const entries = [
  { email: requiredEnv('DEMO_CONSUMER_EMAIL'), password: requiredEnv('DEMO_CONSUMER_PASSWORD'), role: 'consumer' },
  { email: requiredEnv('DEMO_PRODUCER_EMAIL'), password: requiredEnv('DEMO_PRODUCER_PASSWORD'), role: 'producer' },
];

const pool = createPool(config.databaseUrl);
try {
  await runMigrations(pool);
  for (const entry of entries) {
    const passwordHash = await hashPassword(entry.password);
    await pool.query(
      `INSERT INTO users (email, password_hash, role)
       VALUES ($1, $2, $3)
       ON CONFLICT ((lower(email))) DO UPDATE
       SET password_hash = EXCLUDED.password_hash, role = EXCLUDED.role, disabled_at = NULL`,
      [entry.email.trim().toLowerCase(), passwordHash, entry.role],
    );
  }
  console.log('Demo users provisioned.');
} finally {
  await pool.end();
}
