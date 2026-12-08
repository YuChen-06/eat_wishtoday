# Pilot Data Integrity Close-out

## Goal

Close verified pilot-integrity gaps in local MealLog ownership, anonymous-import
validation, request-local principal reuse, and announcement scope authorization.
Keep stored history and migrations unchanged. The import snapshot contract now reuses the catalog offering schema: it adds `pricingMode` and drops stale length bounds, while import still rejects blank or overlong snapshot labels and oversized image URLs.

## Evidence

- Branch `fix/pilot-data-integrity`, baseline `6a2273e395c8b83d9dcb425ef484edac23bc43a0`.
- Eight uncommitted files already touched these concerns but had no tests and no plan.
- `npm run check` failed on stale `docs/openapi.json`.
- `npm test` failed at `apps/api/src/admin.integration.test.ts:363`: the fixture
  created a campus-scoped announcement but asserted school-wide behavior.
- `npm run test:e2e` could not launch: Playwright browsers were never installed.

## Implementation

- Import boundaries (TDD): a 201-character label and a `javascript:` image URL
  first returned 200; the import loop now rejects empty/>200 labels and
  image URLs over 2048 or outside `https://` / same-origin `/`, returning
  422 `invalid_import`.
- `visibleLocalMeals(meals, userId)` is a pure function in
  `apps/web/src/display-semantics.ts`; the initial load, refresh, retry, manual
  record, and sync-failure paths all use it. Current-account and guest records
  show on first paint and on history-read failure; another account's records
  never do; successful cloud history replaces the local list with cloud rows
  plus current-account pending rows, as before. legacy unowned `pending` records
  remain on the device but are never displayed or imported.
- Web import moved from a direct `fetch` in `App.tsx` to `importMealLogs` in
  `apps/web/src/api.ts`, so transport and problem-detail handling are shared.
- Principal resolution is cached per request object; announcement writes
  authorize both the requested and the persisted campus scope.
- Tests: import-boundary integration cases, display-filter unit cases, and one
  Playwright case seeding current/other/guest local meals.

## Checks

- `npm run typecheck`, `npm run build`, `npm run check` pass.
- `npm test`: 31 files, 140 tests pass.
- `npm run test:e2e` with installed Chromium: 97 passed, 1 skipped.
- WebKit remains skipped: this host lacks `libgstcodecparsers-1.0.so.0` and
  `libavif.so.13`, and adding system packages needs root.
- Codex review (0.165.0, read-only, branch vs `main`) reported two actionable P2s:
  backslash-relative import image URLs and acceptance retries left pending. Both
  are fixed with regression coverage; a final review found no actionable finding.
- Commits `ea66b75`, `19c0fa7`, `aa2fc7d`, `c5c2887`, `009c203`, `c7fc343`
  plus `9cfe02d`, `263c9c5`, `6a0d105`, `7e51220`, `181f4ad`, `96bd5be`,
  `22144c5`, `4a75b4f`, `8e5451f` are local only; GitLab push waits for credentials.
- Follow-up review fixes: auth-check failure no longer silently becomes guest
  (explicit banner, retry, and favorite writes blocked); stale "accepted"
  decisions expire at the next school-local day; all pending-history paths use
  `pendingLocalMeals`; rating/manual-record saves refresh detail summaries;
  failed favorite loads can be retried; media "move down" sends the moved item;
  contribution keys use the existing UUID fallback; collapsed controls are 44px.
- API hardening: malformed 36-hyphen cursors return 400, blank submissions,
  blank/reversed announcement text, and reversed exception minutes return 422,
  and PG constraint text is no longer echoed in 4xx details.
- CI now covers the documented branch prefixes on Node 24; `npm run check`
  includes unit tests; `engines.node` is `>=24`.
- Image normalization now has unit coverage for the 10,000-pixel bound, MIME
  mismatch, JPEG-to-WebP resizing, and thumbnail dimensions.
- Retried acceptance records now import the stored snapshot and are marked
  synced; the local sync marker covers both manual and acceptance records.
- Auth client-IP resolution honors `TRUSTED_PROXY_IPS`, so production rate
  limiting keys on the forwarded client instead of a shared proxy bucket.
- The Decide draw e2e test pins the browser clock to lunch hours, removing its
  dependence on wall-clock serving windows.

## Outcome

- Fast-forwarded `main` to the branch, pushed `main` and
  `fix/pilot-data-integrity` to GitLab, and rebuilt the managed preview.
- Preview and Admin alias report revision `e8ff23b275a5`; `npm run dev:doctor`
  is healthy with only the known Tailnet HTTPS warning.
- Admin UI audited at 390/768/1280/1920 px, all six accents in light and dark:
  no axe WCAG A/AA violations, no horizontal overflow, no console errors.

## Known limits

- Production HTTPS, object storage, SMTP, and backup/restore are not verified.
- WebKit e2e remains skipped because this host lacks its system libraries.
- Legacy unowned pending records have no safe account attribution; they are
  retained, not migrated.
