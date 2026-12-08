# Stage 02B Contracts & Validation Spikes

Completed 2026-10-08 on feat/stage-02b-contracts.

- Correct Stage 02 research starting-point fact and record final research commit.
- Synchronize user-accepted decisions and leave Better Auth, account entry/OAuth, ORM/migration, RLS and object storage provider Open.
- Produce conceptual domain constraints, /api/v1 contract, authorization matrix, PWA/offline boundary, performance fixture and media boundary.
- Add legacy parity checklist without changing mini program/cloudfunctions.
- Validate with npm ci, npm run check, git diff --check and read-only review.
- Resolve review findings: distinguish Accepted boundaries from Proposed details, document Rating tombstone recovery, HTTP preconditions and idempotency expiry, and expand entity/temporal/API/fixture contracts. No DB/API/PWA experiment was executed; benchmark figures are assumptions.
- Integrate with local fast-forward and push main only after dirty-path review.
