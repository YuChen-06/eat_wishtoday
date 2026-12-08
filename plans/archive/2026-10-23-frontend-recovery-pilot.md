# Frontend Recovery & Pilot Validation

## Goal

Close verified response-decoding, History retry, and Offering detail state gaps
before adding product features. Keep existing API contracts, database history,
decision weights, and dependencies unchanged.

## Evidence

- Baseline main: `a84b9ecd516592ee3621a1631c8dd74e092b7c7a`.
- PostgreSQL and catalog HTTP requests recovered after Docker startup.
- Successful HTTP responses with interrupted or invalid JSON bodies currently
  resolve with undefined data. History errors use a retry that reloads catalog.
- Offering snapshot rendering confuses failed detail reads with catalog removal.
- Ordinary builds replace preview assets with a `local` revision; finish with the
  existing canonical preview workflow and verify Web/API revision agreement.

## Implementation and checks

- Reject failed successful-response decoding, preserve HTTP status and aborts.
- Reuse one explicit meal-history read client; give History its own read retry.
- Separate public and personal detail reads, and render truthful snapshot states.
- Add focused unit/E2E regression coverage; run check, tests, build, and E2E.
- Review the connected diff, ff-only merge and push origin, then canonical preview
  and smoke. Inspect representative mobile screenshots and actual errors.

## Result

Implemented the smallest shared fixes:

- Successful JSON responses reject interrupted/invalid bodies; 204, HTTP problem
  status, and silent cancellation retain their distinct semantics.
- MealLog and its page types derive from the existing TypeBox contract. One bounded
  history-read client replaces repeated fetch/JSON parsing; initial, paginated,
  and post-mutation reads share the same History retry behavior.
- A completed meal write stays completed when the following read fails. Read retry
  never repeats a write. Pending manual entries remain visible on first-page reload.
- Detail separates public/personal reads and distinguishes loading, unknown current
  availability, and an actual 404 while retaining saved snapshots.
- Removed misleading global retry actions for non-catalog failures. No new service,
  dependency, migration, API wire contract, or decision-weight change.

## Verification and review

- `npm run check`: type checks, OpenAPI drift, legacy checks, 14 script tests.
- `npm test`: 27 files, 126 tests passed.
- `npm run build`: passed; lazy routes retained, no bundle-size warning. Entry
  compressed size remains approximately 103 kB.
- `npm run test:e2e`: 96 passed, one unavailable WebKit smoke skipped. Five new
  scenarios cover initial/paginated reads, post-save read recovery without duplicate
  writes, truthful snapshot loading/failure, and independent personal-detail retry.
- Reviewed rendered 390px History recovery, dark snapshot failure, light largest-text
  personal detail, and settled Decision result screenshots.
- Focused connected-code review covered HTTP/abort propagation, 204 callers,
  existing shared contracts, History cursors and pending records, post-write state,
  and public/personal request isolation. No blocking finding remained.

Final delivery uses ff-only main merge, origin push, then canonical preview startup
and revision-checked smoke. Runtime evidence is reported in the checkpoint handoff.
Original intermittent `Failed to fetch` remains unattributed; simulated failures
verify recovery behavior and do not establish its original cause. External phone,
public HTTPS, assistive-technology, and WebKit verification remain separate work.
