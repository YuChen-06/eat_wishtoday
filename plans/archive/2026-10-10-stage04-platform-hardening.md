# Stage 04 — Platform Hardening & Admin Readiness

## Goal and boundaries

Audit the running Web/API/PostgreSQL/Admin/preview and dependency paths. Fix only demonstrated correctness and runtime-maintenance problems. Keep PostgreSQL, Fastify, TypeBox, React/Vite, RBAC, PWA privacy boundaries, and accepted product semantics unchanged. Do not start CustomPool, sharing, reviews, rankings, or analytics infrastructure in this checkpoint.

## Verified starting state

- Local `main` and a fresh `git ls-remote origin refs/heads/main` both resolved to `c6408638acedfe392cfa36cc7859cb8368ac99ca`; working tree was clean. `origin` is the configured GitLab repository.
- Preview Web/API were this checkout's `scripts/preview.mjs`, `apps/api/dist/server.js`, and Vite preview. Web was bound to `127.0.0.1:58366`, so Tailnet address `<private-address>:58366` refused connections. Another checkout owns port 4173; it was left untouched.
- API process used the synthetic PostgreSQL database `eat_personal_preview_20261009` on local port 15432. It had six applied migrations while this checkout had migrations 0000–0008. Bootstrap reported three campuses and catalog revision 1. Before migration, the local preview smoke passed and did not reproduce the reported Offering-detail 404; the historical failing ID was not available, so its original cause is not independently re-proven here.
- PostgreSQL 18.6 and Mailpit Compose services were already healthy. No duplicate service was started and no volume was rebuilt.

## Findings and changes

- Preview startup built code but neither migrated the selected DB nor identified running build versions. Added incremental migration execution, a non-sensitive API runtime endpoint and matching Web meta revision, expected-revision checks in smoke, and a per-checkout PID owner marker. A prior process is stopped only after PID, command, and working-directory checks match this checkout; unknown port owners still cause refusal. The legacy unmarked preview was stopped once after direct `/proc` identity verification, then the canonical launcher was started with `PREVIEW_HOST=0.0.0.0` and the same synthetic database.
- Existing preview binding to loopback was the exact reason the requested Tailnet URL could not connect. After restart it served the same checkout on `0.0.0.0:58366`; runtime identity reported `c6408638aced-dirty`, API start time, and smoke confirmed Web/API identity equality.
- Existing preview DB was incrementally upgraded from six to nine migration records. It now reports 81 active Offerings, three campuses, and catalog revision 1. The public list/detail smoke verifies a listed Offering detail response, but the full browser route did not produce an unexpected 404.
- The live-browser smoke queried the old Explore checkbox although the current page uses `aria-pressed` filter buttons. Updated it to assert keyboard/button semantics and selected state.
- Production Web entry was 514.11 kB (gzip 164.01 kB) and crossed Vite's warning threshold. Account/Auth, Admin, Offering Detail, and Insights now load as route chunks; the final entry is 393.11 kB (gzip 124.91 kB). The separate shared JSX runtime chunk is 45.93 kB (gzip 16.43 kB), so route chunks are fetched only when visited.
- Installed `vite-plugin-pwa@2.0.0` defaulted InjectManifest to ES output, which emitted a deprecated `inlineDynamicImports` warning under installed Vite/Rolldown. Its typed `injectManifest.rollupFormat: 'iife'` option removes the warning; PWA still precaches the generated asset set. Offline E2E passed.
- Vitest initially warned that the root TypeScript ESM config was loaded as CommonJS. Renamed `vitest.config.ts` to `vitest.config.mts`; the repeat `npm test` had no config warning.
- Fastify had logging disabled. Enabled warning-level logs with a request serializer that omits query strings and headers; internal 5xx logs contain only the error code/name and use Fastify request correlation. RFC 9457 responses already include `requestId`.
- Added a bounded one-time stale dynamic-chunk reload guard (no reload loop) and documented that repeat failure remains visible to the user.
- API route schemas remain the `/api/v1` contract source. `npm run api:spec` regenerated OpenAPI for the new public runtime route; generated drift checks pass. Better Auth `/api/auth/*` remains intentionally outside `/api/v1`.
- Generated inventory contains 30 documented `/api/v1` paths and 40 operations. Reviewed all Web `/api/v1` call sites against generated route templates; no absent API call was found. Removed one stale `/api/v1/campuses` Service Worker cache allowlist entry; campus data is served through bootstrap. Better Auth `/api/auth/get-session` is intentionally a provider route, not a `/api/v1` call.
- Code-level OWASP review found no confirmed object-level, school-boundary, role/grant, or property-write bypass in reviewed Favorite, Rating, MealLog, Insights, Media, and Admin paths. Existing integration tests cover cross-school and no-grant cases. Public DTOs remain schema-shaped and private Rating comments are not in public aggregates.
- Schema review found school-scoped composite FKs, Favorite/Rating uniqueness, MealLog idempotency/source checks, active-acceptance uniqueness, price/schedule checks, and typed media relations. Preview migration was incremental; E2E also creates a fresh isolated DB and migrates/seeds it. Price interval non-overlap is serialized in the current Offering write transaction but not enforced by a DB exclusion constraint.
- Existing Admin API covers scoped Campus/Canteen/Floor/Stall/Dish/Offering CRUD/archive, cursor lists, revision preconditions, price/schedule/exceptions, and typed media. Admin integration/E2E coverage exists. No mutation audit log or data-quality/bulk-import tools were found.
- Local benchmark seeded a disposable database with 2 schools, 4 campuses, 13 Offerings and 121 MealLogs, ran `ANALYZE` and `EXPLAIN (ANALYZE, BUFFERS)`. Catalog used `offerings_school_active_idx` plus price/schedule indexes (0.178 ms plan execution); first History page used `meals_owner_date_idx` (0.054 ms); a 50-row cursor page sorted 71 candidate rows after `meals_offering_date_idx` (0.090 ms). These are tiny synthetic development measurements; existing indexes are adequate at this sample, so no index was added.
- `npm audit` found four moderate advisories in the legacy esbuild 0.18 toolchain reachable through `drizzle-kit@0.31.11`; automatic suggested fix downgrades Drizzle Kit to 0.18.1, a major incompatible change, so it was not applied. `drizzle-kit` is a DB workspace development dependency and a Better Auth optional peer; no API runtime import of the affected toolchain was found. `npm audit --omit=dev` still reports it, so this is non-blocking for the current compiled local preview but remains supply-chain debt; production reachability is not claimed. `npm audit signatures` verified 551 package signatures and 210 attestations.
- Lockfile direct-dependency metadata covers 40 non-workspace direct packages; reported licenses were MIT, MIT-0, ISC, and Apache-2.0 with no missing license metadata. `npm ci` installed 556 packages from lockfile v3; install also warned that transitive `@esbuild-kit/*` and `glob@11.1.0` are deprecated/unsupported.
- Required environment names are documented in `.env.example`; HENAU credentials are optional but must be configured as a pair. Auth fails closed when credentials/secret/base URL are missing; production Better Auth URL requires HTTPS and uses Secure cookies. Raw Tailnet HTTP is anonymous preview only. Production object storage is unconfigured by design.
- Auth defaults to process-local rate limits; add shared limiter storage only before multi-replica public exposure. Admin text search serializes a full catalog row for substring matching; measure against realistic growing catalogs before adopting search infrastructure. Admin mutation audit trail is the highest-priority Admin follow-up.

## Admin follow-up order

1. Data-quality view: missing prices/schedules/photos and incomplete catalog relationships.
2. Admin mutation audit: actor, school, grant, action, resource, timestamp, request ID; write in the same transaction without secrets or full-row snapshots.
3. Bulk catalog import/export after focused parsing/validation OSS review. Required flow: upload, parse, normalize, validate, preview diff, dry-run, explicit transactional commit, error report; never blind CSV inserts.
4. Aggregate-only Admin analytics. Individual meal history remains inaccessible by default.
5. Review moderation only after user-submitted public text exists.

## Validation

- `npm ci`: passed; lockfile unchanged. npm reported the four moderate audit findings noted above.
- Re-run `npm run check`: passed, including typecheck, legacy checks, OpenAPI drift, and preview-smoke unit test.
- Re-run `npm test`: 91 tests passed across 21 files. After the `.mts` rename, no Vitest config warning appeared.
- Re-run `npm run build`: passed; entry 393.11 kB (gzip 124.91 kB), no >500 kB chunk warning, no PWA `inlineDynamicImports` warning. PWA IIFE worker precached 12 files (539.25 KiB).
- `npm run test:e2e`: trace showed the appearance keyboard test pressed Space while Radix Select's close/focus restoration was still settling, reopening the selector instead of toggling the Iris button. The test now waits for the selector to close and return focus before focusing the accent; full suite passed (66 passed, one WebKit skip). Offline/private-cache flows passed.
- `npm run api:check -w @eat/api`: passed; generated OpenAPI has 30 paths / 40 operations.
- `npm run preview:smoke -- http://<private-address>:58366`: passed after migration and bind fix. A second canonical restart through the PID ownership marker also completed safely.
- Clean Chromium preview smoke at 360 light, 430 dark, and 1280 light: no console/page errors, no protected profile request, no overflow. `/api/v1/me`, `/api/v1/me/insights`, and anonymous Admin catalog returned 401; Better Auth session probe returned 200/null. HTML has `Cache-Control: no-cache`; protected API has `no-store`. Raw HTTP reported `isSecureContext=false`, as expected.
- Screenshots were captured and visually reviewed: 360 light Explore, 430 dark Decide, 1280 light Explore and open campus selector. No extension-injected logs were present.
- `npm run benchmark`: disposable 2-school / 121-MealLog fixture, ANALYZE and EXPLAIN evidence recorded above; no index changes justified.
- `npm audit` and `npm audit --omit=dev`: both report 4 moderate, 0 high/critical findings. `npm audit signatures`: 551 signatures and 210 attestations verified. `git diff --check` passed before final documentation/commit review.

## Deferred / not verified

- No repeatable ID was supplied for the historical detail 404; current list/detail invariant passed but the historical root cause remains unconfirmed.
- After ff-only merge/push, restart preview once more and verify API/Web report the merged commit revision before declaring the checkpoint complete.
- Real HENAU login, production SMTP/object storage, trusted HTTPS, real iOS/Android, VoiceOver/TalkBack, WebKit browser execution, and production traffic were not tested.
- Admin audit trail and shared rate limiting are deferred product/platform work, not authorization bypasses found in this review.

## Next product increment

After this checkpoint: Stage 04C CustomPool with private custom places and food, then private sharing. Keep public submissions/reviews/moderation and rankings in later Stage 04D. Admin data quality and mutation audit can proceed as a separate checkpoint.
