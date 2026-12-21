# Local demo operations

This setup runs the web client, API, and PostgreSQL on one machine with Docker Compose. The browser is available at `http://localhost:8080`; PostgreSQL is published only on `127.0.0.1:55438`. Local HTTP is intended for localhost demo use. A hosted environment must terminate TLS 1.2 or later and set `COOKIE_SECURE=true`.

## First start

1. Copy `deploy/.env.example` to `deploy/.env`. Replace the database password with a hex value, the session secret, and both demo passwords. Generate random values with `openssl rand -hex 32`. Set `GEMINI_API_KEY` to enable generated answers; without it, the app remains available but the answer provider returns its safe unavailable response. If the project root `.env` already has the API and demo-account values, it can be used directly with the root-local database defaults shown below.
2. Build and start the app:

   ```sh
   docker compose --env-file deploy/.env -f deploy/compose.yml up --build -d
   ```

   With a project-root `.env`, use this local-only command instead:

   ```sh
   POSTGRES_USER=postgres POSTGRES_PASSWORD=postgres \
     docker compose --env-file .env -f deploy/compose.yml up --build -d
   ```

3. Provision the Consumer and Producer accounts. For `deploy/.env`:

   ```sh
   docker compose --env-file deploy/.env -f deploy/compose.yml run --rm api npm run seed:demo
   ```

   For a project-root `.env`:

   ```sh
   POSTGRES_USER=postgres POSTGRES_PASSWORD=postgres \
     docker compose --env-file .env -f deploy/compose.yml run --rm api npm run seed:demo
   ```

4. Check the API and open the browser:

   ```sh
   curl --fail http://localhost:8080/api/v1/health
   ```

Both roles use the same question and conversation permissions. The seed command is safe to repeat and updates the configured demo accounts. Keep `deploy/.env` on the host and out of source control.

## Routine checks

```sh
docker compose --env-file deploy/.env -f deploy/compose.yml ps
docker compose --env-file deploy/.env -f deploy/compose.yml logs --tail=100 api web postgres
docker compose --env-file deploy/.env -f deploy/compose.yml up --build -d
```

The API applies forward migrations at startup and has a readiness health check. For a local rollback, rebuild from the prior known-good source revision and start the stack again. Do not roll back or edit applied migrations. The PostgreSQL volume is preserved when containers are recreated; do not run `down -v` when demo data should be retained.

## Backup

Install PostgreSQL client tools on the host. Use a backup directory outside the source tree and ensure it is included in the machine’s normal protected storage. The script creates a timestamped custom-format dump with mode `0600` and never rotates or deletes older dumps:

```sh
DATABASE_URL='postgresql://dontcrash:YOUR_DB_PASSWORD@127.0.0.1:55438/dontcrash_demo' \
BACKUP_DIR="$HOME/dontcrash-backups" \
  sh scripts/backup/postgres-backup.sh
```

Schedule this command daily with the host scheduler. Keep at least one recent copy outside the database volume. A local dump on the same machine demonstrates backup and restore mechanics but does not protect against loss of that machine; select a separate protected destination before relying on it for disaster recovery.

## Restore exercise

Restore only into a new, empty disposable database. The restore script checks that the target has no public tables and refuses a populated target; it never drops or overwrites anything.

```sh
createdb -h 127.0.0.1 -p 55438 -U dontcrash dontcrash_restore_test
DATABASE_URL='postgresql://dontcrash:YOUR_DB_PASSWORD@127.0.0.1:55438/dontcrash_restore_test' \
  sh scripts/restore/postgres-restore-disposable.sh "$HOME/dontcrash-backups/dontcrash-YYYYMMDDTHHMMSSZ.dump"
```

After restore, verify representative rows and source provenance:

```sh
psql 'postgresql://dontcrash:YOUR_DB_PASSWORD@127.0.0.1:55438/dontcrash_restore_test' \
  -c 'SELECT (SELECT count(*) FROM users) AS users, (SELECT count(*) FROM conversations) AS conversations, (SELECT count(*) FROM messages) AS messages, (SELECT count(*) FROM message_citations) AS citations, (SELECT count(*) FROM source_records) AS source_records;'
```

Record the dump timestamp, restore start/end time, and row counts for each recovery exercise. A dump no older than 24 hours demonstrates the RPO target. Record a restore within one business day to demonstrate the manual RTO target.

## Security and performance checks

Run checks against the isolated disposable PostgreSQL test database, not the live demo database:

```sh
TEST_DATABASE_URL='postgresql://postgres:postgres@127.0.0.1:55437/dontcrash_test' node --test tests/*/*.test.mjs
npm run lint
npm run typecheck
npm audit --audit-level=high
PERF_DATABASE_URL='postgresql://postgres:postgres@127.0.0.1:55437/dontcrash_test' node tests/performance/local-load.mjs
```

The performance runner exercises 100 database-backed answers and 100 answers using a controlled approved-source fixture, then the 1 request/second sustained, 5 requests/second burst for 60 seconds, and 10 concurrent-user profiles. It reports p95 and maximum latency. Model generation is deterministic and source retrieval is controlled, so these figures measure local application/PostgreSQL behavior; they do not represent Gemini or public-source network latency. NFR-1 remains ≤15 seconds p95 for database answers and ≤30 seconds p95 for approved-source answers.

## Local security notes

- Login attempts are limited to five per account per 15 minutes. Question writes and conversation creation are limited per user to 10 per minute and 100 per hour.
- The local Caddy container serves plain HTTP and the API sets non-Secure cookies so localhost browser sessions work. Do not expose this compose configuration directly to a public network.
- Hosted use needs TLS termination, `COOKIE_SECURE=true`, secrets injected through the host’s secret mechanism, and an approved off-machine backup destination.
- No metrics, tracing, dashboard, or monitoring service is part of this demo setup.
