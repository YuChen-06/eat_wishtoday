# Roadmap

Eat WishToday is an anonymous, mobile-first campus meal picker: a React PWA, a Fastify API and PostgreSQL, with a self-hosted Admin behind password login or Cloudflare Access. This file tracks direction only. Architecture rationale is in [decisions](docs/decisions.md); implementation task logs stay local and are not committed.

## Shipped

- Student app: Decide, Explore, device-local History and Settings; installable PWA with an offline catalog; six accents, light/dark/system appearance and text sizes.
- Admin: catalog, prices, media, CSV import/export, availability, announcements, data quality, audit and scoped RBAC.
- Deployment: Docker Compose, nginx, Cloudflare Tunnel and Access JWT verification.

## Next

- Extend the existing Access application to `/api/admin-access/*` and `/api/v1/admin/*`, map an operator email with the Access CLI, verify a real Access login and catalog write, then disable password auth where Access is used.
- Verify supply hours against on-site evidence and keep the published menu current.
- Check install, update, offline and storage behavior on real devices.
- Add monitoring and alerting for the Tunnel and API. Enable R2 media storage when an account is ready.

## Not planned

Student accounts, OAuth, favorites, ratings, reviews, sharing and cloud history; public rankings or discovery; off-campus places. The student app stays anonymous and device-local.

A GitHub release follows each verified deployment.
