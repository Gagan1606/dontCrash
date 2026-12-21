# Browser client

The client is a responsive, dependency-free HTML/CSS/JavaScript module under `web/`. It uses the M1/M2 `/api/v1` contracts, sends the session cookie with same-origin requests, and stores no credentials or session tokens in browser storage.

## Local and container use

Build the static client and same-origin API proxy:

```sh
docker build -t dontcrash-web -f web/Dockerfile web
docker run --rm -p 3103:80 -e API_ORIGIN=http://host.docker.internal:3000 --add-host=host.docker.internal:host-gateway dontcrash-web
```

Start the M2 API on host port 3000 first, then open `http://localhost:3103`. The proxy serves static files and forwards `/api/*` to the `API_ORIGIN` URL. In a container deployment, set `API_ORIGIN` to the API service's internal address. The API should use secure cookies when exposed over HTTPS.

## Browser checks

Client unit and real-API tests:

```sh
node --test tests/browser/*.test.mjs
```

Set `TEST_DATABASE_URL` to this worktree's isolated PostgreSQL test database for the integration case. It uses the real M2 API and persists conversation, message, and citation state in PostgreSQL.

Use keyboard navigation to verify sign-in fields and buttons, conversation selection, message composer, loading/error announcements, and citation links. At narrow widths, the conversation list moves above the message view. Citation links open in a separate tab with `noopener noreferrer`.
