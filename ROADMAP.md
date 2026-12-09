# Roadmap

GitHub `main` carries a mobile-first PWA, Fastify API, PostgreSQL, and an operations Admin. `https://eat.ychub.xyz` is the intended public origin. On December 8, 2026, the production Tunnel had zero connections and public traffic was unavailable. See [deployment status](docs/deployment-cloudflare.md).

## Done

Catalog and scoped Admin RBAC, daily exclusions, favorites, meal history with correction and deletion, ratings, fixed and variable pricing, canonical menu CSV, moderated contributions, announcements, audit, data quality, campus facts, offline catalog, and Docker packaging. The legacy mini program, CustomPools, and Insights were removed. The earlier HENAU sign-in and all-day draw policy are documented in the decision history.

## Now

The local Live MVP candidate centers on anonymous menu browsing, draws that include offerings with unknown supply hours, daily exclusions, and device-local meal history. Settings holds appearance and local data controls. The separate password Admin maintains the catalog. The reviewed 龙子湖校区 / 学生一食堂 / 3层 batch expands the 13-offering pilot and includes prices from November 24, 2026 menu photos. Publication requires target window IDs and an announcement with the photo date. See the [catalog batch report](docs/data/henau-longzihu-canteen1-floor3-batch-report.md).

## Open for production

A consistent restore rehearsal from the original PostgreSQL and media volumes, a healthy Tunnel and approved ingress, credential provisioning for the first password Admin, catalog publication, supply-hours verification, GitHub review and CI, monitoring, and real-device QA. Public HENAU OAuth remains paused.

## Later

Rankings/trends as separate measures, public discovery, and off-campus Places. Public Text Review stays deferred unless Ratings fail a concrete meal-choice need.

This file tracks direction only. Implementation steps belong in plans/active/; completed plans move to plans/archive/.
