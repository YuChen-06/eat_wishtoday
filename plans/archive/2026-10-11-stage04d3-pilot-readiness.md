# Stage 04D.3 — Pilot Readiness & Catalog Trust

## Goal

Close the contribution feedback loop without changing decision behavior or adding public Text Review. Persist Announcement dismissal by ID and revision, keep status language truthful, and verify the main pilot flows against the current runtime.

## Decisions

- `accepted` means the suggestion was accepted by an administrator. It does not prove an Offering correction was applied to the catalog. Keep that distinction explicit; do not add an applied state unless the application can prove the catalog mutation completed.
- Announcement dismissal is local presentation state keyed by announcement ID and revision. A revision change may show the announcement again. Critical announcements remain non-dismissible.
- Text Review remains deferred. Structured Rating and private rating notes stay unchanged.

## Scope

- Review Submission APIs, student status copy, Admin review navigation, Announcement API/Admin/banner and dismissal storage.
- Preserve current decision defaults and Explore/Decide isolation.
- Review representative synthetic fixture and run bounded read-only ops query.
- Update architecture, decisions, ROADMAP, and this plan; archive plan when complete.

## Verification

- Targeted API/UI tests for announcement revision/dismissal and submission status semantics.
- Existing check, typecheck, test, build, e2e, API spec, and preview smoke gates as available.
- Focused student/Admin walkthrough; report runtime and any unavailable/untested paths explicitly.

## Progress

- Verified `main`, `origin/main`, and working preview API build revision at `34ca63df73c1`; preview smoke passed.
- Kept `accepted` distinct from catalog application; user status is now “已受理” except for actually published Stall photos.
- Added Announcement revision-aware persistent dismissal and Admin control for non-dismissible important notices.
- Admin opens a target catalog list in a new tab with the exact resource ID filter; original review selection stays open for resolution.
- Normalized absent/blank Announcement CTA values. Integration test exposed empty-string CTA values violating the database's paired-null constraint; no-CTA create/update now stores null cleanly.
- Synthetic catalog already covers fixed/variable pricing, a missing fixed price, multiple campuses/canteens, schedules through 23:00, archived Offering, ratings, favorites, and MealLogs. It has no seeded media or Submissions; image flows are covered separately by API/E2E tests. Read-only ops query returned zero pending Submissions, so shared fixture data was not modified.
- Passed `npm run check`, `npm test` (118 tests), `npm run build`, targeted Admin integration tests (10), and `npm run test:e2e` (82 passed, 1 WebKit test skipped).
- Reviewed E2E captures for mobile Decide, Offering Detail, feedback, My Submissions, announcement, and desktop Admin queue/editor. Admin walkthrough captured no browser console errors or unexpected 5xx responses.
- This is synthetic-browser QA, not an external-device or human pilot. Canonical preview still needs the normal post-merge restart/migration/smoke.
