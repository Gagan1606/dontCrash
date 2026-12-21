# dontCrash M1 walking skeleton

## Requirements

- Node.js 26 or later
- Docker Desktop with WSL integration (for local PostgreSQL), or a reachable PostgreSQL 17 instance
- A session secret of at least 32 bytes

## Start PostgreSQL

The Compose service uses port 55433 by default to avoid colliding with an existing local PostgreSQL container:

```sh
docker compose up -d postgres
```

Set `DATABASE_URL` to the Compose database, for example `postgresql://postgres:postgres@127.0.0.1:55433/dontcrash_demo`. Copy `.env.example` to `.env` and replace the local session and demo account values. The application reads `.env` only if a later runtime loader is configured; for now export variables in the shell or use your normal local env manager.

## Provision demo users and run

Set `DATABASE_URL`, `SESSION_SECRET`, `DEMO_CONSUMER_EMAIL`, `DEMO_CONSUMER_PASSWORD`, `DEMO_PRODUCER_EMAIL`, and `DEMO_PRODUCER_PASSWORD` in the shell, then run:

```sh
npm run seed:demo
npm run dev
```

The server listens on `http://127.0.0.1:3000` by default. Health: `GET /api/v1/health`.

## Checks

```sh
npm test
npm run lint
npm run typecheck
```

Integration tests require `TEST_DATABASE_URL` pointing to a disposable PostgreSQL database. They apply migrations and insert uniquely named test users; they do not reset or drop the database.
