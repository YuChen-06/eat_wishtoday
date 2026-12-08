# Development Consolidation & Admin Workflow

## Goal
Remove confirmed development-only CSV compatibility, simplify Admin import/review/configuration workflows, make all existing appearance preferences directly available from the Web header, and align current docs without changing domain or migration history.

## Verified baseline
- `main` and `origin/main`: `b2d1035a6500f23de771758238327517935a88a2`.
- Preview smoke passed at the starting revision. A later direct `npm run build` replaced the live preview bundle's revision metadata with `local`; smoke then correctly detected the mixed identity. The canonical preview restart and post-merge smoke remain the final runtime check.
- Database migration journal currently ends at `0017_gifted_gauntlet.sql`.
- The old catalog importer accepted both a compact header and the hierarchy-rich template/export format. This branch now has one exact contract.
- Admin appearance uses the existing Radix Select primitive; no UI dependency is needed.

## Scope and affected callers
- `apps/api/src/admin-catalog-import.ts`, its integration tests, OpenAPI generation, and Admin audit presentation.
- `apps/web/src/AdminPage.tsx`, `AdminContributionPanels.tsx`, `AppShell.tsx`, appearance preferences/select UI and associated styles/E2E checks.
- `docs/architecture.md`, `docs/decisions.md`, `ROADMAP.md`, generated `docs/openapi.json`.
- No schema or migration change is expected; migration history stays incremental and unchanged.

## Steps
1. Replace dual CSV parsing with one exact human-oriented contract; preserve BOM, bounds, preview/digest/revision commit, RBAC, audit, and formula defense.
2. Simplify import/export copy and layout, densify Submission and Announcement forms using existing primitives/styles, and expose mode/accent/text size in the Admin header using the installed Radix Select primitive.
3. Remove stale current-state docs and record the next product increment recommendation without implementing it.
4. Review old branches/worktrees by ancestry, patch equivalence, and cleanliness; delete only merged or proven redundant clean refs/worktrees. Preserve unmerged unique work.
5. Run focused tests, repo gates, inspect diff, perform Codex review, ff-only merge and push `origin/main`.

## Exit checks
- One human-oriented CSV shape only, with no legacy parser/DTO/UI/documentation path.
- Current appearance preferences can be changed in the Web header and persist through existing local storage.
- Admin pages in scope use compact existing UI patterns.
- OpenAPI matches route schemas; all repository checks pass.
- No unmerged unique work is lost while cleaning stale refs.

## Verification so far
- `npm run check`: passed; includes TypeScript, generated OpenAPI check, and 14 script tests.
- `npm test`: passed; 26 files, 118 tests.
- `npm run build`: passed.
- `npm run test:e2e`: passed; 83 passed, 1 WebKit smoke skipped. Admin appearance was checked at desktop and mobile widths; Submission/Announcement screenshots were reviewed.
- Migration files remain unchanged and the journal ends at `0017_gifted_gauntlet.sql`.
- `npm run preview:smoke` after the direct production build detected API/Web revision mismatch: the existing API still reported the starting revision while the newly built Web bundle reported `local`. The canonical launcher injects one shared revision; restart it after the final main merge and verify there.
- Remaining: clean stale worktrees/refs, ff-only merge/push, restart the canonical preview, confirm matching final revision, then archive this plan.
