<p align="center"><img src="docs/assets/logo.svg" width="88" height="88" alt="Eat WishToday"></p>

# Eat WishToday

[简体中文](README.md) | English

Eat WishToday is a lightweight meal picker for campus canteens. No sign-up or login is needed: draw a random meal, browse the menu, find stalls on campus, and keep your meal history on your device.

[**Open the live app →**](https://eat.ychub.xyz/)

[![Check](https://github.com/YuChen-06/eat_wishtoday/actions/workflows/check.yml/badge.svg)](https://github.com/YuChen-06/eat_wishtoday/actions/workflows/check.yml)
[![Release](https://img.shields.io/github/v/release/YuChen-06/eat_wishtoday?include_prereleases&label=release)](https://github.com/YuChen-06/eat_wishtoday/releases)
[![License](https://img.shields.io/github/license/YuChen-06/eat_wishtoday)](LICENSE)

<table>
<tr>
<td><img src="docs/screenshots/decide.png" width="210" alt="Decide screen"></td>
<td><img src="docs/screenshots/result.png" width="210" alt="Drawn meal result"></td>
<td><img src="docs/screenshots/explore.png" width="210" alt="Menu list with prices"></td>
</tr>
<tr><td align="center">Decide</td><td align="center">Result</td><td align="center">Explore</td></tr>
<tr>
<td><img src="docs/screenshots/history.png" width="210" alt="Device-local meal history"></td>
<td><img src="docs/screenshots/settings.png" width="210" alt="Settings screen"></td>
<td></td>
</tr>
<tr><td align="center">History</td><td align="center">Settings</td><td></td></tr>
</table>

Screenshots from the live app on December 13, 2026.

## Features

- **Decide**: a weighted draw within the selected campus and canteen, with unlimited rerolls and daily dish or stall exclusions. Meals you ate recently only lose weight and never shrink the candidate pool. Dishes without configured supply hours stay eligible; known closures, disabled items and daily exclusions are filtered out. Enabled means the catalog row is active; drawable also requires no exclusion and no known closure; only confirmed on-sale dishes are labeled on sale.
- **Explore**: search the campus menu, browse prices and stall locations, and open a dish detail. Prices and supply hours can change, so check at the counter.
- **Local history**: record a confirmed meal or add one you ate earlier, then edit or delete it. History stays in IndexedDB on the device and can be exported as JSON and imported again.
- **Settings**: system, light or dark appearance, six accents, three text sizes, and clearing of local history, dining preferences and rebuildable caches.
- **Installable PWA**: add it to the home screen, browse cached menus offline, and keep local data across app updates.
- **Admin**: manage campuses, canteens, floors, stalls, dishes, prices and media, with CSV import/export, announcements, data-quality checks and audit. Sign in through Cloudflare Access or an independent password, scoped by school. Production Admin operations are deferred; the authentication and authorization code remains.

The student app has no accounts, favorites, ratings, comments, sharing or cloud sync.

## Quick start

Requirements: Node.js 24+, npm 10+ and Docker Compose.

```bash
git clone https://github.com/YuChen-06/eat_wishtoday.git
cd eat_wishtoday
npm ci
cp .env.example .env
```

Set `POSTGRES_PASSWORD` in `.env`, then use the same password in `DATABASE_URL` and `TEST_DATABASE_URL`. Start the database and seed synthetic development data:

```bash
docker compose --env-file .env up -d --wait
npm run db:migrate
npm run db:seed
npm run dev
```

Open <http://127.0.0.1:5173>. The checked-in fixtures are synthetic and do not represent the live campus menu.

For a production build with a service worker:

```bash
npm run preview   # http://localhost:58366
```

To use the Admin for the first time, build and then create a password admin. Production Admin operations are currently deferred; the flow below remains for self-hosted deployments:

```bash
printf '%s\n' "$ADMIN_PASSWORD" | node apps/api/dist/auth/admin-credential-command.js create operator
```

With Cloudflare Access, no password is needed. Create or map an admin directly:

```bash
npm run admin:access -- grant operator@example.com Operator --create
npm run admin:access -- list
npm run admin:access -- revoke operator@example.com --grants
```

Set the Access environment in `.env.deploy`; see [authentication](docs/authentication.md) and [Cloudflare deployment](docs/deployment-cloudflare.md).

## Stack and architecture

```mermaid
flowchart LR
  PWA["React PWA · IndexedDB"] --> CF["Cloudflare"]
  Admin["Admin"] --> Access["Cloudflare Access"]
  Access --> CF
  CF --> N["nginx"]
  N --> API["Fastify API"]
  API --> DB[("PostgreSQL")]
  API --> Media["MediaStorage"]
```

- **Web**: React 19, Vite, React Router, Radix primitives, a Base UI Drawer, Lucide icons, `idb` for device-local IndexedDB, and Workbox for the service worker.
- **API**: Fastify 5, TypeBox route schemas, OpenAPI, RFC 9457 errors, CSV import, media handling and audit.
- **Data**: PostgreSQL with Drizzle schema and migrations. Media metadata lives in the database; image bytes sit behind the `MediaStorage` interface.
- **Shared packages**: `packages/contracts` holds request/response schemas, and `packages/decision-engine` holds eligibility, weighted draw and supply-hour evaluation shared by Web and API.

Layout: `apps/web` is the student and Admin interface, `apps/api` is the Fastify service, and `packages/*` are shared packages.

School → Campus → Canteen → Floor → Stall. A Dish is sold through an Offering at a Stall; prices keep historical intervals, and supply hours and date exceptions are optional. Student requests are anonymous. Admin requests are scoped by school and catalog grants, and Cloudflare Access JWTs are verified server-side against the official JWKS.

## Self-hosting and docs

The repository includes Docker Compose, nginx, PostgreSQL, a Cloudflare Tunnel profile and deployment examples:

- [Docker deployment](docs/deployment-docker.md)
- [Cloudflare Tunnel and Access](docs/deployment-cloudflare.md)
- [Authentication and admin bootstrap](docs/authentication.md)
- [API contract](docs/openapi.json) (generated from Fastify schemas)
- [Architecture](docs/architecture.md) and [decisions](docs/decisions.md)
- [Documentation index](docs/README.md)

## Development and contributing

```bash
npm run check          # typecheck, OpenAPI drift, unit tests
npm test               # unit + PostgreSQL integration tests
npm run build
npm run test:e2e       # isolated PostgreSQL + Playwright
```

GitHub Actions runs `check`, the production build, the PostgreSQL integration suite and core Chromium E2E. See [CONTRIBUTING.md](CONTRIBUTING.md) and [the GitHub workflow](docs/github-workflow.md).

## License and attribution

MIT. This project builds on the original [Bistu-OSSDT-2026/eat-what-today](https://github.com/Bistu-OSSDT-2026/eat-what-today) work, whose copyright notice is retained in [LICENSE](LICENSE). Menu photos and reviewed catalog evidence remain in [docs/data](docs/data).
