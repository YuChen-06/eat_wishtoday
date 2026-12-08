# Stage 04 — Dev Runtime & Auth Reliability

## Goal

Fix the observed development login failure, support intentional public anonymous preview across interfaces, make manual credentials verifiable against the live API/database, and add one small non-destructive developer doctor. Preserve secure production Auth, exact origin checks, existing services, and product boundaries. Stop infrastructure work after this checkpoint; next product work is Stage 04D.

## Verified starting state

- Local `main` and `origin/main` were `e61de9c7e9f276d9763e87cac44c7cc9365ff704`; worktree was clean before edits.
- `<private-address>` is on `tailscale0`; `172.28.218.59/24` is on `ens1f3`, the default-route host interface. Local preview listened only on `<private-address>:58366`; another same-checkout Vite process occupied `127.0.0.1:58366`. API was on `127.0.0.1:3001`.
- Both Compose PostgreSQL and Mailpit were healthy. Local account seeder and running API process used the same non-secret DB target (`eat_stage03_dev` on loopback); the actual database contained both synthetic schools and current migration table.
- `.local/dev-accounts.json` had passwords but no target fingerprint or verification timestamp. `--show` displayed file content only.
- A real HTTP sign-in to `<private-address>` returned `403 INVALID_ORIGIN`; the exact configured origin list contained localhost and `https://preview.example.invalid`, not the IP. A localhost API sign-in returned `200`.
- Chromium login through `http://localhost:58366/account/login` returned `200`, stored the Secure Better Auth cookie, and navigated to `/account`. Thus credentials were valid; the rejected IP origin was misdiagnosed as a password problem.
- Current Tailscale Serve status is tailnet-only HTTPS on port 443 but proxies `/` to `127.0.0.1:18080`, which returns “Access Temporarily Unavailable”. `.env` named `:8443`; the HTTPS path and Auth origin were inconsistent. `tailscale serve --help` confirms current CLI accepts a local port target and `--bg`.
- Firewall rules could not be inspected because this session lacks root privileges; outbound public-IP lookup was unavailable. User explicitly authorizes public development-preview exposure. Public ingress/NAT/client reachability remains unverified from a second device.

## Decisions

- `PREVIEW_HOST=0.0.0.0` is an explicit opt-in for anonymous device testing. Do not trust raw HTTP network-IP origins for credential Auth: credentials/cookies would traverse public HTTP in clear text. Use localhost or exact Tailnet HTTPS for authenticated QA. Do not change production cookie, Origin, CSRF, or OAuth policy.
- Keep Vite strict port and default host checks. Allow all numeric IP host headers (Vite default) and only the exact `BETTER_AUTH_URL` hostname for Tailnet HTTPS.
- Keep `npm run preview` as the canonical build/migrate/owned-process/revision smoke launcher. Load `.env` explicitly in that command.
- Store manual QA passwords only in ignored mode-0600 `.local/dev-accounts.json`. Save each rotated password only after Better Auth login and returned-session identity verification. `--verify` must compare the saved target against both local PostgreSQL and the live runtime, then report role/school/email-verification without printing passwords.
- Add only a small `dev:doctor` command; no new service or dependency.
- Tailscale Serve stays tailnet-only. Repoint its stale 443 handler to the canonical local preview only if CLI permission allows and exact existing route is confirmed.

## Changes

- [x] Auth form maps origin, credential, email-verification, and outage errors to separate Chinese messages.
- [x] Dev account seeder checks actual API session identity before saving, saves a non-secret DB/fixture/migration target, and adds `--verify`.
- [x] Non-production runtime exposes an opaque DB target fingerprint for the doctor/seeder; generated OpenAPI stays current.
- [x] `PREVIEW_HOST` network opt-in, existing `.env` loading, exact Vite hostname allowance, and live two-interface smoke.
- [ ] Tailnet HTTPS Serve points to preview and exact origin matches real Serve URL; `tailscale serve --bg --yes 58366` was refused because this user lacks Serve configuration permission. Current Serve still maps the HTTPS origin to `127.0.0.1:18080`.
- [x] Add `dev:doctor`, update README/env/architecture/decisions/roadmap.
- [ ] Archive this plan after merge.
- [x] Rotate all manual QA credentials after invariant fix; do not print or commit passwords.

## Validation

- [x] Auth browser login, session, Favorite, MealLog, Rating, Insights, CustomPool, logout; second-user isolation; scoped editor allow/deny; school Admin catalog, quality, audit, CSV preview.
- [x] `npm run check` (includes typecheck and API/OpenAPI drift), `npm test` (101 tests), `npm run build`, `npm run test:e2e` (69 passed, 1 WebKit skip on clean rerun), `npm run preview:smoke`, `npm run dev:accounts -- --verify`, `npm run dev:doctor`, `git diff --check`.
- [x] Ponytail audit/review found one UI error-mapping issue: generic 403 was incorrectly labeled as an untrusted origin. Only explicit `INVALID_ORIGIN` now receives that message; regression test added.
- [x] Canonical preview restarted after standalone build identity drift; doctor now matches API/Web/worktree. It reports the unavailable Tailnet HTTPS target as a warning.
- [ ] Rebuild/restart preview and verify API/Web/main revisions after fast-forward push.

## Deferred / unknown

- Whether host firewall/NAT exposes `ens1f3` publicly and whether another physical device can connect.
- Whether this account can change system Tailscale Serve configuration.
- Current Serve is HTTPS port 443, tailnet-only, mapped to `127.0.0.1:18080` which returns an unavailable page. CLI refused without sudo. Authorized one-time command after merge: `sudo tailscale serve --bg --yes 58366`.
- `172.28.218.59` is RFC1918 private and `<private-address>` is Tailscale CGNAT space; no globally routed host address was assigned in observed interfaces. Binding is wildcard, but public/NAT/remote-device reachability was not verified. Firewall inspection requires host privileges.
- Public HTTPS for non-Tailnet devices, real HENAU OAuth, production object storage/email, mobile/assistive-tech QA, WebKit runtime, production load, and existing dev-tool advisories.
