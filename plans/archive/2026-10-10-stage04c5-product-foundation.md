# Stage 04C.5 — Product Fixture, History Control & UI Foundation

## Checkpoint A — Dev Access Recovery

Verified main/origin at `40b1012c61a5ced89f766ad929207d499ce0faef`. Tailnet Serve currently has only its unrelated 8317 TCP forward; port 443 has no configured handler. `http://127.0.0.1:18080/` is a generic temporary-unavailable page, not 1Panel. The 1Panel core/agent services report running, but their actual panel listener was not discoverable without elevated access. Do not restore 443 to 18080.

Tailscale Serve configuration writes are denied for this account (`Access denied: serve config denied`). Project HTTPS 8443 needs an authorized operator. Keep current 443 untouched. After 1Panel listener verification, the separate project command is `sudo tailscale serve --https=8443 --bg --yes 58366`.

Implemented A code: optional exact-interface Admin alias on 19357, same Vite build/API/DB, `/` redirects to `/admin`, RFC1918 assignment + synthetic DB guards, exact dev Auth origin, HENAU disabled, dev-only non-Secure cookies. `dev:doctor` distinguishes host 443, project 8443, preview and alias. Verified local host IP belongs to `ens1f3`; port 19357 was free before launch. Alias login/Admin rendered locally with `school.admin@example.test`, zero page errors. `npm run dev:accounts -- --verify` passes for all four accounts. Doctor has two expected warnings: 1Panel route missing and project 8443 not configured.

## Checkpoint B — Scope

Expand only deterministic development fixtures; preserve existing domain rules and production behavior. Add evening availability in the synthetic fixture, semantic typography tokens and focused History/detail hierarchy/touch improvements, then implement owner-scoped MealLog correction/deletion with snapshot and historical price correctness.

Implemented on the B branch: the preview catalog is insert-only and now adds 13 Stalls, 42 Dishes and 63 Offerings (preview-catalog totals: 33/92/135; combined Stage03+preview test database: 40/104/148). Eighteen added Offerings use 17:00–23:00 school-local schedules. MealLog now has a revision and owner-scoped time correction, manual-only active same-school Offering correction, and owner deletion. Correction refreshes localDate and historical price; deletion atomically removes its meal event snapshot and creation receipt while leaving Acceptance/Favorite/Rating untouched. The History screen has compact actions and destructive confirmation; semantic type tokens and historical detail hierarchy were adjusted.

Acceptance: 22:59 available and 23:00 closed in school timezone; manual MealLog may correct time/Offering coherently; acceptance-linked MealLog may correct time/delete only; delete preserves Acceptance/Favorite/Rating; Insights and aggregates reflect current rows; no client-selected ownership; archived snapshots remain readable.

## Validation

Checkpoint A: `npm run check` (13 script tests, typecheck, API/OpenAPI check), `npm test` (101), account verify, preview smoke, doctor, local Chromium login, and `git diff --check` passed. Alias is host-local verified only. Host Tailscale still exposes only its existing 8317 route; 1Panel target is unknown (`127.0.0.1:18080` returns a generic unavailable page), so neither 443 nor project 8443 was changed.

B validation after the final changes: `npm run check`, `npm test` (24 files/105 tests), `npm run build` through the canonical launcher, `npm run test:e2e` (71 passed, WebKit skipped because its browser is absent), preview smoke, account verification, doctor, and `git diff --check` passed. The launcher now builds Web with `NODE_ENV=production` while keeping API development settings; this restores Service Worker registration and eliminated the repeatable E2E hangs. Actual localhost credential login reached History without browser errors. Host-local direct runtime checks at Tailscale and LAN addresses and Admin alias all returned the same API revision/database target. 390px History and historical-detail screenshots were inspected. The fixture adds two ratings and two personal MealLogs; API integration tests cover acceptance-linked edit/delete semantics. The synthetic database catalog still has no persistent media association; Web image/fallback behavior is covered by mocked E2E fixtures.

The current Tailscale JSON confirms the existing HTTPS 443 route points to `http://127.0.0.1:18080`; that endpoint returned a generic “Access Temporarily Unavailable” page, so the 1Panel application itself was not verified. Project Tailnet HTTPS 8443 remains unconfigured. No second-client reachability test was available. This checkpoint is merged to GitLab main; those host routing items remain explicit operational follow-up.

## Deferred

Restoring 1Panel Tailnet 443 and configuring project Tailnet 8443 require an authorized host operator and a verified real panel listener. Remote-client reachability and firewall/NAT state remain unknown without a second client and host privileges.
