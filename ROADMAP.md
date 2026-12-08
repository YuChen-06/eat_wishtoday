# Roadmap

GitHub `main` carries a mobile-first PWA, Fastify API, PostgreSQL, and an operations Admin. `https://eat.ychub.xyz` is the intended public origin. On December 8, 2026, the production Tunnel had zero connections and public traffic was unavailable. See [deployment status](docs/deployment-cloudflare.md).

## Done

Catalog and scoped Admin RBAC, daily exclusions, favorites, meal history with correction and deletion, ratings, fixed and variable pricing, canonical menu CSV, moderated contributions, announcements, audit, data quality, campus facts, offline catalog, and Docker packaging. The legacy mini program, CustomPools, and Insights were removed. The earlier HENAU sign-in and all-day draw policy are documented in the decision history.

## Now

The local MVP candidate centers on anonymous menu browsing, draws from confirmed supply windows, daily exclusions, and device-local meal history. Settings adds appearance and local data controls. Accounts, favorites, sharing, and cloud sync are outside the student MVP. The separate password Admin maintains the catalog. The isolated LAN directory contains 13 offerings at 龙子湖校区 / 学生一食堂 / 3层. Supply hours and current prices still need operating confirmation. See [the November 25, 2026 pilot release record](docs/data/henau-longzihu-canteen1-floor3-reviewed.md#2026-11-25-线上发布).

## Open for production

A consistent restore rehearsal from the original PostgreSQL and media volumes, a healthy Tunnel and approved ingress, credential provisioning for the first password Admin, verified supply hours and prices, GitHub review and CI, monitoring, and real-device QA. Public HENAU OAuth remains paused.

## Later

Rankings/trends as separate measures, public discovery, and off-campus Places. Public Text Review stays deferred unless Ratings fail a concrete meal-choice need.

This file tracks direction only. Implementation steps belong in plans/active/; completed plans move to plans/archive/.
