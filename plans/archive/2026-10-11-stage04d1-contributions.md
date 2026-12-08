# Stage 04D.1 — Catalog Contribution & Feedback

## Goal

Keep the campus meal decision path primary while adding authenticated, school-scoped catalog corrections, wayfinding proposals, product feedback, minimal announcements, and safe operational inspection.

## Scope and constraints

- Default decision scope stays current campus and all canteens; inspect and test current behavior, change only if it regressed.
- Contributions are private until moderation. Official catalog changes remain under existing Admin services and permissions.
- Use typed `stallId` and `offeringId` references, existing media normalization/storage, audit, catalog revision, TypeBox/OpenAPI, RFC 9457, and in-memory route limits.
- No Review, rankings, community, broad reference research, deployment/network work, new infrastructure, arbitrary SQL, or generic write CLI.

## Implementation sequence

1. Verify decision defaults and current server-derived Admin capability; inspect current media/catalog/audit patterns.
2. Add the smallest DB migration for typed submissions, private proposal media links, and announcements, with school/status/time indexes and constraints.
3. Add authenticated submission create/list/withdraw and scoped moderation list/detail/accept/reject. Promote wayfinding media only inside acceptance transaction; offering correction stays a suggestion and never mutates catalog directly.
4. Add minimal active announcement read and scoped Admin CRUD/preview with internal-path CTA validation.
5. Add compact student contribution/feedback/announcement UI and current Admin moderation workspace using existing stack.
6. Add bounded read-only JSON ops inspection, reusing current DB config and queries.
7. Add targeted unit/integration tests and update architecture, decisions, roadmap, OpenAPI, and this plan.
8. Run checks, inspect representative mobile/desktop screenshots and logs, review diff, perform Codex review, then fast-forward merge/push only if all gates pass.

## Acceptance evidence

- Own-submission visibility, typed target/school validation, pending media privacy, media promotion, rollback behavior, moderation RBAC, announcement scope/window/CTA, default decision invariants, and read-only bounded JSON ops are tested.
- Decide stays the shortest product path; missing information does not create prominent empty UI.
- Relevant mobile and desktop views are inspected; no claims beyond actual test/runtime evidence.

## Status

- Started after verifying local `main` at `6a1f901d44da9b5677cc79cc677c93a383da5610`; fetched GitLab `main` is still `9fc39e7ccf9cc090f785d70b70dd55175874ae51`. Local main contains prior checkpoint commits not yet present at origin. Feature branch starts from the verified local main; reconcile/push only after this checkpoint and remote ancestry review.
- Implemented the typed, school-scoped Submission and Announcement schemas/API, private pending-image flow, transactionally promoted Stall media, audit/revision updates, moderation UI, product feedback, student-owned submission list/withdrawal, and bounded read-only ops CLI.
- Kept Decide as the primary action, removed visible candidate counts, moved canteen/favorite refinement behind Advanced scope, and isolated its filters from Explore so leaving and returning resets to all canteens in the current campus.
- Updated architecture, decisions, roadmap, and generated OpenAPI. No Review, ranking, community, deployment, or network work was started.
- Verified `npm run build`, `npm run check`, `npm test` (25 files / 116 tests), and `npm run test:e2e` (79 passed / 1 WebKit test skipped). Ran Ops `status`, `catalog:stats`, and `quality:list` against the local DB with an explicit school filter; the DB contains multiple enabled schools, so omitting `--school` correctly exits with a selection error.
- Reviewed captured mobile Decide, Offering Detail contribution entry, and feedback screens, plus desktop moderation and announcement screens. E2E ran against an isolated migrated database. Host preview/release revision was not inspected or restarted in this checkpoint.
- Fetched GitLab `main` at `6a1f901d44da9b5677cc79cc677c93a383da5610` and verified it was the feature branch base. Commit `f902941` passed review and was fast-forwarded to local `main` and pushed to GitLab `origin/main`; this plan is archived after merge.
