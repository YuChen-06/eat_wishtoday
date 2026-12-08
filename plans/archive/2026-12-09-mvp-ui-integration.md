# MVP student UI and appearance integration

- [x] Check the clean integration worktree, the single GitHub `origin`, and baseline `53de4924947b91f923d8f5d1cf402f00b543666b`.
- [x] Verify theme `656db23073554cc1aa6f8893dda60376277716ce` and student `c050c0e1ae417991edb181eb91778f603993a7b4` ancestry and diffs. Combine the local student layout and sheet insets with the shared appearance, modal border, scrim, focus, and text size.
- [x] Align the student scope, legacy data handling, Admin announcement links, API description, and preview smoke with current entry points.
- [x] Run all project checks and inspect browser evidence in the disposable local environment.
- [x] Prepare the local candidate and evidence for independent review.

## Acceptance

Use the built Web bundle with a disposable loopback PostgreSQL database and separate loopback API and Web ports. Check anonymous draw, reroll, dish and stall exclusions, catalog reload, offline recovery, manual and saved meals, local editing and deletion, settings, announcement visibility, no private client requests, and the real Admin credential and `no-store` boundary. Use Chromium and the isolated WebKit smoke. Check narrow viewport geometry and safe-area emulation, all shared theme pairs, settings at standard and largest text, long menu names, fixed and variable pricing, result and other portal overlays, Toast, and desktop Admin. Label which browser checks intercept responses and which use the synthetic database. Save logs and screenshots under the ignored `.local/mvp-integration` directory.

## Integration review

- Theme was fast-forwarded after validating the patch and its parent. The student merge conflicted in `apps/web/src/styles.css`. The result sheet keeps `100dvh` and student safe-area padding with the theme modal edge and scrim tokens. The merge retains the root accent, keyboard focus, startup appearance and text sizes.
- Student navigation exposes Decide, Explore, History and Settings. Browser request assertions cover navigation and a stale session cookie. Student requests are limited to public bootstrap, offerings and announcements, with credentials omitted. Existing server endpoints and legacy IndexedDB stores keep their access boundaries. The browser test edits an old anonymous meal and confirms that an old account-owned record stays hidden. The clear transaction uses the same ownership filter.
- Announcements occupy space only when active. Dismissal still uses the announcement ID and revision, with tests for optional dismissal, reload and a new revision. Retired CTA destinations are hidden on the student page. Admin can change them to current student routes or clear them when editing. OpenAPI and the preview smoke reflect the integrated surface.
- Visual review reduced the selected navigation marker to the icon and kept the full link target, `aria-current`, keyboard outline and safe-area padding. Settings has a flat appearance section and uses the persistent navigation for home. The architecture documents the public student requests and the separate Admin session.

## Verification on December 9, 2026

| Check | Result and local evidence under `.local/mvp-integration/` |
| --- | --- |
| `npm ci` | Passed, `final-npm-ci.log` |
| `npm run check` | Passed typecheck, OpenAPI, 7 script tests and 63 unit tests after visual review, `polished-check.log` |
| `npm test` | 135 passed across 24 files, including 72 PostgreSQL integration tests, `polished-test.log` |
| `npm run build` | Standalone build passed in `final-build.log`. The post-review E2E run rebuilt the final app in `polished-e2e.log`. |
| Full `npm run test:e2e` | 91 passed, zero skips or retries. 90 used local Chromium and one ran the WebKit 27.2 smoke. See `polished-e2e.log` and `polished-e2e.json`. |
| Shared appearance | 6 accents × 2 schemes × 134 measured pairs. Minimum text contrast 5.44:1 and minimum control or edge contrast 3.09:1. Selected navigation label and icon/edge minima are 6.75:1 and 5.53:1. See `polished-contrast.json`. |
| Isolated `npm run preview` launcher | Seeded Offering detail, matching build identity, shell, catalog and Admin session `401` with `no-store` passed via `scripts/preview.mjs`. See `verified-preview.log` and `polished-preview.log`. |

The browser suite exercises anonymous selection and reroll, daily dish and stall exclusions, refreshed prices and catalog revision, service worker reload and offline recording, manual entry and saved-meal editing/deletion, local data settings, and the announcement states. Student navigation, real Admin password login, an audited Admin write and sign-out ran against the disposable seeded backend. Admin session responses were checked for `no-store` before login, during the session and after logout. IndexedDB errors, cold and warm catalog failures, loading and empty responses, announcement revisions, and extra-long names and variable prices use controlled browser fixtures. The Admin tour also uses intercepted examples for screens outside the real catalog and credential flow.

Opened student Decide, actual draw sheet, detail, settings, safe-area and long-price layouts, portal menu, Toast, confirm dialog, loading/empty/offline screenshots, and 1440px Admin login and catalog screenshots from the integrated app. Opened the updated navigation against the baseline in both schemes and the updated 320px, 390px and 430px settings matrix in standard and largest text. A separate 320px dark large-text viewport check confirmed the local actions and About link can scroll above the fixed navigation. See `visual-review/`, `polished-tour/` and `polished-test-results/`.

The pinned Chromium 1248 download timed out, so Chromium used the installed Chrome 148.0.7778.96 executable. Initial integration runs exposed an obsolete Toast copy assertion and a non-exact announcement locator. Both assertions were corrected and the full rerun passed. Safe-area and mobile widths were browser-emulated. Physical devices, Cloudflare edge and production were outside this run. An independent read-only review is pending.
