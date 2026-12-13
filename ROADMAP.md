# Roadmap

GitHub `main` carries an anonymous mobile-first PWA, Fastify API, PostgreSQL, and a password/Cloudflare Access Admin. `https://eat.ychub.xyz` is the public origin behind the `eat-wishtoday` Tunnel; the student catalog, prices and local history are live.

## Done

Anonymous Decide, Explore, device-local History, and Settings with six accents, light/dark/system appearance and text size. Draws include enabled offerings with unknown supply hours, keep daily exclusions and recent-meal soft weighting, and reject known closures. Service workers activate updates immediately and the PWA manifest is served with the correct MIME type. The Longzihu 学生一食堂 3层 batch is published: 169 offerings, 168 public, 16 operating units, November 24, 2026 photo prices. Admin password auth, scoped RBAC, catalog/media/import/availability/audit/announcement tooling and Docker packaging are live. Student accounts, HENAU OAuth, favorites, ratings, submissions and cloud history were removed.

## Now

Cloudflare Access JWT verification is implemented for Admin APIs with an explicit password fallback. The remaining rollout step is operator configuration: map a real Access identity to an existing admin user, set `CF_ACCESS_TEAM_DOMAIN` and `CF_ACCESS_AUD`, validate the edge login, then set `ADMIN_PASSWORD_AUTH_ENABLED=false`. The production database currently has no active admin grant, so an operator account must be provisioned before Admin work.

## Open for production

Supply-hours verification with on-site evidence, a real-device sweep of update/offline/storage behavior, monitoring and alerting for Tunnel and API, Admin account provisioning, and continued catalog maintenance. R2 media storage remains optional and requires enabling R2 on the Cloudflare account. A new GitHub Release follows the next verified deployment.

## Later

Rankings/trends as separate measures, public discovery, and off-campus Places. Public text review stays deferred unless ratings fail a concrete meal-choice need.

This file tracks direction only. Implementation steps belong in plans/active/; completed plans move to plans/archive/.
