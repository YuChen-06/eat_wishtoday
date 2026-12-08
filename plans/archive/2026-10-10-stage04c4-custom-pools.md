# Stage 04C.4 — Custom Pools

## Checkpoint A — Development auth and manual QA

- [x] Add guarded, idempotent development accounts through Better Auth signup/verification and password-change flows.
- [x] Keep generated credentials in mode-0600 `.local/dev-accounts.json`; report exact values only from that file.
- [x] Run preview on localhost-tunnel trusted origin without changing production cookie, CSRF, or Origin policy.
- [x] Exercise account, personal-data isolation, scoped Admin, signup verification, and password recovery in clean Chromium/Mailpit.
- [x] Run automated gates and review the checkpoint diff.
- [x] Commit and ff-only merge/push A before creating B's branch.

### Checkpoint A manual evidence

- Canonical launcher restarted only this checkout's owned preview. Authenticated development origin is `http://localhost:58366`; Origin/CSRF checks remain enabled and production Secure-cookie logic is unchanged. Mailpit is loopback-only on port 8025.
- Four verified credential accounts exist in synthetic `stage03-a`. `editor.north` has only stall grant `00000000-0000-4000-8000-000000000300`; `school.admin` has school-wide `catalog_manager`. No HENAU identity was created.
- Clean Chromium: student login, Favorite, 4-star Rating, Offering MealLog, History, and populated Insights passed. A second student saw zero meals/favorites and could not read the first student's rating. A write against a real `stage03-b` Offering returned 404.
- Scoped editor saw only its granted stall; school Admin opened Offering price/schedule, media, Data Quality, and Audit screens. Data Quality returned fixture findings; Audit was empty because no Admin mutation was made during the smoke.
- Browser signup, Mailpit verification, password-reset email, reset, and login with the new password passed. No page or HTTP errors occurred in that auth flow.
- The user's client-side SSH tunnel was not exercised from this server session. SSH listens on port 22 and Tailnet address is `<private-address>`; an exact client command is recorded in the final report.
- Follow-up verification found the checked-in development template trusted `127.0.0.1:5173`, while the tunnel browser uses `localhost:58366`; this caused Better Auth `403 Invalid origin`. The local ignored `.env` and `.env.example` now include the exact preview origin. Production auth config rejects non-HTTPS and loopback trusted origins; Origin/CSRF checks remain enabled.
- Automated gates passed: `npm run check` (including production/opt-in/unknown-database guard tests and OpenAPI drift), `npm run typecheck`, `npm test` (92 tests), `npm run build`, `npm run test:e2e` (68 passed, 1 WebKit skipped because executable is unavailable), and `git diff --check`.
- Rendered screenshots reviewed: student account and Offering detail at 390px; Admin editor at 1280px; Admin price/schedule, media, quality, and audit panes at 1440px. Auth flow had no page/HTTP errors; catalog-to-detail smoke returned no HTTP errors.

## Checkpoint B — Custom pools and private sharing

- [x] Re-read accepted architecture/decisions and Stage 02B typed-pool contracts before schema work.
- [x] Implement owner-scoped pools, official Offering and owned custom candidates, with the existing shared weighted selector.
- [x] Add private-by-default unlisted sharing, digest-only token storage, ETag-protected rotation/revocation, and independent same-school copies.
- [x] Cover school/user ownership, candidate lifecycle, empty/archived decision behavior, sharing rotation/revocation, and DTO/log privacy.
- [x] Update generated OpenAPI and existing architecture/decisions/roadmap; review mobile Chromium flow.
- [x] Commit, ff-only merge, push, and verify the managed preview reports the merged revision.

## Evidence and open risks

- Verified A checkpoint: A merged as `2273ca69dc20e1331f60a5789213ed5b1f57c152`; the B branch was created from that main revision. A's manual account credentials remain only in ignored `.local/dev-accounts.json`.
- B uses explicit school/user-owned Offering and CustomCandidate references; this increment does not add Stall/CustomPlace pool item variants, public browsing, or community features.
- API integration now verifies share-token hashing, stale ETag rejection, token rotation/revoke, shared DTO privacy, same-school independent copy, cross-school denial, removal, archived Offering exclusion, and empty-pool conflict. Browser E2E exercises create, add, rename, draw, share, and copy.
- The additive migrations `0010_custom_pools` and `0011_drop_duplicate_pool_index` both applied incrementally to the existing local `eat_stage03_dev` database; seven existing users remained present and all three pool tables exist. Fresh integration/E2E databases also migrate from scratch.
- Validation passed: `npm run check` (typecheck and OpenAPI drift included), `npm test` (96 tests), `npm run build`, `npm run test:e2e` (69 passed, one WebKit test skipped because the browser executable is unavailable), and `git diff --check`.
- Clean Chromium screenshots reviewed at 390×844: `test-results/custom-pool-mobile.png`, `test-results/custom-pool-share-mobile.png`, and `test-results/custom-pool-public-mobile.png`. The E2E covers failed candidate submission preserving fields and reusing its idempotency key, then successful retry and link rotation.
- Real preview Chromium smoke used both manual student accounts: create mixed pool, draw, anonymous read-only share, second-user copy, and verify original pool stayed unchanged. No page errors. Reviewed `/tmp/manual-pool-owner.png`, `/tmp/manual-pool-shared-anon.png`, and `/tmp/manual-pool-copy.png` at 390×844.
- Review caught the owner pool page ignoring API cursors after its first 100 pools. It now loads all cursor pages; unit regression covers a second page.
- Removed an existing duplicate History warning/Toast on cloud-history failure; the durable page status remains visible and its E2E now asserts that message.
- Validation after follow-up fixes: `npm run check`, `npm run typecheck`, `npm test` (97 passed), `npm run build`, `npm run test:e2e` (69 passed, one WebKit skip because its executable is unavailable), and `git diff --check`.
- Open operational limit: shared-token GET/draw routes have no route-specific rate limit. Token entropy prevents practical guessing, and each pool is capped at 100 items, but a link holder can repeat requests; deployment-edge throttling is not verified here.
- Final preview identity and GitLab revision are recorded in the checkpoint closeout.
