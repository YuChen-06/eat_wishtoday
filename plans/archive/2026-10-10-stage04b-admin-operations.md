# Stage 04B — Admin Operations & Data Quality

## Goal
Make the existing scoped catalog Admin practical for desktop operations, add actionable catalog quality checks and durable audit for Admin mutations, and establish a safe bounded import path without building a universal CRUD/import platform.

## Scope and current facts
- Start from `fda0c38958c705799a021506e4572b14c5d98bf8` after verifying local, origin, and GitLab main.
- Existing Admin manages Campus, Canteen, Floor, Stall, Dish, Offering, Offering prices/schedules/exceptions, and Stall/Dish/Offering media using application-owned scoped grants, cursor lists, and revision preconditions.
- Grant management remains trusted ops CLI only.
- No operation audit or Data Quality endpoint/UI currently confirmed.
- The preview is anonymous HTTP for development browsing only; do not weaken auth/cookie rules.

## Decisions to verify
- Keep current table implementation unless a shared behavior gap justifies a small table dependency.
- Data Quality checks must follow explicit model semantics; do not flag missing schedules unless schedule is required by domain.
- Audit events must share transactions with catalog changes where feasible and exclude secret/raw request data.
- Choose one narrow import scope and parser only after examining catalog import needs and maintained OSS options. If this expands beyond this checkpoint, document a reviewed template and defer implementation.

## Work
- [x] Capability matrix verified: six catalog CRUD resources, availability history, media association writes; scoped RBAC, cursor pagination, revision preconditions, generated OpenAPI and API/E2E coverage already exist.
- [x] Desktop-first catalog workspace reviewed at 1280/1440/1920 and narrow fallback.
- [x] Server-side scoped Data Quality checks and direct filtered remediation actions.
- [x] Append-only, scoped Admin mutation audit in catalog, availability and media write transactions.
- [x] Cursor-paginated Operation Log with school-local date, actor, resource/action filters and safe details.
- [x] OSS review: keep native project tables; choose `csv-parse` only for future server importer, install nothing now.
- [x] Import v1 scope/template and preview/dry-run/explicit-commit invariants documented; importer itself deferred to a separate checkpoint.
- [x] Update architecture, decisions, roadmap, and this plan from implemented facts.

## Validation
- [x] Fresh and incremental migration tests.
- [x] RBAC/school-scope/data-quality/audit atomicity/redaction/retry tests.
- [x] OpenAPI drift and API checks.
- [x] Full required gates and desktop E2E (WebKit smoke skipped: browser executable unavailable).
- [x] Preview smoke after canonical restart; verify matching Web/API revision.

## Deferred
Community, public reviews, ranking, grant self-service, universal import/export, Admin analytics dashboard, production object storage, HTTPS staging, production load claims.

## Findings / progress
- Local `main`, `origin/main`, and `git ls-remote origin refs/heads/main` all resolved to `fda0c38958c705799a021506e4572b14c5d98bf8`; initial worktree was clean. Work is on `feat/stage-04-admin-operations`.
- Preview tree was `scripts/preview.mjs` -> API `dist/server.js` + Vite preview; Web `0.0.0.0:58366`, API `127.0.0.1:3001`, PostgreSQL `127.0.0.1:15432`. `/api/v1/runtime` returned `fda0c38958c7`; bootstrap/catalog/listed detail returned 200; anonymous Admin catalog returned 401. Active database was synthetic `eat_personal_preview_20261009`. Preview has not yet been restarted with this branch.
- Existing desktop Admin was a horizontal six-tab list of cards. It already covered Campus/Canteen/Floor/Stall/Dish/Offering, availability history and Stall/Dish photo controls. Offering media API/storage existed but no Offering-row photo action; the Admin table now exposes it.
- No missing schedule is flagged because the domain does not establish schedule as universally required. Data Quality checks current price, inactive/archived parent, image fallback, Stall wayfinding and active Dish without a live Offering.
- Grant self-service remains deferred; operator bootstrap is CLI-only. CSV import has no endpoint/UI and has not added a parser dependency.

## Validation results (2026-10-10)
- Fixed desktop shell inheriting the student two-column grid: `.admin-shell` now starts its own block layout. Added an E2E assertion for computed layout and workspace origin.
- Fixed Data Quality summary counts so they cover every matching row, not only rows in the current cursor page. Summary and page are read from one repeatable-read transaction; an API regression test confirms a rule count remains visible when its issue is outside the one-row page.
- `npm run check`: passed (legacy release checks, workspace typecheck, generated OpenAPI drift, preview smoke unit test).
- `npm test`: passed, 92 tests across 22 files, including fresh/incremental DB migration coverage, RBAC/school scope, audit transaction rollback and Data Quality.
- `npm run build`: passed.
- `npm run test:e2e`: passed, 68 passed, 1 WebKit smoke skipped because its browser executable is unavailable. Admin flows and desktop widths passed in clean Chromium.
- `git diff --check`: passed.
- Reviewed rendered Admin screenshots at 1280 (catalog), 1440 (quality), 1920 (audit), and 820 (narrow desktop). 1280/1440/1920 use the workspace width with readable tables; 820 has no horizontal page overflow.
- On an isolated disposable PostgreSQL database with the synthetic preview catalog (85 Offerings) plus 1,000 synthetic audit rows, ran `ANALYZE` and `EXPLAIN (ANALYZE, BUFFERS)`. Data Quality returned a 51-row page in about 1.34 ms with 51 buffer hits; Audit cursor page used `admin_audit_school_time_idx`, returned 51 rows in about 0.04 ms with 33 buffer hits. Small development fixture only; no production-capacity claim. No extra indexes justified.
- At implementation validation the preview was still on the pre-merge build; final merged-build verification is recorded below.

## Final preview verification
- First canonical restart bound only to `127.0.0.1`; the requested Tailscale URL was unreachable. No application/config files were changed for this: restarting with `PREVIEW_HOST=0.0.0.0 npm run preview` kept the launcher ownership checks and exposed the anonymous preview on the expected interface.
- `node scripts/preview-smoke.mjs http://<private-address>:58366 0517e6ae63ea` passed. `/api/v1/runtime` returned the same `0517e6ae63ea` build identity; migration was current.
- Updated the browser smoke harness to follow the real empty-availability “查看全部菜单” action and semantic `<article>` cards. Before this fix it assumed a current offering existed on Saturday and used an obsolete `.offering-card` selector.
- `node scripts/preview-browser-smoke.mjs http://<private-address>:58366` passed in clean Chromium at 360 light, 430 dark, and 1280 light. It reported no console/page errors and made no protected `/api/v1/me` requests. These raw HTTP contexts are not secure contexts; this does not verify authenticated cookies, OAuth, or PWA secure-context behavior.
