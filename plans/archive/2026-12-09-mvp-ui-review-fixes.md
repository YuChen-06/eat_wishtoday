# Student MVP independent review fixes

- [x] Reproduce the stale Decide canteen query on campus switch in the original candidate.
- [x] Clear the scoped query on campus changes and validate direct links against the campus catalog before applying them. Preserve a valid canteen with no eligible dishes.
- [x] Verify long announcement titles and keyboard dismissal focus. Remove unused favorite styles and clarify the JSON credential boundary.
- [x] Run the project gates in isolation and archive the evidence for handoff.

## Implementation

After campus preferences save, replace the scoped Decide URL. The displayed and applied canteen filter must exist in the loaded campus catalog. An absent link is removed after a successful live catalog fetch, so a partial view from loading or a stale cache cannot remove the query prematurely. Canteens with catalog entries remain selectable even when none of their dishes are eligible. The seeded two-campus E2E checks refreshing a same-campus link, switching and refreshing, opening the old northern URL and an unknown ID, and the campus of the stored result. A separate browser test intercepts schedules and shows a scoped empty state while all-canteen draw stays available.

Collapsed announcements keep ellipsis and expanded titles wrap. Dismissing moves focus to main content before removing the button. The 320px browser test checks collapse, wrapping, keyboard dismissal, the next Tab stop, revision persistence and missing-announcement layout. Removed favorite selectors had no consumers in tracked source or tests. IndexedDB schema, upgrade transforms and saved data were left intact. Documentation limits `credentials: 'omit'` to public JSON requests.

## Verification on December 9, 2026

Evidence is under `.local/mvp-integration/review-fixes/` in the integration worktree. The original candidate `3054d622f39af7ba7d9619486e7e40d66274bed7` failed the new campus-switch assertion. `reproduction.log` and `reproduction-results/` record the retained northern query after choosing the southern campus.

| Gate | Result |
| --- | --- |
| `npm run check` | Typecheck, OpenAPI, 7 script tests and 63 unit tests passed in `check.log`. |
| `npm test` | 135 passed, including 72 PostgreSQL integration tests, in `npm-test.log`. |
| `npm run build` | Passed in `build.log`. |
| Full `npm run test:e2e` | 93 passed with zero skips or retries in `e2e.log` and `e2e.json`, including 92 local Chrome 148 tests and one WebKit 27.2 smoke. |
| Contrast and screenshot | The 12 theme variants retain minimum contrast of 5.44:1 for text and 3.09:1 for controls and edges in `contrast.json`. The expanded 320px announcement screenshot was viewed from `e2e-results/`. |

PostgreSQL 18.6 and the app ran on isolated loopback ports. The two-campus flow used the seeded API and the scoped empty state used an intercepted schedule fixture. The WebKit smoke covers the student flow, while the new regressions ran in Chrome. No physical device or production verification was part of this run.
