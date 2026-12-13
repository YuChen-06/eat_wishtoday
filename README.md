# Eat WishToday 今天吃什么

An anonymous, mobile-first campus meal picker for Henan Agricultural University, built as a PWA with a Fastify API, PostgreSQL and a self-hosted Admin. No account is needed to decide what to eat.

[**Open the live app →**](https://eat.ychub.xyz/)

[![Release](https://img.shields.io/github/v/release/YuChen-06/eat_wishtoday?include_prereleases&label=release)](https://github.com/YuChen-06/eat_wishtoday/releases)
[![License](https://img.shields.io/github/license/YuChen-06/eat_wishtoday)](LICENSE)
[![Check](https://github.com/YuChen-06/eat_wishtoday/actions/workflows/check.yml/badge.svg)](https://github.com/YuChen-06/eat_wishtoday/actions/workflows/check.yml)
![Node](https://img.shields.io/badge/node-%E2%89%A524-339933)

<table>
<tr>
<td><img src="docs/screenshots/decide.png" width="210" alt="今天吃什么 decision screen"></td>
<td><img src="docs/screenshots/result.png" width="210" alt="Drawn meal result with price and stall"></td>
<td><img src="docs/screenshots/explore.png" width="210" alt="Campus menu list with prices"></td>
</tr>
<tr>
<td align="center">Decide</td>
<td align="center">Result</td>
<td align="center">Explore</td>
</tr>
<tr>
<td><img src="docs/screenshots/history.png" width="210" alt="Device-local meal history"></td>
<td><img src="docs/screenshots/settings.png" width="210" alt="Appearance and local data settings"></td>
<td></td>
</tr>
<tr>
<td align="center">History</td>
<td align="center">Settings</td>
<td></td>
</tr>
</table>

Screenshots are from the deployed app on December 13, 2026.

## Features

- **Decide** — weighted random meal choice within a campus and optional canteen, unlimited rerolls, daily dish/window exclusions and recent-meal soft weighting.
- **Explore** — search the campus menu, browse continuous prices and stall locations, and open an offering detail.
- **Local history** — record a confirmed meal, add a past meal, edit or delete local records. History stays in IndexedDB on the device.
- **Honest availability** — enabled offerings with unknown supply hours remain eligible; known closures, disabled items and daily exclusions are excluded. Schedules are optional.
- **Settings** — system/light/dark mode, six accents, three text sizes, plus local history and preference reset.
- **PWA** — installable, offline catalog, immediate service-worker updates and local data preserved across releases.
- **Swipeable result sheet** — native-feeling bottom sheet with real swipe-to-dismiss, a unified action area and no decorative controls.
- **Local data controls** — export/import meal history as validated JSON, manage only rebuildable caches, and keep themes/preferences separate.
- **Admin** — catalog, prices, media, CSV import/export, announcements, data quality, audit and scoped RBAC via Cloudflare Access or an independent password login.

The student app intentionally has no accounts, favorites, ratings, comments, sharing or cloud sync.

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

For a production-style preview with a production build and service worker:

```bash
npm run preview   # http://localhost:58366
```

## Admin

Build first, then create a password admin (development or another deployment that chooses password login):

```bash
printf '%s\n' "$ADMIN_PASSWORD" | node apps/api/dist/auth/admin-credential-command.js create operator
```

For Cloudflare Access, create or map an admin without a password credential:

```bash
npm run admin:access -- grant operator@example.com Operator --create
npm run admin:access -- list
npm run admin:access -- revoke operator@example.com --grants
```

Set the Access environment in `.env.deploy` and see [authentication](docs/authentication.md) and [deployment](docs/deployment-cloudflare.md).

## Architecture

```mermaid
flowchart LR
  PWA["React PWA / IndexedDB"] --> CF["Cloudflare edge"]
  Admin["Admin browser"] --> Access["Cloudflare Access"]
  Access --> CF
  CF --> N["nginx"]
  N --> API["Fastify API"]
  API --> DB[("PostgreSQL")]
  API --> M["MediaStorage"]
```

- `apps/web` — React 19, Vite, React Router, Radix primitives, Lucide, IndexedDB via `idb`, Workbox service worker.
- `apps/api` — Fastify 5, TypeBox route schemas, OpenAPI, RFC 9457 errors, CSV import, media pipeline, audit.
- `packages/contracts` — shared request/response schemas.
- `packages/decision-engine` — eligibility, weighted draw and supply-time evaluation shared by Web and API.
- `packages/db` — Drizzle schema and PostgreSQL migrations.
- School → Campus → Canteen → Floor → Stall. A Dish is sold through an Offering at a Stall; prices are historical intervals.

Public student requests are unauthenticated. Admin access is scoped by school and catalog grant; Cloudflare Access JWTs are verified server-side with the official JWKS.

## Self-hosting

The repository includes Docker Compose, nginx, PostgreSQL, a Cloudflare Tunnel profile and deployment examples:

- [Docker deployment](docs/deployment-docker.md)
- [Cloudflare Tunnel and Access](docs/deployment-cloudflare.md)
- [Authentication and admin bootstrap](docs/authentication.md)
- [API contract](docs/openapi.json) — generated from Fastify schemas
- [Architecture](docs/architecture.md) and [decisions](docs/decisions.md)

## Development

```bash
npm run check          # typecheck, OpenAPI drift, unit tests
npm test               # unit + PostgreSQL integration tests
npm run build
npm run test:e2e       # isolated PostgreSQL + Playwright
```

GitHub Actions runs the check, production build, PostgreSQL integration suite and core Chromium E2E. See [CONTRIBUTING.md](CONTRIBUTING.md) and [the GitHub workflow](docs/github-workflow.md).

## License and attribution

MIT. This project builds on the original [Bistu-OSSDT-2026/eat-what-today](https://github.com/Bistu-OSSDT-2026/eat-what-today) work; its copyright notice is retained in [LICENSE](LICENSE). Menu photos and reviewed catalog evidence remain in [docs/data](docs/data).
