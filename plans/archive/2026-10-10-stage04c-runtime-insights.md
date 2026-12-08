# Stage 04C — Runtime/UI Consistency and Personal Insights Prototype

## Goal

Fix the observed public Offering list/detail mismatch, complete semantic theme families, tighten Explore/detail empty states, and deliver a small authenticated MealLog-only Insights prototype. Keep this increment free of public reviews, rankings, community, and analytics infrastructure.

## Scope and decisions

- The reported runtime 404 came from a stale API process whose build did not register `GET /api/v1/offerings/:offeringId`. The listed Offering existed and matched school/public catalog scope. Current detail route is covered by API and runtime smoke invariants; do not retry a detail 404 unless a future catalog revision protocol can prove a stale snapshot.
- Current development preview uses `eat_personal_preview_20261009`, school timezone `Asia/Shanghai`, catalog revision `1`; all 77 active public Offerings returned details successfully in the current build.
- Theme preferences remain local: `system/light/dark` × curated accent family. Each family changes semantic neutral and primary roles; status meaning remains stable. No runtime palette dependency.
- Explore content filters use accessible pressed buttons, and Offering card content links to detail independently of Favorite.
- Personal Insights is authenticated and scoped to current user + school. Windows are 7/30/90 inclusive school-local dates. Only MealLogs count. Revisit rate is repeated distinct Offerings / distinct Offerings in period. Exploration rate is first-ever recorded Offering meals / all MealLogs in period. Estimated cost sums valid non-null price snapshots and reports price coverage.
- HTML/CSS bars are sufficient; no chart library, aggregate table, or production synthetic fallback.

## Work and validation

- [x] Add the `GET /api/v1/me/insights` TypeBox/OpenAPI contract, school-local query, pure aggregation and user/school boundary tests.
- [x] Add History-linked Insights with 7/30/90 selector, honest empty state, summary metrics and distributions.
- [x] Add deterministic test-only 120 MealLog / 90-day fixture with 12 rating examples.
- [x] Assert list-to-detail consistency; confirm old runtime root cause and current preview catalog revision/count.
- [x] Complete accent semantic families; add chip filters, card-detail links, and distinct zero-Rating/zero-public-MealLog copy.
- [x] Review actual screenshots: 320px Explore, no-photo Offering detail, Insights mobile/desktop, Jade light/dark, Ocean light/dark, Iris dark, Rose light. Clean Chromium had no project 4xx or page errors on live Explore-to-detail.
- [x] Run complete required gates and review final diff.
- [x] Commit as `f6b7d64`, fast-forward merge to local `main`, and push canonical GitLab `origin/main`.

## Validation log

- Current preview: Web `127.0.0.1:58367`, API `127.0.0.1:3002`, launched from this checkout. Existing preview on ports 58366/3001 was left running.
- Bootstrap reported synthetic development school `Stage 03 Demo`, `Asia/Shanghai`, 3 campuses, revision `1`; 77 active public Offerings were listed and all 77 detail requests returned 200.
- `E2E_BASE_URL=http://127.0.0.1:58367 CI=1 npx playwright test tests/e2e/appearance.spec.ts tests/e2e/insights.spec.ts tests/e2e/personal-ux.spec.ts`: 21 passed.
- Direct clean Chromium smoke at 320px: no horizontal overflow, no project 4xx, no page errors; Explore opened a valid detail.
- `npm run typecheck`: passed.
- `npm run check`: passed, including TypeBox/OpenAPI drift check and preview smoke.
- `npm test`: 90 passed across 20 test files.
- `npm run build`: passed. Existing warnings remain for 514 KB main JS chunk and deprecated PWA `inlineDynamicImports`.
- `CI=1 npm run test:e2e`: 66 passed; 1 WebKit smoke skipped because this environment lacks the configured WebKit executable. The final fixture module was then rechecked with its two focused Insights E2E tests; 2 passed.
- `git diff --check`: passed before final documentation review.
- Screenshots from Playwright were opened and reviewed; 320px Explore and live preview detail were also captured and reviewed in clean Chromium.
- GitLab `origin/main` was fetched at `704214c` before merge; `f6b7d64` fast-forwarded local `main` from `deec326` and pushed successfully to canonical `origin/main`.

## Follow-up

Validate Insights with real account data and confirm query behavior at representative MealLog volume. Keep personal records private; any future Admin analytics must remain aggregate-only by default. Do not claim real HENAU identity, real device, WebKit, VoiceOver/TalkBack, or production-storage validation from this local checkpoint.
