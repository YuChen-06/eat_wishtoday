# Eat WishToday

Eat WishToday is a campus dining app with a React/PWA client, Fastify API, and PostgreSQL.

The student Web app supports anonymous menu browsing, meal decisions, daily exclusions, and device-local meal history. The operations Admin has a separate password login. Development catalog data is synthetic and does not represent a real campus menu.

## Requirements

- Node.js 24 or newer
- npm 10 or newer
- Docker Compose

## Quick start

```bash
npm ci
test -f .env || cp .env.example .env
```

Set a local `POSTGRES_PASSWORD` and use the same credentials in `DATABASE_URL` and `TEST_DATABASE_URL`. Then start the development services and initialize the database:

```bash
docker compose --env-file .env config --quiet
docker compose --env-file .env up -d --wait
npm run db:migrate
npm run db:seed
npm run dev
```

Open the Vite development app at `http://127.0.0.1:5173`. It proxies `/api` to the local Fastify server on port `3001` by default. PostgreSQL binds to loopback only. Compose reuses its named PostgreSQL volume; do not remove it to fix routine startup problems.

If a GUI loads `compose.yaml`, give it the project directory and its `.env`, or select that file in the GUI's Compose environment settings. A GUI launched separately does not inherit variables exported in your terminal. If loading fails with `POSTGRES_PASSWORD` missing, run `config --quiet` as shown above. A GUI action that only starts an existing container uses the environment stored when that container was created.

If this checkout already has a custom Compose project, set `COMPOSE_PROJECT_NAME` in `.env` to that project name before starting services. Keep the password that matches the existing database. Compose project names determine which named volume is used.

For the built, revision-checked preview, use `npm run preview`. It builds, applies incremental migrations, safely replaces only a preview process owned by this checkout, starts API and Web, and checks their runtime identity. Default listener is local. For intentional device testing from other networks, set `PREVIEW_HOST=0.0.0.0` in `.env` before running the preview. This exposes anonymous development content on every host interface; publish no real user data or production secrets there. Port ownership and public reachability still depend on host firewall, NAT, and network policy.

Direct HTTP IP preview is for anonymous browsing. Admin sign-in and PWA validation require `http://localhost:58366` or an HTTPS origin. Admin writes use the exact `BETTER_AUTH_URL` origin. See [production topology and status](docs/deployment-cloudflare.md).

Anonymous browsing needs no school or mail credentials. Decide offers a canteen selector when the campus has multiple canteens. Explore lists the campus menu with search and a canteen filter where applicable. New draws can include enabled offerings with open or unknown supply hours. Known closures exclude an offering from the draw. The Web refreshes displayed prices on foreground return and every five minutes while visible and online. A variable-price offering can show a unit price such as `¥1.48/50克`. See the [Longzihu catalog batch and its publication instructions](docs/data/henau-longzihu-canteen1-floor3-batch-report.md).

When a student first confirms a draw, the app checks the latest menu loaded on the device against the current time, selected scope, and daily exclusions. It rejects an offering that has been removed or is known to be unavailable. The same check works with the saved menu offline and the app reminds students to confirm availability and price at the stall. Students can record an already confirmed choice, add a past meal, and edit or delete local records. Settings holds appearance, text size, history clearing, and dining preference reset. The student MVP omits accounts, favorites, sharing, and cloud sync.

Admin uses Cloudflare Access when `CF_ACCESS_ENABLED=true`: the API verifies the `Cf-Access-Jwt-Assertion` header against the team JWKS, issuer and audience, then maps the verified email to an application admin with a live catalog grant. Create the password account and mapping after migrations:

```bash
credential-source | \
  node apps/api/dist/auth/admin-credential-command.js create OPERATOR_USERNAME
node scripts/grant-access-admin.mjs operator@example.com OPERATOR_USERNAME
```

Replace `credential-source` with the command that reads from your password
manager. The password is read from stdin. Rotate or revoke accounts with the same
command and see [Admin credential operations](docs/admin-credential-operations.md)
for deployment details. Password sign-in stays available while
`ADMIN_PASSWORD_AUTH_ENABLED` is `true`; after real Access login works, set it to
`false` to remove `/api/admin-auth/*`. The Admin entry is `/admin`.

## Checks

```bash
git config core.hooksPath .githooks   # once per clone: pre-push runs npm run check
npm run check
npm run typecheck
npm test
npm run build
npm run test:e2e
npm run api:check -w @eat/api
npm run preview:smoke
```

Integration/E2E tests create isolated databases and need a PostgreSQL role that can create databases. Playwright Chromium is required. WebKit tests run when its browser is installed; on Ubuntu without root, `scripts/install-webkit-libs.sh` extracts the missing runtime libraries into the Playwright cache. `npm run dev:doctor` checks Node/npm, local environment shape, database/migration health, preview identity, and the exact Admin auth origin without printing secrets.

## API contract

Fastify route schemas are the source of truth for the public API. `npm run api:spec` regenerates [docs/openapi.json](docs/openapi.json), and `npm run api:check` fails when the checked-in contract is stale; `npm run check` includes that gate. Raw API documentation stays disabled in production unless `API_DOCS_ENABLED=true` is set deliberately.

## Project docs

- [Roadmap](ROADMAP.md)
- [Docs index](docs/README.md)
- [Architecture](docs/architecture.md)
- [Decisions](docs/decisions.md)
- [Docker deployment](docs/deployment-docker.md)
- [Cloudflare pilot deployment](docs/deployment-cloudflare.md)
- [Research references](refs/README.md)

Development and review take place on [GitHub](https://github.com/YuChen-06/eat_wishtoday). See the [contribution guide](CONTRIBUTING.md). This project is MIT licensed. See [LICENSE](LICENSE). It started from https://github.com/Bistu-OSSDT-2026/eat-what-today, whose license notice is retained.
