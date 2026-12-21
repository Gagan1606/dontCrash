import { pathToFileURL } from 'node:url';
import { createApp } from './app.mjs';
import { readConfig } from './config/env.mjs';
import { runMigrations } from './db/migrate.mjs';
import { createPool } from './db/pool.mjs';

export async function start() {
  const config = readConfig();
  const pool = createPool(config.databaseUrl);
  try {
    await runMigrations(pool);
    const server = createApp({
      pool,
      sessionSecret: config.sessionSecret,
      secureCookies: config.secureCookies,
    });
    server.listen(config.port, config.host);
    await new Promise((resolve, reject) => {
      server.once('listening', resolve);
      server.once('error', reject);
    });
    return { server, pool };
  } catch (error) {
    await pool.end();
    throw error;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  start().then(({ server, pool }) => {
    const shutdown = async () => {
      server.close();
      await pool.end();
      process.exit(0);
    };
    process.once('SIGINT', shutdown);
    process.once('SIGTERM', shutdown);
    const address = server.address();
    console.log(`dontCrash local server listening on ${typeof address === 'object' && address ? address.port : 'unknown'}`);
  }).catch((error) => {
    console.error(error instanceof Error ? error.message : 'Server startup failed');
    process.exitCode = 1;
  });
}
