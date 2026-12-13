# Roadmap

Eat WishToday is an anonymous, mobile-first campus meal picker: a React PWA, a Fastify API and PostgreSQL, with a self-hosted Admin behind password login or Cloudflare Access. This file tracks direction only. Architecture rationale is in [decisions](docs/decisions.md); implementation task logs stay local and are not committed. Production Admin operations are deferred in 0.1.0.

## Shipped

- Student app: Decide, Explore, device-local History and Settings; installable PWA with an offline catalog; six accents, light/dark/system appearance and text sizes.
- Admin: catalog, prices, media, CSV import/export, availability, announcements, data quality, audit and scoped RBAC.
- Deployment: Docker Compose, nginx, Cloudflare Tunnel and Access JWT verification.

## Next

- Verify supply hours against on-site evidence and keep the published menu current.
- Check install, update, offline and storage behavior on real devices.
- Add monitoring and alerting for the Tunnel and API. Enable R2 media storage when an account is ready.

## Deferred

- Production Admin operations. The application, Access JWT verification, password fallback, scoped RBAC and audit remain. No operator is provisioned, the Access application is not extended to the Admin API paths, and password auth stays enabled. Revisit only with an authorized operator and a completed login, catalog read/write, audit and logout check.

## Not planned

Student accounts, OAuth, favorites, ratings, reviews, sharing and cloud history; public rankings or discovery; off-campus places. The student app stays anonymous and device-local.

A GitHub release follows each verified deployment.
