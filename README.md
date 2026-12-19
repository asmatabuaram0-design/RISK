# Risk

Risk - Free HTTP Interceptor, API Client & Mocking Tool for Web & Mobile Apps. 100% free, no plans, no limits.

## What is in the app

| Route | What it does |
| --- | --- |
| `/rules` | HTTP rules engine: redirect, modify headers, modify request/response body, delay, insert scripts, block. Groups, search, live toggles, JSON import/export. |
| `/mocks` | Mock server. Every endpoint is published to `/api/mock/<workspaceId>/<path>` and answers real HTTP requests. |
| `/api-client` | Request builder with params, auth, headers, bodies, collections, and a response viewer. Active rules are applied. |
| `/sessions` | Network logs and session recorder: applied rules, payload inspection, saved sessions, HAR export, traffic simulator. |
| `/settings` | Telemetry toggle (`dataCollectionStatus`), identity, transport, backup/restore, reset. |
| `/pricing`, `/plans` | 100% Free Forever. |
| `/goodbye/` | Uninstall page. Sends one `extension_uninstalled` beacon unless telemetry is disabled or the browser is headless. |
| `/auth/desktop` | Desktop app / extension sign-in bridge (`?port=<loopback port>&state=<nonce>`). |

All user data (rules, mocks, collections, logs, settings) lives in `localStorage`. PostgreSQL only stores published
mock endpoints, uninstall events and one-time desktop auth codes. Tables are created automatically on first use.
The sidebar reports when the browser extension is connected. Its install dialog can create an unpacked extension folder
directly on supported browsers, or provide `/risk-extension.zip` as a fallback. Use **Load unpacked** from
`chrome://extensions` with Developer mode enabled.

## Run locally

Requirements: Node.js 20 or newer, and PostgreSQL 14 or newer (or Docker).

```bash
npm install
cp .env.example .env        # Windows PowerShell: Copy-Item .env.example .env
docker compose up -d        # starts PostgreSQL on 127.0.0.1:5432 (skip if you run your own)
npm run dev                 # http://localhost:3000
```

The database tables are created automatically the first time an API route needs them. If you use your own PostgreSQL,
put its connection string in `.env` as `DATABASE_URL`. Drizzle Kit reads that value from `.env` when you run `npx drizzle-kit push`.

Useful scripts: `npm run dev`, `npm run build`, `npm run start`, `npm run lint`, `npm run typecheck`.

### Where things are

| Path | Contents |
| --- | --- |
| `src/app` | Routes (pages and API handlers). `(app)` holds the pages that share the sidebar. |
| `src/components` | UI: `rules/`, `mocks/`, `api-client/`, `sessions/`, `settings/`, shared `ui.tsx`, `overlays.tsx`, `code.tsx`. |
| `src/lib/engine.ts` | The rules engine (matching, redirect, headers, body, delay, script, block). |
| `src/lib/store.ts` | The `localStorage` store, sample-data seeding, backup and import. |
| `src/lib/transport.ts` | Sends requests through the engine, directly or via `/api/proxy`, and writes the network log. |
| `src/lib/head-script.ts` | Legacy-domain redirect, host allowlist, theme and favicon bootstrap. |
| `src/lib/samples.ts` | The first-run sample rules, mocks and collections. |
| `src/db` | Drizzle schema and automatic table creation. |

## How rules reach traffic

A web page cannot intercept other tabs. Rules run on every request sent through Risk itself: the API Client and the
recorder's traffic simulator. The engine is in `src/lib/engine.ts` and is a set of pure functions.

## Environment variables

| Variable | Default | Purpose |
| --- | --- | --- |
| `DATABASE_URL` | required | PostgreSQL connection string. |
| `RISK_ENFORCE_HOST_ALLOWLIST` | `false` | Set to `true` to redirect any host that is not `app.risk.io`, `beta.risk.io`, `localhost`, a `risk-dev*` subdomain or a numeric IP to `RISK_APP_URL`. Off by default so previews and self-hosted copies on other domains stay usable; the check still runs and is shown under Settings → Host validation. |
| `RISK_APP_URL` | `https://app.risk.io/` | Canonical app URL (always normalised to end with `/`). |
| `RISK_LEGACY_HOSTS` | `app.risk.in` | Comma-separated legacy hosts that always forward to `RISK_APP_URL`, keeping path, query and hash. |
| `RISK_EXTRA_ALLOWED_HOSTS` | empty | Comma-separated extra hosts to allow. |
| `RISK_PROXY_ALLOW_PRIVATE` | `false` | Set to `true` to let the server proxy call private/loopback addresses (self-hosting only). |

The four host-validation variables are baked into the page when the app is built, so rebuild after changing them.
`DATABASE_URL` and `RISK_PROXY_ALLOW_PRIVATE` are read at runtime.
