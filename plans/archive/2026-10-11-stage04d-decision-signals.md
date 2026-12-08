# Stage 04D — Decision Signals & Discovery

## Goal

Expose existing trustworthy menu signals in the right places and let users explicitly hand a representable Explore scope to Decide without changing the default decision flow or its weighting.

## Decisions

- Explore list remains focused on dish, Stall, canteen/floor, price, availability when useful, and Favorite.
- Offering detail may show the existing Rating summary, nonzero trailing-30-day MealLog aggregate, and authenticated personal meal/rating summary as separate signals.
- Decide defaults to all canteens in the current campus. Only the explicit Explore action carries selected canteen/favorite scope. Search is not transferred.
- Reuse the current decision engine, hard availability/daily exclusion rules, and soft recent-meal preference. No score, API, schema, or query changes.

## Verification

- Test route-scope encoding/parsing, scope intersection, and reset after leaving Decide.
- Run repository checks, tests, build, and E2E gates available in this environment.
- Review focused mobile Explore, Decision result, and Offering detail screenshots from the isolated E2E browser.

## Progress

- Confirmed the old Stage 03 remote branch is absent and its stale tracking ref is pruned; its tip is an ancestor of current main.
- Existing detail API already supplies public Rating and MealLog aggregates; personal history is fetched only on Offering detail, so no list N+1 was added.
- Explicit Explore-to-Decide scope is limited to selected canteen and active Favorites; search is excluded and well-formed canteen IDs absent from the current campus catalog yield no candidate.
- Decide now draws from the already-filtered candidate pool, so its visible count, animation, reroll, and actual result use the same canteen/favorite/availability/exclusion scope.
- Offering detail displays its existing trailing-30-day MealLog aggregate only when nonzero. Rating empty state stays compact; personal summary remains detail-only.
- `npm run check`, `npm test` (122), `npm run build`, and `npm run test:e2e` (85 passed, one WebKit skip) passed. E2E covers typed scope handoff/reset, search exclusion, and separate public Rating/MealLog facts.
- Reviewed mobile screenshots for scoped Explore, decision result, detail with no public signals, and detail with populated Rating/MealLog aggregates. No layout issue found.
- GitLab CLI is unavailable and the unauthenticated project API returned 404, so active MR status could not be independently verified. Local docs/scripts contain only the archived historical branch reference; no CI/deployment dependency was found.
