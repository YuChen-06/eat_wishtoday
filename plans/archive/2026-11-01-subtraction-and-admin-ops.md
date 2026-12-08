# Subtraction and Admin Operations

Historical implementation and release record. The December 8 MVP superseded
the all-day selection and school-only sign-in described here. See the
[current decisions](../../docs/decisions.md) and [GitHub workflow](../../docs/github-workflow.md).

## Goal

Make the product smaller and the code easier to keep correct: remove the legacy mini program, CustomPools, and Insights; consolidate API foundations; rebuild Admin as an operations tool; simplify the student UI. Media storage stays disabled this round.

## Phases

Each phase is one short-lived branch: `npm run check`, `npm test`, affected `npm run test:e2e`, review, fast-forward merge, push `origin main`.

- [x] A `chore/remove-legacy`: delete `miniprogram/`, `cloudfunctions/`, `typings/`, root legacy tsconfig, legacy checks, `.github/`, stage/migration docs, obsolete Tailnet notes; add `.githooks/pre-push`; delete remote `archive/upstream-rest-api` (tags kept).
- [x] B `refactor/remove-pools-insights`: API modules, contracts, drop migration, web pages, e2e; History tests move to `history.spec.ts`.
- [x] C `refactor/api-foundations`: `withTx`, one permission helper, single error path with Chinese `detail`, OpenAPI component refs and per-route statuses. No behavior change.
- [x] D `feat/admin-operations`: admin contracts, sort, bulk PATCH with revisions, aggregated availability, cursors for submissions and announcements; standalone routed `AdminApp` with dense native tables, selection, bulk bar, keyboard editing.
- [x] E `feat/student-subtraction`: split `App.tsx` state into domain hooks, one status slot, simpler result sheet / Explore / detail / History / Account, single appearance implementation, CSS cleanup.
- [ ] F verify and deploy: full tests, screenshots, reproduce "页面不存在 after login", `pg_dump`, Compose rebuild, production admin grant (each deploy step confirmed by the owner).
- [x] G `refactor/oauth-only`: make HENAU school OAuth the only sign-in path and delete the email/SMTP chain end to end.

### G scope

Owner decision: production identity is the school's own OAuth; email accounts, verification mail, password reset, Mailpit, and the SMTP transport are no longer part of the product.

- API: one `authConfig` that requires `BETTER_AUTH_URL`, `BETTER_AUTH_SECRET`, `SCHOOL_ID`, and `HENAU_CLIENT_ID`/`HENAU_CLIENT_SECRET`; no `emailAndPassword`/`emailVerification`; delete `infrastructure/email/smtp.ts` and `nodemailer`; provider list returns only `henau`; principal requires a linked HENAU account; drop the email-only `DEV_ADMIN_ALIAS_ORIGIN` path.
- Web: delete `AuthForms.tsx`, the login/signup/forgot/reset routes, and email-only copy; `/account` is the only sign-in surface and shows the HENAU button plus `?error=` reasons; all "登录" links point at `/account?returnTo=…`.
- Ops: delete Mailpit and all `SMTP_*`/`EMAIL_FROM`/`MAILPIT_URL` settings from Compose and env samples; add the missing HENAU credentials to `.env.deploy.example`; delete the email-based account seeder; change `admin:grant` to select an existing HENAU-linked application user by id (with a `--list` helper) instead of a verified email.
- Reference finding: `refs/repos/henau-microservice` (dev `a8ff750`) uses the legacy `appid`/`secret` + GET `access_token`/`userinfo` API. It confirms the authorize URL, `henauapi_login` scope, and `henau_openid`/`user_name`/`user_number`/`user_section` fields, but the integration contract stays the documented Native Style `open_access_token`/`open_userinfo` flow already recorded in `docs/decisions.md`. No source is copied.
- Verify: `npm run check`, `npm test`, `npm run test:e2e`, plus a manual scan for `smtp|mailpit|nodemailer|emailPassword|sign-in/email` outside archived plans.

## Decisions

- Native tables over TanStack Table: sorting, filtering, and paging stay server-side. Revisit for column pinning/resizing, virtualization, or client grouping.
- Admin follows the system color scheme; student appearance options stay as they are.

## Status

Phases A–E done (E merged to `main` as 75ae73c + 2e4d2d0). Phase F: `npm test` 144 green, `npm run test:e2e` 107 green, visual tour covers 390×844 and 1440×900 in both schemes for student and admin screens (`TOUR_DIR=… npm run test:e2e -- tests/e2e/visual-tour.spec.ts`). "登录后页面不存在" reproduced from source: Better Auth sends a failed OAuth callback to `onAPIError.errorURL`, defaulting to `${baseURL}/error`, which the SPA never routes; fixed in cd8f1e3 by landing on `/account?error=<code>` with a Chinese reason and an e2e. Deployed 2026-11-01: `pg_dump` to `<operator-backup>`, migrations 0019–0020 applied (custom-pool tables dropped, `announcements.archived_at` added), `/api/v1/runtime` buildRevision `abf185a`. Follow-up UI pass merged to `main` as `b625c65` and `fd8fbaf` (2026-11-02): the desktop Decide page centers its single action, Explore uses a two-column card grid, unknown result prices render as muted text, the Appearance and feedback headings drop redundant eyebrows and notes, and delete confirmations get explicit action spacing. Check, unit tests, and the affected e2e specs are green.

Phase G merged to `main` as 0559446 (2026-11-02): `npm run check` and `npm test` (144) green, full e2e 105 passed / 1 skipped / 0 failed, and `docs/openapi.json` regenerated with no email-password routes. Production still ran the pre-G build until 2026-11-02 15:33, when the HENAU-only build was deployed through the Cloudflare tunnel (`pg_dump` backup `<operator-backup>`; obsolete Mailpit container removed). Runtime code `649e419c140b` reports the same revision from `/api/v1/runtime` and the web `build-revision` meta tag, `/api/v1/auth/providers` returns `{"henau":true}`, `/` returns 200, and the production browser smoke passes at 360/430/1280 px. Follow-up cleanups removed the always-null public profile `email` field and its masking helper, and made the Docker build pass `BUILD_REVISION` to Vite. Sign-in start generates `redirect_uri=https://eat.ychub.xyz/api/auth/callback/henau`, but the school test application `(historical test application)` rejects it with `redirect_uri 参数错误`; its whitelist currently covers only `localhost`, `127.0.0.1`, and `a private preview address`. Public HENAU login therefore stays blocked until the school adds the production callback. Remaining: that whitelist change, a real HENAU login, and the production admin grant (`npm run admin:grant -- --list`, then `npm run admin:grant -- <user-id> school`).

Redundancy cleanup (2026-11-02): removed the unused FreeLLMAPI local gateway, deleted `cancelLocalAcceptance`, dropped the `money` alias and the `ProductScreens`↔`ManualMealDialog` import cycle, removed unused CSS selectors and the `--radius-xs` token, removed the unused `@radix-ui/react-popover` dependency, un-exported internal-only helpers, and moved the duplicated meal-time formatter into `school-time.ts`. `npm run check`, `npm test` (144), and 44 affected e2e tests are green.

Production data audit (2026-11-02, read-only unless noted): `auth_user`, `auth_account`, `auth_session`, `meal_logs`, `favorites`, `ratings`, `submissions`, `announcements`, and `admin_grants` are all empty; the only two `users` rows are the fixture seed users `…1000`/`…1001` with no auth link. No orphaned or duplicate auth accounts exist. Deleted the two expired `auth_verification` rows left from the email era. Index coverage on the auth tables, meal logs, favorites, ratings, submissions, and decision tables matches their access paths; tables are too small for scan statistics to be meaningful. The 24-hour nginx log shows no 4xx/5xx responses and no `/api/auth/sign-in` or `/api/auth/callback` requests; the API logger is set to `warn`, so it emits no request log. Real DB tuning needs live usage after the school whitelist change. Local preview bound to all interfaces answers 200 on the LAN and Tailscale addresses and reports `{"henau":true}`, but sign-in started from a non-localhost origin still returns `redirect_uri=http://localhost:58366/...`, so another device cannot complete the school callback.

## 2026-11-21 — All-day choice follow-up

Owner requested removal of supply-hour selection gates and a pushed runtime update. Scope: shared candidate filtering, API acceptance, truthful student copy, unit/API/mobile regression coverage, and current policy docs. Preserve schedules as information and keep catalog activity, school/campus/favorite scope, daily exclusions, and weights intact. Verification: `npm run check` passed; `npm test` passed 145 tests; the vertical-slice, personal-loop, recovery, and history E2E specs passed 40 tests. Current Chromium 156 stalled animation frames even on an isolated single-button page; a temporary external Playwright config selected ANGLE/SwiftShader and restored real pointer/keyboard checks without bypassing actionability. Supply facts, disabled catalog rejection, scope isolation, and exclusions were reviewed through their callers; no blocking findings. Delivery uses the committed revision as `BUILD_REVISION` for the existing Docker Web/API pair, with database backup and runtime/browser smoke checks.
