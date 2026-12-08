# Stage 04A identity

## Stage 04C.2: Personal Dining Loop

- [x] Verify actual main (`b443b12`) and create `feat/stage-04-personal-loop`.
- [x] Expand synthetic development fixture and deterministic availability boundary coverage.
- [x] Add Offering-only Favorite schema, additive migration, bounded API and explicit idempotent import.
- [x] Complete local/account Favorite UI, inactive target display and favorites decision scope.
- [x] Verify personal-loop E2E, IME, WebKit and representative screenshots.
- [x] Run all gates, review connected code, update preview fixture and verify actual preview.
- [x] Fast-forward merge and push canonical GitLab main.

Real mobile follow-up uses HTTPS or a localhost tunnel: iPhone Safari and Android Chrome safe areas, keyboard resize/focus scrolling, password-manager/autofill behavior, real Chinese IME, bottom navigation, PWA install and offline launch. VoiceOver/TalkBack remain manual checks. Playwright WebKit is browser-engine coverage, not a real iPhone Safari result.

The development fixture contains 2 schools, 4 campuses/canteens/floors, 7 stalls, 12 dishes, 13 Offerings, 32 schedules, 2 exceptions, 13 price facts and 1 archived meal snapshot. These are synthetic fixture counts, not real campus data. Preview uses `eat_personal_preview_20261009` on the existing PostgreSQL service; the former preview database is retained.

Verified: full checks/typecheck/build, 73 unit/integration tests, and 45 browser E2E tests including an actual Playwright WebKit Select/search/favorite/decision/meal/history/auth-form smoke. WebKit uses user-space libraries and `WEBKIT_EXECUTABLE_PATH` on this Linux host; absent browser dependencies produce an explicit skip on other hosts. API tests use real Better Auth email sessions; browser authenticated Favorite tests mock account endpoints, not HENAU identity. Actual mobile light Explore/result/history/empty and desktop dark Explore screenshots were visually reviewed. Clean Chromium at the real remote URL showed no application console errors or failed responses, and local favorites survived reload after the write completed.

Review fixed missing transactional Favorite events, actual draw-scope mismatch, account school mismatch, inactive server-state handling, cross-school local keys, false other-campus unavailable labels and empty-state recovery. IndexedDB v2 favorites migrate atomically to school-namespaced v3 keys without losing snapshots. No dependency or lockfile change was required.

## Accepted implementation

Better Auth `1.7.7` + Drizzle/PostgreSQL, generic SMTP through Nodemailer, Mailpit for development. Application `users` remains the school-bound profile; Better Auth owns credentials, identity and sessions.

## Progress

- [x] Verify maintained OSS fit, licenses, current stack peers and OIDC extension.
- [x] Confirm canonical PostgreSQL and free loopback Mailpit ports; add Mailpit without restarting database.
- [x] Add Better Auth identity/account/session tables; link verified account to trusted single-school application profile.
- [x] Exercise verification, verified/unverified sign-in, wrong password, logout, reset, session revocation, cookie flags, trusted origin, forged school/default campus, and disabled auth.
- [x] Add Mailpit-backed SMTP path and explicit atomic/idempotent local meal import; add account, signup, signin, forgot-password, reset-password, profile and import UI.
- [x] Review diff, commit atomically, and push feature branch after all gates pass.

## Verified in this worktree

- `npm run db:migrate` applied additive auth and local-import migrations to the existing canonical Stage 03 development database; database container and volume were not replaced.
- Mailpit delivered verification and reset messages; integration tests followed the reset link and verified its `/reset-password?token=...` destination without logging the token.
- `npm test`: 32 passed. Latest `npm run check`, `npm test`, and `npm run build` passed; `npm run test:e2e` passed 5 tests including anonymous/offline flows, account/reset UI, and mocked authenticated cloud-history read/import. Auth API integration also verifies same-school rating succeeds and cross-school rating is rejected.
- Local-history import validates exact fields, source school, and catalog identity relationships; batch is atomic, stable source IDs make retries duplicate-safe, and cloud history returns `anonymous-import` snapshots.

## Remaining

- Browser E2E mocks authenticated session/history endpoints; the real Better Auth and Mailpit registration/verification/recovery lifecycle is covered by API integration tests.
- Production SMTP delivery/deployment is unverified and remains deployment-only work. Public email auth is disabled when mail/secret/school configuration is absent.
- Anonymous import currently covers meal history and account default campus; daily exclusions remain device-local, and no favorites store exists in this slice.

## Stage 04 continuation: HENAU and catalog administration

### HENAU Native Style protocol and adapter

**Confirmed from official material supplied by the user:** Native Style `henauapi_login` authorization GET `https://oauth.henau.edu.cn/oauth2_qr_connect/login` uses `client_id`, `redirect_uri`, `response_type=code`, `scope=henauapi_login`, and state; callback returns code/state; code is single-use and expires in five minutes. Token exchange POSTs form data (`client_id`, `client_secret`, `code`, `grant_type=authorization_code`) to `/oauth2_server/open_access_token`; response includes `access_token`, `expires_in=7200`, `henau_openid`, and scope. Userinfo is POST `/oauth2_server/open_userinfo` with Bearer token and may return `henau_openid`, `user_name`, `user_number`, `user_section`, `user_status`, plus compatibility aliases `id`/`name`. Callback host requires prior approval. Optional profile fields require additional approval.

Better Auth 1.7.7's default token exchange adds an undocumented `redirect_uri`; the adapter uses a minimum custom form POST with exactly `client_id`, `client_secret`, `code`, and `grant_type`, validating access token, expiry and token `henau_openid`. Default userinfo GET also differs, so adapter uses a narrow server-only POST/Bearer fetcher and requires token subject to equal userinfo subject. Provider ID is `henau`; account subject is strictly `henau_openid` (documented unique user × application mapping), never an invented OIDC `sub`, student number, name, or email. No ID Token is documented in this Native Style flow. PKCE is undocumented and disabled; Better Auth owns signed/DB-backed state bound to the browser transaction, expires it, and consumes it on callback. Access/refresh/ID tokens are removed before account persistence after userinfo. Missing credentials disable the provider; mock contract is tested, while real-provider E2E remains pending credentials and approved HTTPS callback host.

Better Auth requires email for OAuth account creation but HENAU's documented profile contains none. The provider maps the immutable subject to a deterministic opaque `@identity.invalid` local identifier, leaves `emailVerified=false`, and profile UI never presents it as contact email. Application access allows a valid session backed by linked `henau` identity; unverified email/password-only sessions remain blocked. School is assigned from trusted `SCHOOL_ID`; `/api/v1/me` reports `schoolIdentityProvider="henau"` separately. HENAU identity grants no role. Anonymous basic use remains available. WeChat Web `base/userinfo`, MP login, CAS/SAML, Directory, academic/data, and Notification integrations remain separate/out of scope.

### Admin/catalog implementation

Focused OSS review recommends thin custom Admin UI. React Admin 5.15.4 and Refine 5.0.12 are MIT and maintained, but their current router adapters target React Router 6/7 while this app uses React Router 8.4; both add substantial UI dependencies, and client permission providers do not replace server-side grant checks. Sources: https://marmelab.com/react-admin/Documentation.html and https://refine.dev/docs/.

First admin slice must enforce Application Principal + code-owned permission + persisted scoped grant + actual catalog ancestry on every API request. Never derive grants from provider profile. Admin catalog writes must update `schools.catalog_revision` in the same transaction. Catalog roots are archived, not physically deleted. Price/Schedule/Media and grant-management UI remain later increments.

### Verified continuation state

- [x] Added code-owned `catalog.read` / `catalog.edit`, `catalog_manager`, and revocable school/campus/canteen/stall grants with same-school composite FKs.
- [x] Added operator-only `npm run admin:grant -- <verified-email> [scope] [resource-id]`; public signup and API cannot self-assign a grant.
- [x] Added scoped Admin catalog list/search/filter/create/edit/enable/disable/archive/order for Campus, Canteen, Floor, Stall, Dish, Offering. Writes require `If-Match`, lock the permission grant and parent ancestry, and increment row + school revisions transactionally. No referenced-row physical deletion.
- [x] Added a thin Admin Web page and browser E2E for create/edit/disable/archive and 403 UX.
- [x] Added strict `henau_openid` extraction tests and a unique `(provider_id, account_id)` DB constraint; verified no duplicate provider/account groups before additive migration.
- [x] Replaced the temporary 500-row Admin result cap with scoped keyset pagination for all six catalog resources. Pages are bounded to 100, cursors bind resource, user, school catalog revision, query, filters, and ordering; Admin UI and parent selectors load more pages.
- [x] Generated OpenAPI 3.1 from Fastify TypeBox route schemas. Checked operation IDs/tags, cookie security, ETag/If-Match, pagination, and RFC 9457 error responses; production docs are opt-in.
- [x] Added a regression proving an edited Offering is visible in public catalog and made E2E ports dynamic so the runner leaves existing services untouched.

Still pending: live HENAU OAuth E2E and approved HTTPS callback host. Better Auth integration and mock tests cover form token exchange, userinfo POST, state correlation/one-time replay rejection and subject mapping; they do not prove real provider behavior. Native Style docs do not establish OIDC discovery, ID Token, `sub`, PKCE, refresh, logout, or revocation; keep these Unknown. Admin now includes append-only PriceHistory, effective-dated weekly schedule changes, and date exceptions; media and grant-management UI remain future implementation.

### Implemented Admin continuation

Stage 02B temporal rules are enforced by `GET/POST /api/v1/admin/offerings/{id}/prices`, `GET/PUT /api/v1/admin/offerings/{id}/schedules`, and `GET/POST /api/v1/admin/offerings/{id}/exceptions`. Price writes lock the Offering, close a prior open interval atomically, reject overlap, and preserve historical MealLog snapshots. Schedule changes retain past rows and replace future rows from a school-local effective date; exceptions are evaluated after recurring schedules by the shared availability implementation. These routes use bounded cursors, TypeBox/OpenAPI schemas, scoped grants, `If-Match`, and revision updates. The thin Admin UI exposes these operations. Media upload and grant-management UI remain future work.

### Current continuation verification

- [x] Fixed the LAN HTTP preview crash: anonymous local IDs now use `crypto.getRandomValues()` to construct UUID v4 when `crypto.randomUUID()` is unavailable. No security/session token path uses this browser helper.
- [x] Verified the actual preview `http://<private-address>:58366/` in headless Chromium: root UI rendered, bootstrap returned 200, navigation rendered, `isSecureContext` was false, and there were no uncaught page errors. Use an SSH localhost tunnel for auth/PWA testing: `ssh -L 4173:127.0.0.1:58366 <development-host>` then open `http://localhost:4173`.
- [x] Implemented the documented HENAU Native Style mock-contract adapter and configured login UI. Real HENAU OAuth remains unverified until credentials and an approved HTTPS callback host are available.
- [x] Added Admin price, schedule, and exception APIs/UI with revision and scope checks; refreshed OpenAPI from route schemas.
- [x] `npm run api:spec`, `npm run check`, `npm test` (48 tests/9 files), `npm run build`, and `npm run test:e2e` (11 browser tests) passed; `git diff --check` passed.

The Stage 03 PostgreSQL on port 15432 and Mailpit remain the canonical development services. Production SMTP/HENAU credentials and live provider flows remain unverified.

Development data and PostgreSQL volume must remain intact. Never log or bypass verification/reset tokens.

### Product UI and runtime hardening

- Runtime diagnosis: `/api/v1/auth/providers` returned 404 from both API port 3001 and Web proxy 58366 because the resident API process predated the route, while current source/dist contained it. Replaced only the verified project API/Web processes with the managed `npm run preview` launcher: build current checkout, launch both servers, verify provider/bootstrap/shell contracts, and stop only owned child groups. Occupied ports fail closed; `npm run preview:smoke` verifies a running preview.
- Anonymous AccountPage previously fetched `/me` directly. Both startup and Account now probe configured providers/session before requesting protected profile; HENAU sessions do not depend on email verification in the client. `/me` remains protected and returns 401 without a principal.
- South campus originally had four enabled, priced Offerings, with Sunday/Monday 11:00–14:00 schedules. Friday evening zero availability was correct. Deterministic fixture now includes one south-campus all-day/all-week Offering while retaining closed cases and Monday-noon test counts. Actual preview uses the newly created `eat_ui_preview_20261009` database on the canonical PostgreSQL service; the original development database and volume were not modified.
- Compact AppShell, restrained typography, one Lucide icon family, semantic light/dark colors, and content-based 960px navigation adaptation are implemented. Decide prioritizes controls/CTA; Explore groups compact filters; History separates resolved empty state from loading and explains device-only storage. Native dialog restores keyboard focus after dismissal. Cloud-history failure keeps local records without claiming sync success.
- Screenshots are generated by `npm run test:e2e` in ignored `test-results/`, including 360/430/768/1280px light/dark Decide/Explore/History, normal history records, loading/empty, and offline catalog. No screenshot baseline service or binary artifacts are committed.
- Dependency audit: `npm audit` and `npm audit --omit=dev` report four moderate findings in the drizzle-kit/esbuild-kit/old-esbuild tool chain. `drizzle-kit` is a DB development tool and Better Auth optional peer, so omit-dev still reports it; no application request path imports its dev server. Offered force fix downgrades drizzle-kit to 0.18.1 and is incompatible. Retain as isolated maintenance debt; no force audit fix.

UI checkpoint verification on 2026-10-09: `npm ci`, `npm run check` (including preview contract smoke and OpenAPI drift), explicit `npm run typecheck`, `npm test` (52 tests/10 files), `npm run build`, `npm run test:e2e` (23 tests), and `git diff --check` passed. Token text contrast checks meet 4.5:1 and control boundaries 3:1 in both themes; navigation touch targets and 24px icons, real Tab/Enter/Escape focus behavior, reduced motion, and no horizontal overflow passed. Screenshot review covered mobile Decide, dark Explore, wide History, normal records, closed-time recovery, loading and offline catalog. A mocked empty-state screenshot test blocks SW specifically to control interception; actual offline/SW tests still run with real registration/cache.

Actual `http://<private-address>:58366/` clean Chromium smoke passed at 360px light, 430px dark and 1280px light: provider/bootstrap/shell 200, no unexpected Console/page errors, no anonymous `/me`, navigation and representative catalog rendered. It remains an insecure HTTP context; use HTTPS or localhost tunnel for auth/PWA. Clean Chromium did not show TronWeb/Bybit injected logs. Review found and fixed dark Admin foreground contrast, incorrect cloud-sync success on history failure, and dialog trigger-focus restoration; no remaining blocker was found in the increment. Real Safari, assistive-technology testing and production auth/email remain unverified; this is not full WCAG certification.

### Personal decision experience

- Adopted focused Radix Select/Dialog/Toast primitives and React Hook Form while retaining native inputs and semantic tokens.
- Split account landing, email login, signup, recovery and reset into single-task routes with safe internal return paths.
- Replaced transient cache wording with silent refresh, update Toasts and a persistent actionable offline-menu banner.
- Added individually reversible device-local Dish/Stall exclusions with School-local date expiry and storage-failure handling. Favorite remains deferred pending its open Dish target decision and a real storage/API boundary.
- Browser coverage includes focused auth routes, password-manager attributes, field validation, reset token removal, Select keyboard/focus behavior, Toast lifetime, offline feedback and exclusion persistence/failure.

## Stage 04C.2.5: Decision Experience & Fixture Hardening

- [x] Verify local `main` at `e2616e8`, canonical `origin/main` at `49ba477` (ancestor), and clean worktree before branching. The prior Stage 04C.2 commits were local but not yet pushed to canonical `main`; this checkpoint carries them forward on `feat/stage-04-decision-experience`.
- [x] Review pinned Taro behavior and historical reel; no code/assets copied. `Taro_HungryTurntable` has no root license, so source remains research-only. PeterPlate was not relevant to this interaction.
- [x] Expand deterministic synthetic preview catalog, keeping Stage 03 fixture small for its existing integration baseline.
- [x] Add visual-only reel, single domain draw, cancellation guard and reduced-motion behavior.
- [x] Verify mobile/desktop Explore and draw animation in Playwright screenshots and inspect rendered images.
- [x] Run required gates, review code and rendered screenshots, verify preview smoke, fast-forward merge locally, and push canonical `main`.

The Web currently resolves an anonymous draw once with the shared `@eat/decision-engine`; the authenticated server draw API is not used by this Web flow. This increment keeps that established boundary. It does not issue API draws for visual items: one local domain result is selected first, eligible loaded candidates supply visual decoys, and the reel ends on that fixed Offering. The visual reel creates no acceptance, MealLog or event. Result controls remain unavailable until settle; closing, route change and unmount clear timers. Reduced-motion users receive the resolved result immediately.

The additive `fixtures/preview-catalog.json` contributes 20 stalls, 50 dishes, 72 Offerings, 468 schedules, 2 date exceptions, 84 price facts and 2 sample Favorite rows. Across the separate Stage 03 baseline and preview catalog there are 85 Offering rows, 22 shared dishes in multiple stalls, 19 shared dishes with different fixture prices, one disabled and one archived Offering, and the existing archived MealLog snapshot. All are synthetic. Daily exclusions are user-local IndexedDB state rather than database seed rows; Playwright exercises exclusions through the product flow. The isolated runner checks 85 seeded Offering rows and idempotent reseeding.

The managed preview uses project-local database `eat_personal_preview_20261009`; its pre-seed count was verified as 13 Offerings before applying the additive fixture, and the resulting database contains 77 active Offerings for the configured school. The actual LAN preview `http://<private-address>:58366/` and `/api/v1/auth/providers` returned 200. Clean Chromium saw 35 items after opening all menus at the selected campus, no Console/page errors, and no anonymous `/api/v1/me` request. At the observed school-local breakfast time there was one eligible item, so the app settled directly; deterministic lunch-time Playwright runs covered the multi-item reel.

Validation on 2026-10-10: `npm run check`, `npm run typecheck`, `npm test` (78), `npm run build`, `npm run test:e2e` (48 passed, 1 WebKit smoke skipped), and `git diff --check` passed. `npm run preview:smoke -- http://<private-address>:58366` passed. Clean Chromium on that preview passed at 360px light, 430px dark and 1280px light: zero Console/page errors, no anonymous `/api/v1/me` request, and no horizontal overflow. Reviewed actual preview desktop/mobile Explore plus Playwright mobile Favorite, reel start/rolling/settling/final screenshots. WebKit was unavailable because the installed GTK MiniBrowser lacks `libgstcodecparsers-1.0.so.0`. CSS/timer reel uses 8 small items, 755ms initial timing and 615ms reroll timing; no frame-rate benchmark was run. The fast-forwarded checkpoint was pushed to canonical GitLab `origin/main`. Remaining hands-on checks are real iPhone Safari/Android Chrome and screen-reader testing. The next product increment should add History manual meal entry and expose existing Offering-level rating actions; current Rating is user × Offering, not tied to an individual MealLog.

## Stage 04C.2.6 — Appearance System

- [x] Verify actual branch/worktree and keep appearance work isolated on `feat/stage-04-appearance-meal`.
- [x] Add independent local `system/light/dark` appearance and six curated accent presets, synchronous prepaint and system-change handling.
- [x] Preserve one semantic CSS token contract, stable status colors, and anonymous Account appearance settings.
- [x] Review Material Color Utilities as a palette-generation option; keep fixed CSS palettes and add no dependency.
- [x] Add preference, keyboard, contrast-role and Playwright screenshot coverage; review representative light/dark/accent screenshots.
- [ ] Run final gates and code review, commit, then fast-forward merge and push `main`.

Preferences are local presentation state, not account data. The Web follows OS light/dark preference only; it does not read Android wallpaper colors. Manual device and screen-reader checks remain follow-up.

Validation: `npm run check`, explicit `npm run typecheck`, `npm test` (80), `npm run build`, and `git diff --check` passed. Final Playwright run passed 52 tests; WebKit smoke skipped because the configured Linux WebKit executable is unavailable. One preceding full run had a transient campus Select keyboard-selection failure; immediate full rerun passed. Reviewed actual Account picker, mobile Decide in jade light/dark, ocean light and iris dark, iris-dark Explore, rose-light Explore, jade-light result sheet, and jade-light/graphite-dark desktop Decide screenshots. Six accent × light/dark semantic contrast checks passed; no physical device or assistive technology run.

## Stage 04C.3 — Manual meal + rating

Implementation follows the existing manual MealLog and Offering Rating contracts. Anonymous manual entries are school-scoped IndexedDB records; authenticated manual entries use the existing idempotent MealLog command, with a local pending copy retained for retry. Account import explicitly sends accepted records through the existing batch import and manual records through the manual command, keyed by their stable local IDs. Cloud History retains entries with no Offering and displays saved snapshots rather than resolving old records through the live catalog.

Manual time entry resolves a wall time in the school IANA time zone returned by bootstrap (default `Asia/Shanghai`); nonexistent wall times and future instants are rejected, while repeated DST wall times require an offset choice. Rating remains optional and unique per user × Offering, independent of MealLog; existing ETag update/revoke semantics remain in use. No MealLog edit/delete, schema migration, student time-zone setting, or rating-to-meal relation is added.

Validation: `npm ci`, `npm run check`, `npm test` (83), `npm run build`, `npm run test:e2e` (55 passed, 1 WebKit smoke skipped because its executable is unavailable), and `git diff --check` passed. Browser coverage includes anonymous local manual entry, explicit authenticated import with stable idempotency key, and authenticated optional rating create/update/revoke. Reviewed actual mobile screenshots of the selected manual meal, History, and rating prompt; first review exposed and led to fixes for rating-star layout and Toast overlap. Focused production dependency audit reported no vulnerabilities. Real iPhone/Android, screen-reader, and WebKit execution remain manual/environment follow-ups.

## Stage 04C.3.1 — Offering detail and personal summaries

- [x] Verify real main (`704214c`) and create short-lived branch `feat/stage-04-detail-media`.
- [x] Add Offering detail with active public Rating aggregates and trailing 30-day authoritative MealLog count; keep personal counts and rating private/authenticated.
- [x] Link Explore, Decision and History snapshots without changing draw, acceptance or MealLog semantics.
- [x] Keep Media work separate; the detail checkpoint did not implement Media.
- [x] Generate OpenAPI; cover aggregate privacy, school boundaries, historical snapshot fallback and anonymous local meal behavior.
- [x] Review the actual mobile populated-catalog/no-photo detail screenshot. No photo-bearing screenshot exists because this branch has no Media/upload path. Desktop detail screenshot and screen-reader manual review remain pending.
- [x] Focused OSS review: native single-file input + existing styling is sufficient for the current small Admin workflow; Uppy 6.2.0/core and 6.0.0/react are MIT but add about 34.8 KB gzip before plugins and a second upload engine. Sharp 0.35.5 is Apache-2.0 and appropriate when server byte ingestion/normalization is implemented; that dependency was added in 04C.3.2, not this checkpoint.

Validation: `npm run typecheck`, `npm run check`, `npm test` (84 passed), `npm run build`, `npm run test:e2e` (56 passed, 1 WebKit smoke skipped because executable unavailable), and `git diff --check`. Playwright exercised Explore → detail → local favorite → manual MealLog → History → preserved detail snapshot. The initial History-link test clicked a non-interactive heading region; it now clicks the actual accessible link. No real mobile device or assistive technology was tested.

Confirmed before implementation: no Media tables or Admin photo workflow existed at this checkpoint. `OfferingSchema.imageUrl` was optional but the catalog SQL selected no image column. Rating is unique per user × Offering with scores 1–5 and active/revoked lifecycle; no aggregate endpoint existed. MealLog snapshots already preserved price and location; manual entries did not require a DecisionAcceptance. Appearance preferences are present in `apps/web/src/appearance.ts` and `AppearancePage.tsx`.

## Stage 04C.3.2 — Typed Media and Wayfinding foundation

- [x] Add typed `DishMedia`, `OfferingMedia`, and `StallMedia` joins with school-bound foreign keys, ordering, one cover marker per owner, and bounded alt text.
- [x] Keep image bytes behind `MediaStorage`; development uses ignored `.local/media`, while production has no provider and returns 503.
- [x] Add scoped Admin upload/list/update/remove-association flows for Dish, Stall, and Offering. Upload verifies image bytes, normalizes WebP and creates a thumbnail; removing a link preserves metadata/bytes.
- [x] Render Offering-specific photos before generic Dish photos, and keep Stall wayfinding separate.
- [x] Hold Admin grants through media mutations and advance school catalog revision in the same transaction.
- [x] Generate/check OpenAPI, apply migration on fresh E2E DB, inspect rendered detail and meal-flow screenshots, and run available gates.

Validation on 2026-10-10: `npm run check`, explicit `npm run typecheck`, `npm test` (85), `npm run build`, `npm run test:e2e` (60 passed, one WebKit smoke skipped because its executable is unavailable), and `git diff --check` passed. Two full E2E attempts exposed a Select overlay that stayed open after appearance selection; SelectField now closes on value change and the full suite passed. Inspected mobile/desktop Offering detail with test image, no-photo fallback, manual-meal picker, rating prompt, and populated History screenshots. Photo bytes were synthetic solid-color fixtures, so these checks establish layout/serving behavior, not real food-photo quality. No physical device, real Safari, screen reader, production object storage, or live upload provider was tested.

The initial Git inspection showed local `main` at `edb7b6f` and canonical `origin/main` at `704214c`; the local Offering-detail and MealLog checkpoints had not reached the canonical remote. After review, the feature branch was fast-forwarded to local `main`; commits `e8b5707` (Select close fix) and `7b7e316` (Media workflow) were pushed to canonical GitLab `origin/main`. The remote confirmed `7b7e316` as its main head. The configured fetch refspec does not track `origin/main`, so `origin/main` decoration in local `git log` may remain stale; `git ls-remote origin refs/heads/main` is the direct remote check.

## Next checkpoint: Stage 04C.4 — Personal Meal Insights design

Use authoritative MealLogs only, keep metrics private to the user, and define windows and labels before implementation. Do not count draws or acceptances; amounts derived from `priceSnapshot` must be labeled estimates, not spending. Compare ECharts and Recharts only if the design proves charts necessary; no chart dependency is needed for the design step.
