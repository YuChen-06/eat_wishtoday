# Stage 04D.2 — Trust & Moderation Closure

## Goal

Close trust semantics for existing Contributions and Announcements, review the value and placement of structured Ratings, and make an evidence-based Text Review recommendation. Keep the decision path primary. Do not implement Text Review or reopen infrastructure.

## Current evidence

- `submissions` has `pending`, `accepted`, `rejected`, and `withdrawn` statuses. Offering corrections are user suggestions; accepting one does not atomically change the catalog. Accepted wayfinding media is promoted to public `StallMedia` in the same transaction as status/audit/catalog revision.
- Offering detail exposes active Rating average/count/distribution and trailing 30-day MealLog count. Public detail responses omit Rating comments. Rating can be prompted after a saved MealLog.
- Announcement API resolves at most one matching active item for the selected campus. The banner already disappears when no item exists; add a user dismiss action.
- Decide scope is separate from Explore state; existing Playwright regression covers canteen and favorite refinements, route navigation, and reset to all canteens.
- Ops CLI is read-only and caps results at 100; inspect its current JSON output without exposing account/history data.

## Changes

1. Use precise student/Admin wording: `accepted` means suggestion adopted, not proof that catalog text or price changed. Keep official catalog writes in existing Admin services. Wayfinding photo publication remains atomic.
2. Add one compact accessible Announcement close control; absent Announcement remains `null` with no banner.
3. Keep Rating visually secondary and avoid unsupported freshness claims because there is no consistent per-Offering update timestamp across catalog and price changes.
4. Recommend whether public Text Review should proceed. Do not implement Review in this checkpoint.

## Validation

- Targeted Playwright coverage for Announcement absent/active/dismissed states and Submission status wording.
- Preserve/run Decide-scope regression, contribution/Admin tests, read-only Ops CLI check, and relevant screenshots/log inspection.
- Run repository required checks, review diff, perform focused ponytail review, then ff-only merge and push `main`.

## Results

- `npm run check`: pass, including typecheck and generated OpenAPI check. `npm test`: 116 tests passed. `npm run build`: pass. `npm run test:e2e`: 81 passed, 1 WebKit smoke skipped because the configured runner only provisions Chromium.
- Inspected mobile Decide, Offering detail, feedback, active Announcement, and My Submissions screenshots; inspected desktop Submission queue and Announcement editor. Active CTA now stays on one line at 390 px. E2E emitted only the environment's `NO_COLOR`/`FORCE_COLOR` warning; no application console errors were reported by the focused Decide regression.
- Read-only Ops query `submissions:list --school 00000000-0000-4000-8000-000000000001 --status pending --limit 1 --json` returned `[]`; no synthetic pending submission was present to inspect.
- Recommendation: no-go for public Text Review now. Keep structured Rating aggregates on detail and revisit only if user evidence shows they fail a concrete meal-choice need.
- Remaining semantic limit: accepted Offering/text-only wayfinding suggestions are not transactionally coupled to official catalog edits. UI and docs now describe that accurately; accepted wayfinding photos still publish atomically.
