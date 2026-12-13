# PWA storage and cache cleanup

## Scope

- IndexedDB v3 -> v4: delete the unused `favorites` object store; keep preferences, catalog, bootstrap, acceptances and meals.
- Bound superseded/cancelled acceptance retention; never prune meals, active or fulfilled decisions.
- One shared DB connection with safe blocking/terminated/blocked handling; quota-aware messages; best-effort `navigator.storage.persist()` after the first meaningful write.
- Service worker: drop the dead `/images/public/` rule, stop caching `/api/v1/media/`, delete the legacy media cache, keep catalog NetworkFirst and navigation fallback.
- Verify update/navigation behavior does not reload an active page or lose a committed meal.

## Steps

1. Rewrite storage access around a single cached connection and explicit upgrade function.
2. Add v4 upgrade, acceptance pruning rule, quota helpers and persistence request.
3. Update use-catalog/use-history storage error handling only.
4. Update service worker policy and register comments.
5. Add unit tests (`storage.test.ts`) and E2E (`pwa-cache.spec.ts`).
6. Update decisions note, run `npm run check`, affected E2E, `npm run build`.

## Verification

- Unit: upgrade removes favorites and prunes only old superseded/cancelled rows; quota detection; retention boundary.
- E2E: real v3 -> v4 upgrade preserves meals/preferences; stale cache/media/admin assertions; offline draw/record; stale-chunk reload keeps committed meal; blocked upgrade fails fast; persist requested once after first write.

## Outcome

Implemented and verified with `npm run check`, `npm run build`, `pwa-cache.spec.ts` (6 tests), and `vertical-slice/ui/history/recovery` (36 tests). Cache policy is now: `eat-public-catalog-v1` NetworkFirst (36 entries, 7 days, public JSON only), precache for the app shell, no media cache (`/api/v1/media/:id` network-only, legacy `eat-public-images-v1` deleted on activate), and navigation fallback excluding `/api`, `/admin`, `/auth`.
