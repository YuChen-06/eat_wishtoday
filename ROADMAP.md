# Roadmap

GitHub `main` carries an anonymous mobile-first PWA, Fastify API, PostgreSQL, and a password-protected operations Admin. The public origin `https://eat.ychub.xyz` serves revision `693b427` through the Cloudflare Tunnel; Tunnel, ingress, database and catalog were verified on December 13, 2026. See [deployment status](docs/deployment-cloudflare.md).

## Done

Anonymous Decide, Explore, device-local History, and Settings with six accents, light/dark/system appearance and text size. Draws include enabled offerings whose supply hours are unknown, keep daily exclusions and recent-meal soft weighting, and reject known closures. Catalog and scoped Admin RBAC, device-local history with correction and deletion, fixed and variable pricing, canonical menu CSV, announcements, audit, data quality, campus facts, offline catalog, and Docker packaging are in production. The separate password Admin maintains the catalog behind Cloudflare Access. The legacy mini program, CustomPools, Insights, student accounts, favorites, ratings, public comments and contributions are outside the student experience. The earlier HENAU sign-in and all-day draw policy are documented in the decision history.

## Now

The reviewed 龙子湖校区 / 学生一食堂 / 3层 batch is published: 169 offerings, 168 enabled in the public catalog, one disabled 大盘鸡 window, 16 operating units, and November 24, 2026 photo prices. Supply hours and live availability remain `unknown` and the UI says so. See the [catalog batch report](docs/data/henau-longzihu-canteen1-floor3-batch-report.md).

## Open for production

Supply-hours verification with on-site evidence, a real-device QA sweep of update, offline and storage states, monitoring and alerting for the Tunnel and API, and continued catalog maintenance. A new GitHub Release should follow the next verified deployment. Public HENAU OAuth and student accounts are removed.

## Later

Rankings/trends as separate measures, public discovery, and off-campus Places. Public text review stays deferred unless ratings fail a concrete meal-choice need.

This file tracks direction only. Implementation steps belong in plans/active/; completed plans move to plans/archive/.
